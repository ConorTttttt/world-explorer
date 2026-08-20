/**
 * The one place that talks to llama.cpp.
 *
 * Everything native is behind this module, and it is written so that the rest
 * of the app can be built and run without it. `llama.rn` ships C++ and cannot
 * exist in Expo Go or in a development build made before it was added, so the
 * require is guarded and `llmAvailable` is false in both cases — the scan
 * screens then say why instead of crashing.
 *
 * The parameter choices in here are not preferences. Each one is a documented
 * trap from docs/on-device-llm-integration.md §5, and every one of them fails
 * *silently*: the model appears to work and simply produces worse answers, or
 * spends thirty seconds thinking before saying anything.
 */

/** Loosely typed on purpose — this compiles whether or not llama.rn exists. */
interface LlamaContext {
  completion(
    params: Record<string, unknown>,
    onToken?: (data: Record<string, unknown>) => void
  ): Promise<{ text?: string; timings?: Record<string, number> }>;
  initMultimodal(params: { path: string; use_gpu?: boolean }): Promise<boolean>;
  getMultimodalSupport?(): Promise<{ vision?: boolean; audio?: boolean }>;
  release(): Promise<void>;
}

interface LlamaModule {
  initLlama(params: Record<string, unknown>): Promise<LlamaContext>;
}

let native: LlamaModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  native = require('llama.rn') as LlamaModule;
} catch {
  // Expo Go, or a dev client built before llama.rn was added. Both are normal
  // and both must degrade rather than throw at import time — this module is
  // imported by screens that have to render either way.
  native = null;
}

/** False in Expo Go and in any build without llama.cpp compiled in. */
export const llmAvailable = native !== null;

/**
 * Context window.
 *
 * The doc's §4 suggests 2048, which is too small here: a full flight
 * confirmation runs well past it once the prompt and a page of extracted text
 * are both in. 4096 costs more KV cache but is the difference between reading
 * the whole document and reading the top half of it.
 */
const CONTEXT_TOKENS = 4096;

/**
 * Output cap.
 *
 * Generous for a booking — a two-leg itinerary as JSON is a few hundred tokens
 * — and the tolerant reader in documentExtraction salvages a truncated object
 * anyway, so a low cap degrades rather than fails.
 */
const MAX_OUTPUT_TOKENS = 512;

export type ScanStage =
  | 'loading-model'
  | 'loading-vision'
  | 'reading'
  | 'done';

export interface ExtractionRequest {
  weightsPath: string;
  /** Required for images; ignored for text. */
  projectorPath: string | null;
  /** The system instruction — see buildExtractionPrompt(). */
  prompt: string;
  /** JSON schema for the answer, passed as response_format. */
  schema: object;
  /** Document text, for the text path. */
  text?: string;
  /** File URIs of page images, for the vision path. */
  images?: string[];
  onStage?: (stage: ScanStage) => void;
}

export interface ExtractionResult {
  /** The model's raw answer. Hand it to readAccommodation / readFlight. */
  answer: string;
  /**
   * Whether the answer actually came back constrained to the schema.
   *
   * Worth surfacing, because `response_format` is dropped without warning when
   * the chat template sets a grammar of its own (§5.4). Constrained output
   * always opens with `{`, so this is the only cheap way to know whether the
   * schema ran at all rather than assuming it did.
   */
  structured: boolean;
  /** Tokens per second from llama.cpp's own timings, when it reported them. */
  tokensPerSecond: number | null;
  /** Milliseconds from request to answer, model load included. */
  elapsedMs: number;
}

export class LlmUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmUnavailableError';
  }
}

/**
 * Runs one extraction and releases the model.
 *
 * **The context is never held between calls.** Weights plus projector are about
 * four gigabytes on a phone with eight, and the globe's WebView is alive on the
 * tab behind this. A context kept warm for the next scan is a context Android
 * kills the app to reclaim — which the user experiences as the app restarting
 * whenever they check a message. The release is in a `finally` so it happens on
 * the failure paths too, which are exactly the ones where memory is tight.
 */
export async function runExtraction({
  weightsPath, projectorPath, prompt, schema, text, images = [], onStage,
}: ExtractionRequest): Promise<ExtractionResult> {
  if (!native) {
    throw new LlmUnavailableError(
      'This build does not include llama.cpp, so the model cannot run yet.'
    );
  }

  const wantsVision = images.length > 0;
  if (wantsVision && !projectorPath) {
    throw new LlmUnavailableError(
      'Reading a photo needs the vision projector. Add it under Settings → On-device Model.'
    );
  }

  const startedAt = Date.now();
  let context: LlamaContext | null = null;

  try {
    onStage?.('loading-model');

    context = await native.initLlama({
      model: weightsPath,
      n_ctx: CONTEXT_TOKENS,
      // Required for multimodal, and harmless otherwise: with context shifting
      // on, the image tokens can be rotated out from under the model mid-answer.
      ctx_shift: false,
    });

    if (wantsVision) {
      onStage?.('loading-vision');
      await context.initMultimodal({ path: projectorPath as string, use_gpu: true });

      // Ask rather than assume. A projector that loaded but does not actually
      // provide vision — wrong model family, or a build without mtmd — would
      // otherwise show up as the model confidently describing a blank page.
      const support = await context.getMultimodalSupport?.();
      if (support && support.vision === false) {
        throw new LlmUnavailableError(
          'That projector loaded but reports no vision support. It may not match the model.'
        );
      }
    }

    onStage?.('reading');

    const content: Record<string, unknown>[] = [{ type: 'text', text: prompt }];
    if (text) content.push({ type: 'text', text });
    images.forEach(uri => {
      content.push({ type: 'image_url', image_url: { url: uri } });
    });

    const result = await context.completion({
      messages: [{ role: 'user', content }],
      n_predict: MAX_OUTPUT_TOKENS,
      // Extraction, not writing. Any creativity here is a hallucinated
      // confirmation number.
      temperature: 0,

      // --- §5, in order of how much damage each one does -------------------
      // Jinja must stay on: Gemma's template is refused without it. But the
      // jinja path assigns template values *after* yours, which is what makes
      // the next three lines necessary rather than redundant.
      jinja: true,
      enable_thinking: false,
      chat_template_kwargs: { enable_thinking: false },
      // The lever that actually works. Never overwritten by the template, and
      // paired natively with the thinking_end_tag the template itself supplies,
      // so the model's own tag doesn't have to be known here. Zero force-closes
      // the reasoning block immediately.
      thinking_budget_tokens: 0,
      // 'none' would mean "leave it inline", which renders deliberation as if
      // it were the answer. 'auto' separates it into reasoning_content.
      reasoning_format: 'auto',

      response_format: { type: 'json_schema', json_schema: { schema } },
    });

    const answer = (result.text ?? '').trim();

    return {
      answer,
      structured: answer.startsWith('{'),
      // llama.cpp's own figure. Wall-clock would include the model load and
      // flatter nothing — it is the number that makes a cold run look awful
      // and a warm one look untrue.
      tokensPerSecond: result.timings?.predicted_per_second ?? null,
      elapsedMs: Date.now() - startedAt,
    };
  } finally {
    onStage?.('done');
    if (context) {
      // Never let a release failure mask the real error above it.
      await context.release().catch(() => undefined);
    }
  }
}
