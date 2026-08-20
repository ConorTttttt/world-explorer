/**
 * Reading a booking PDF, without a native PDF dependency.
 *
 * llama.cpp cannot open a PDF under any model or configuration — it takes text
 * or pixels. So a PDF has to become one of those first, and the app already
 * ships a WebView for the globe, which is enough to run pdf.js in.
 *
 * Two outcomes, and which one happens matters a great deal on an 8 GB phone:
 *
 * - A PDF with a **text layer** (most airline and hotel confirmations, which are
 *   generated rather than scanned) gives its text directly. That goes to the
 *   model as text, so the vision projector never loads — about a gigabyte less
 *   resident and no image prefill to sit through.
 * - A PDF that is really **a photograph in a wrapper** has its pages rendered to
 *   JPEGs and goes down the same path as a camera scan.
 *
 * Everything in this file is pure string work: building the document the WebView
 * runs, and reading what it posts back. The WebView itself lives in
 * components/pdf/PdfExtractor.tsx, so this half can be tested in Node.
 */

/** What came back from the WebView. */
export type PdfExtractionResult =
  | { kind: 'text'; text: string; pageCount: number }
  | { kind: 'images'; pages: string[]; pageCount: number }
  | { kind: 'error'; message: string };

/**
 * Pages beyond this are not read.
 *
 * A confirmation is one or two pages, occasionally three with the terms and
 * conditions. A fifty-page document is not a booking, and rendering it would
 * spend a minute and a lot of memory finding that out.
 */
export const MAX_PDF_PAGES = 4;

/**
 * Below this many characters per page, the text layer is treated as absent.
 *
 * A scanned PDF is rarely empty — it usually carries a stray watermark, a
 * producer string, or a handful of characters from a stamped header. Those
 * would satisfy a `text.length > 0` check and send a blank string to the model,
 * which then invents a booking from nothing. A real confirmation page runs to
 * hundreds of characters.
 */
export const MIN_CHARS_PER_PAGE = 80;

/**
 * Whether an extracted text layer is worth using, as opposed to falling back to
 * rendering the pages as images.
 */
export function hasUsableText(text: string, pageCount: number): boolean {
  if (pageCount <= 0) return false;
  // Collapse whitespace first: a page of nothing but newlines and spaces is a
  // page of nothing, however many characters it technically contains.
  const dense = text.replace(/\s+/g, ' ').trim();
  return dense.length / pageCount >= MIN_CHARS_PER_PAGE;
}

/**
 * The WebView's reply, or an error result.
 *
 * Never throws. The WebView is a separate JS context that can fail in ways this
 * side cannot predict — an out-of-memory kill mid-render posts nothing at all,
 * and a crash can post a fragment — so anything unrecognisable becomes a
 * readable error rather than an exception thrown into a render.
 */
export function readPdfMessage(raw: string): PdfExtractionResult {
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return { kind: 'error', message: 'The PDF reader sent back something unreadable.' };
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { kind: 'error', message: 'The PDF reader sent back something unreadable.' };
  }

  const message = payload as Record<string, unknown>;
  const pageCount = typeof message.pageCount === 'number' ? message.pageCount : 0;

  if (message.kind === 'error') {
    const detail = typeof message.message === 'string' && message.message.trim()
      ? message.message.trim()
      : 'The PDF could not be read.';
    return { kind: 'error', message: detail };
  }

  if (message.kind === 'text' && typeof message.text === 'string') {
    return { kind: 'text', text: message.text, pageCount };
  }

  if (message.kind === 'images' && Array.isArray(message.pages)) {
    const pages = message.pages.filter((page): page is string => typeof page === 'string');
    if (pages.length === 0) {
      return { kind: 'error', message: 'The PDF produced no readable pages.' };
    }
    return { kind: 'images', pages, pageCount: pageCount || pages.length };
  }

  return { kind: 'error', message: 'The PDF reader sent back something unexpected.' };
}

