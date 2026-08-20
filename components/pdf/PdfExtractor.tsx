import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { File } from 'expo-file-system';
import {
  PdfExtractionResult, buildPdfHtml, injectPdfCall, readPdfMessage,
} from '../../shared/utils/pdfExtraction';

/**
 * How long a PDF gets before it's called a failure.
 *
 * Generous because the slow case is rendering four pages to JPEG on a phone
 * that may already be holding a language model. A hang past this is a WebView
 * that died quietly — Android reclaims its renderer process under memory
 * pressure without telling the app, and the promise would otherwise never
 * settle and no error would ever reach the user.
 */
const TIMEOUT_MS = 45_000;

export interface PdfExtractorHandle {
  /**
   * Reads a PDF and resolves with its text, or with its pages as JPEG data
   * URLs when it has no text layer worth using. Never rejects — failures come
   * back as an 'error' result, since a bad PDF is an outcome to show rather
   * than an exception to catch at every call site.
   */
  extract: (uri: string) => Promise<PdfExtractionResult>;
}

/**
 * A hidden WebView that reads PDFs with a bundled pdf.js.
 *
 * Mount it once on whatever screen scans documents and drive it through the
 * ref. It renders nothing: `display: none` would stop some WebView builds
 * evaluating at all, so it's a zero-sized view instead.
 *
 * Why a WebView rather than a native PDF library: there is no native
 * dependency to add, no second EAS build to wait for, and this project already
 * ships react-native-webview for the globe.
 */
export const PdfExtractor = forwardRef<PdfExtractorHandle, object>(function PdfExtractor(_, ref) {
  const webRef = useRef<WebView | null>(null);

  /** The scan in flight. Only one at a time — the WebView is single-threaded. */
  const pending = useRef<{
    resolve: (result: PdfExtractionResult) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);

  // Required lazily so the ~1.8 MB of library source is parsed the first time a
  // PDF is scanned, rather than on every cold start of the app.
  const html = useMemo(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pdfjs = require('../../shared/data/pdfjs.json') as {
      library: string;
      worker: string;
    };
    return buildPdfHtml(pdfjs.library, pdfjs.worker);
  }, []);

  /** Settles the in-flight scan, if there still is one. */
  const settle = useCallback((result: PdfExtractionResult) => {
    const current = pending.current;
    if (!current) return;
    clearTimeout(current.timer);
    pending.current = null;
    current.resolve(result);
  }, []);

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const raw = event.nativeEvent.data;
      // The document announces itself once it has loaded; nothing to settle.
      if (raw.includes('"ready"') && !pending.current) return;
      settle(readPdfMessage(raw));
    },
    [settle]
  );

  useImperativeHandle(
    ref,
    () => ({
      extract: (uri: string) =>
        new Promise<PdfExtractionResult>(resolve => {
          if (pending.current) {
            resolve({ kind: 'error', message: 'Already reading another document.' });
            return;
          }

          const timer = setTimeout(() => {
            settle({ kind: 'error', message: 'Reading the PDF took too long.' });
          }, TIMEOUT_MS);

          pending.current = { resolve, timer };

          // base64 rather than bytes: injectJavaScript takes a source string,
          // so the file has to survive as text on the way in.
          new File(uri)
            .base64()
            .then(base64 => {
              webRef.current?.injectJavaScript(injectPdfCall(base64));
            })
            .catch((err: unknown) => {
              settle({
                kind: 'error',
                message: err instanceof Error ? err.message : 'The PDF could not be opened.',
              });
            });
        }),
    }),
    [settle]
  );

  return (
    <View style={styles.host} pointerEvents="none">
      <WebView
        ref={webRef}
        source={{ html }}
        onMessage={handleMessage}
        // The library and the worker are both blob URLs built in-page.
        originWhitelist={['*']}
        javaScriptEnabled
        // Rendering a page to a canvas is the memory-hungry half of this.
        androidLayerType="software"
        onError={() =>
          settle({ kind: 'error', message: 'The PDF reader failed to start.' })
        }
        onRenderProcessGone={() =>
          // Android killed the renderer, usually for memory. Without this the
          // promise would sit until the timeout with no explanation.
          settle({ kind: 'error', message: 'The PDF reader ran out of memory.' })
        }
      />
    </View>
  );
});

const styles = StyleSheet.create({
  // Zero-sized rather than display:none — a WebView that is never laid out
  // does not reliably run its scripts on Android.
  host: { width: 0, height: 0, opacity: 0, position: 'absolute' },
});
