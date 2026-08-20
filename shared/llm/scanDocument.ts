import { ParsedAccommodation, ParsedFlight } from '../types';
import {
  ScanKind, buildExtractionPrompt, readAccommodation, readFlight,
  ACCOMMODATION_SCHEMA, FLIGHT_SCHEMA,
} from '../utils/documentExtraction';
import { PdfExtractionResult } from '../utils/pdfExtraction';
import { LlmUnavailableError, ScanStage, runExtraction } from './llamaRuntime';

/**
 * One scan, end to end: a photo or a PDF in, a booking the review screen can
 * show out.
 *
 * The interesting decision is made here rather than in the runtime. A PDF that
 * carries a text layer — which most airline and hotel confirmations do — never
 * touches the vision path: no projector is loaded, about a gigabyte less is
 * resident, and there is no image prefill to wait through. Only a photo, or a
 * PDF that is really a scan in a wrapper, pays for that.
 *
 * The PDF reader is injected rather than imported, because it lives in a
 * WebView that has to be mounted by a screen. That also keeps this function
 * independent of React.
 */

export type ScanProgress =
  | 'reading-document'
  | 'loading-model'
  | 'loading-vision'
  | 'extracting'
  | 'understanding';

export interface ScanInput {
  /** Which review screen the result is destined for. */
  kind: ScanKind;
  /** The picked file — a photo or a PDF. */
  uri: string;
  isPdf: boolean;
}

export interface ScanDeps {
  weightsPath: string;
  projectorPath: string | null;
  /** Bound to a mounted PdfExtractor; only called for PDFs. */
  extractPdf: (uri: string) => Promise<PdfExtractionResult>;
  onProgress?: (stage: ScanProgress) => void;
}

export type ScanOutcome =
  | { status: 'accommodation'; value: ParsedAccommodation }
  | { status: 'flight'; value: ParsedFlight }
  | { status: 'failed'; message: string };

/** Maps the runtime's own stages onto the ones the sheet shows. */
function forwardStage(onProgress?: (stage: ScanProgress) => void) {
  return (stage: ScanStage) => {
    if (stage === 'loading-model') onProgress?.('loading-model');
    else if (stage === 'loading-vision') onProgress?.('loading-vision');
    else if (stage === 'reading') onProgress?.('understanding');
  };
}

/**
 * What gets kept on the vault document as the record of what was read.
 *
 * A photo has no text to keep, and an empty `rawText` would leave a document
 * whose notes say nothing about where it came from — so it gets a line saying
 * what it was instead.
 */
function describeSource(isPdf: boolean, text: string | null): string {
  if (text) return text;
  const when = new Date().toLocaleDateString();
  return isPdf ? `Scanned PDF, ${when}` : `Scanned photo, ${when}`;
}

export async function scanDocument(
  { kind, uri, isPdf }: ScanInput,
  { weightsPath, projectorPath, extractPdf, onProgress }: ScanDeps
): Promise<ScanOutcome> {
  let documentText: string | null = null;
  let images: string[] = [];

  try {
    if (isPdf) {
      onProgress?.('reading-document');
      const pdf = await extractPdf(uri);

      if (pdf.kind === 'error') {
        return { status: 'failed', message: pdf.message };
      }
      if (pdf.kind === 'text') {
        documentText = pdf.text;
      } else {
        // A scanned PDF. The pages are data URLs the projector can take
        // directly, so they never touch the filesystem.
        images = pdf.pages;
      }
    } else {
      images = [uri];
    }

    if (!documentText && images.length === 0) {
      return { status: 'failed', message: 'There was nothing readable in that document.' };
    }

    onProgress?.('extracting');

    const result = await runExtraction({
      weightsPath,
      projectorPath,
      prompt: buildExtractionPrompt(kind),
      schema: kind === 'flight' ? FLIGHT_SCHEMA : ACCOMMODATION_SCHEMA,
      text: documentText ?? undefined,
      images,
      onStage: forwardStage(onProgress),
    });

    const source = {
      rawText: describeSource(isPdf, documentText),
      // The file the user picked, so the review screen can file it in the vault
      // alongside what was read out of it.
      sourceUri: uri,
    };

    if (kind === 'flight') {
      const flight = readFlight(result.answer, source);
      return flight
        ? { status: 'flight', value: flight }
        : {
            status: 'failed',
            message: 'No flight details could be read from that document.',
          };
    }

    const accommodation = readAccommodation(result.answer, source);
    return accommodation
      ? { status: 'accommodation', value: accommodation }
      : {
          status: 'failed',
          message: 'No booking details could be read from that document.',
        };
  } catch (err) {
    if (err instanceof LlmUnavailableError) {
      return { status: 'failed', message: err.message };
    }
    console.error(err);
    return {
      status: 'failed',
      message: 'Something went wrong reading the document. Please try again.',
    };
  }
}
