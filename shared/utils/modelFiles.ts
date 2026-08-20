/**
 * Checking a file someone picked as a language model, before anything tries to
 * load it.
 *
 * Every rejection here has a matching silent failure further down. llama.cpp
 * reports a bad model as "unable to load model" from native code, minutes after
 * the pick and with nothing pointing at the cause — so the cheap checks happen
 * at the point where the user still remembers which file they chose.
 *
 * Pure functions only: no filesystem, no pickers. See hooks/useLlamaModel.ts
 * for the half that touches disk.
 */

/** Which of the two files a pick is meant to be. */
export type ModelRole = 'weights' | 'projector';

/**
 * Where a model file lives, and therefore who owns it.
 *
 * `linked` is a file left where the user downloaded it, with only its path
 * stored. Nothing is duplicated, but the app does not control it: deleting it
 * from Downloads, or letting Android's storage cleaner have it, breaks the
 * feature until it is picked again.
 *
 * `copied` is a file inside the app's own storage. It cannot vanish underneath
 * the app, at the cost of a second three-gigabyte copy.
 */
export type ModelSource = 'linked' | 'copied';

/**
 * Where Android puts downloads, most likely first.
 *
 * Real paths rather than content URIs, because llama.cpp opens the file with
 * the C library — see toPlainPath(). Reading these at all needs All Files
 * Access on Android 11 and later; the media-specific permissions that replaced
 * READ_EXTERNAL_STORAGE cover images, video and audio, and a .gguf is none of
 * those.
 */
export const DOWNLOAD_DIRS = [
  '/storage/emulated/0/Download',
  '/storage/emulated/0/Downloads',
  '/sdcard/Download',
];

/** Whether a filename is a GGUF, by name alone. */
export function isGgufName(filename: string): boolean {
  return (filename ?? '').trim().toLowerCase().endsWith('.gguf');
}

/**
 * Which role a GGUF found on disk is probably for.
 *
 * Projectors are named for what they are — `mmproj-F16.gguf`,
 * `mmproj-gemma-4-E2B-it-BF16.gguf` — which is a strong enough signal to
 * pre-sort a list of files, though never to override the user.
 */
export function guessRole(filename: string): ModelRole {
  return /mmproj|mm-proj|projector/i.test(filename ?? '') ? 'projector' : 'weights';
}

/**
 * Floors, not estimates.
 *
 * The real weights for Gemma 4 E2B at Q4 are ~3.0 GB and the projector ~1.0 GB,
 * but a floor set near the true size would reject a smaller quantisation or a
 * different model the user has every right to try. These are set only high
 * enough to catch the failure that actually happens: a Hugging Face LFS
 * *pointer* file — a few hundred bytes of text saying where the real weights
 * live — saved instead of the weights themselves.
 */
export const MIN_WEIGHTS_BYTES = 500 * 1024 * 1024;
export const MIN_PROJECTOR_BYTES = 20 * 1024 * 1024;

/**
 * Bundle formats that are not GGUF and never will be.
 *
 * These come from Google's AI Edge Gallery, which runs the same models through
 * LiteRT/MediaPipe — a different runtime entirely. Someone who already runs
 * Gemma on their phone will reach for this file first, and "unable to load
 * model" would tell them nothing about why.
 */
const LITERT_EXTENSIONS = ['.task', '.litertlm', '.tflite', '.bin'];

export interface FileCheck {
  ok: boolean;
  /** Why it was refused, written for the person who picked it. */
  reason?: string;
}

function describeRole(role: ModelRole): string {
  return role === 'weights' ? 'model' : 'projector';
}

/** Human-readable size, for both error messages and the settings screen. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'unknown size';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Whether a picked file can plausibly be what it was picked as.
 *
 * The order matters: the format check runs before the size check, because a
 * 3 GB `.task` bundle would pass on size and the useful thing to say about it
 * is that it is the wrong format, not that it is the wrong size.
 */
export function checkModelFile(
  role: ModelRole,
  filename: string,
  sizeBytes: number
): FileCheck {
  const name = (filename ?? '').trim().toLowerCase();
  const noun = describeRole(role);

  const litert = LITERT_EXTENSIONS.find(extension => name.endsWith(extension));
  if (litert) {
    return {
      ok: false,
      reason:
        `A ${litert} file is a LiteRT bundle — the format Google's AI Edge Gallery ` +
        'uses. This app runs llama.cpp, which reads GGUF only. Download the .gguf ' +
        'build of the same model instead.',
    };
  }

  if (name && !name.endsWith('.gguf')) {
    return {
      ok: false,
      reason: `That isn't a .gguf file. The ${noun} has to be in GGUF format.`,
    };
  }

  const floor = role === 'weights' ? MIN_WEIGHTS_BYTES : MIN_PROJECTOR_BYTES;
  if (sizeBytes < floor) {
    return {
      ok: false,
      reason:
        `That file is only ${formatBytes(sizeBytes)}, which is far too small for a ` +
        `${noun}. This usually means a Hugging Face pointer file was saved instead ` +
        'of the real weights — open the file page and use the download button.',
    };
  }

  return { ok: true };
}

/**
 * Warns when the two files look like they came from different places.
 *
 * A projector only speaks to the model it was trained beside. Pairing Gemma's
 * weights with another model's projector loads without complaint and produces
 * confident nonsense about every image, which is close to impossible to
 * recognise as a configuration problem.
 *
 * A guess from filenames and nothing more, so it advises rather than blocks.
 */
export function looksMismatched(weightsName: string, projectorName: string): boolean {
  if (!weightsName || !projectorName) return false;

  const family = (name: string) =>
    name.toLowerCase().match(/gemma|llama|qwen|mistral|phi|smol/)?.[0] ?? null;

  const weightsFamily = family(weightsName);
  const projectorFamily = family(projectorName);

  // Unrecognisable on either side is not evidence of a mismatch.
  if (!weightsFamily || !projectorFamily) return false;
  return weightsFamily !== projectorFamily;
}

/**
 * A path llama.cpp can open.
 *
 * It opens files with the C library and does not understand URI schemes, so a
 * `file://` prefix has to come off — and the percent-escapes with it, since a
 * path with a space in it arrives as `%20` and the C call would look for a
 * directory spelled that way.
 */
export function toPlainPath(uri: string): string {
  const withoutScheme = (uri ?? '').replace(/^file:\/\//, '');
  try {
    return decodeURIComponent(withoutScheme);
  } catch {
    // Malformed escapes: better the raw path than nothing at all.
    return withoutScheme;
  }
}

/** The filename out of a path or URI, for showing what is installed. */
export function basename(uriOrPath: string): string {
  const plain = toPlainPath(uriOrPath);
  return plain.slice(plain.lastIndexOf('/') + 1) || plain;
}