/**
 * The document the WebView runs.
 *
 * `library` and `worker` are the two pdf.js builds from shared/data/pdfjs.json.
 * Both are ES modules, so each is turned into a blob URL and imported — pdf.js
 * v6 ships no UMD build, and an inline `<script type="module">` would keep its
 * exports to itself.
 *
 * The PDF itself is not baked in here. It arrives afterwards through
 * `injectPdfCall()`, which keeps this string constant so the WebView can be
 * built once and reused across scans.
 */
export function buildPdfHtml(library: string, worker: string): string {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body>
<script id="pdfjs-library" type="text/plain">${encodeURIComponent(library)}</script>
<script id="pdfjs-worker" type="text/plain">${encodeURIComponent(worker)}</script>
<script>
(function () {
  var MAX_PAGES = ${MAX_PDF_PAGES};
  var MIN_CHARS_PER_PAGE = ${MIN_CHARS_PER_PAGE};

  function post(payload) {
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }
  }

  function fail(message) {
    post({ kind: 'error', message: String(message) });
  }

  // Read back out of the inert script tags. Held encoded so that a '</script>'
  // inside the minified source cannot close the tag early.
  function sourceOf(id) {
    return decodeURIComponent(document.getElementById(id).textContent);
  }

  function blobUrl(source) {
    return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  }

  var pdfjsReady = null;

  function loadPdfjs() {
    if (!pdfjsReady) {
      pdfjsReady = import(blobUrl(sourceOf('pdfjs-library'))).then(function (lib) {
        // A module Worker built from a blob, because the worker build is also
        // ESM and there is no URL to point workerSrc at.
        lib.GlobalWorkerOptions.workerPort = new Worker(
          blobUrl(sourceOf('pdfjs-worker')),
          { type: 'module' }
        );
        return lib;
      });
    }
    return pdfjsReady;
  }

  function base64ToBytes(base64) {
    var binary = atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function pageText(page) {
    return page.getTextContent().then(function (content) {
      return content.items.map(function (item) { return item.str; }).join(' ');
    });
  }

  function pageImage(page) {
    // Scale for legibility rather than fidelity: the model has to read small
    // print, and a page rendered at CSS size is unreadable at any token budget.
    var viewport = page.getViewport({ scale: 2 });
    var canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;

    return page
      .render({ canvasContext: canvas.getContext('2d'), viewport: viewport })
      .promise.then(function () {
        return canvas.toDataURL('image/jpeg', 0.85);
      });
  }

  window.__extractPdf = function (base64) {
    loadPdfjs()
      .then(function (lib) {
        return lib.getDocument({ data: base64ToBytes(base64) }).promise;
      })
      .then(function (doc) {
        var count = Math.min(doc.numPages, MAX_PAGES);
        var pages = [];
        for (var i = 1; i <= count; i += 1) pages.push(doc.getPage(i));

        return Promise.all(pages).then(function (loaded) {
          return Promise.all(loaded.map(pageText)).then(function (texts) {
            var text = texts.join('\\n\\n');
            var dense = text.replace(/\\s+/g, ' ').trim();

            // Same rule as hasUsableText() on the other side. Applied here too
            // so a text-layer PDF never pays for a render it doesn't need.
            if (dense.length / count >= MIN_CHARS_PER_PAGE) {
              post({ kind: 'text', text: text, pageCount: count });
              return null;
            }

            return Promise.all(loaded.map(pageImage)).then(function (images) {
              post({ kind: 'images', pages: images, pageCount: count });
              return null;
            });
          });
        });
      })
      .catch(function (err) {
        fail((err && err.message) || 'The PDF could not be opened.');
      });
  };

  post({ kind: 'ready' });
})();
</script>
</body>
</html>`;
}

/**
 * The call that hands a PDF to the document above.
 *
 * Returned as a string for `injectJavaScript`, which evaluates it in the
 * WebView. The base64 is embedded rather than passed through a message channel
 * because injectJavaScript is the only direction that carries a payload in.
 */
export function injectPdfCall(base64: string): string {
  // The trailing `true;` is required by injectJavaScript on iOS, which warns
  // when the evaluated script's completion value is an object.
  return `window.__extractPdf(${JSON.stringify(base64)}); true;`;
}
