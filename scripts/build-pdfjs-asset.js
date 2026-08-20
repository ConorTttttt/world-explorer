// Regenerates shared/data/pdfjs.json from the installed pdfjs-dist (Apache-2.0).
//
// Run after changing the pdfjs-dist version:
//
//   npm install --save-dev pdfjs-dist@<version>
//   node scripts/build-pdfjs-asset.js
//
// Why an asset at all: the PDF reader runs inside a WebView, and the WebView
// has to be handed the library as source text. A <script src> pointing at a CDN
// would be simpler, but a document scanner has to work on a plane — see the
// globe, which does load from unpkg and is useless offline because of it.
//
// Why JSON rather than a .js asset: Metro imports JSON with no extra config,
// where a raw .js file would need assetExts wiring in a metro.config.js this
// project doesn't have. The cost is the escaping, which is a few percent.
//
// The `legacy` builds are the ones targeting older JS engines. They are still
// ESM, so both halves are loaded as modules in the WebView.
const fs = require('fs');
const path = require('path');

const PROJECT = path.join(__dirname, '..');
const DIST = path.join(PROJECT, 'node_modules', 'pdfjs-dist');

function read(relative) {
  const full = path.join(DIST, relative);
  if (!fs.existsSync(full)) {
    console.error(`Missing ${relative} — is pdfjs-dist installed?`);
    process.exit(1);
  }
  return fs.readFileSync(full, 'utf8');
}

const version = JSON.parse(read('package.json')).version;
const library = read(path.join('legacy', 'build', 'pdf.min.mjs'));
const worker = read(path.join('legacy', 'build', 'pdf.worker.min.mjs'));

const out = path.join(PROJECT, 'shared', 'data', 'pdfjs.json');
fs.writeFileSync(out, JSON.stringify({ version, library, worker }));

const bytes = fs.statSync(out).size;
console.log('pdfjs-dist version:', version);
console.log('library           :', (library.length / 1024).toFixed(0) + ' KB');
console.log('worker            :', (worker.length / 1024).toFixed(0) + ' KB');
console.log('written           :', (bytes / 1024).toFixed(0) + ' KB ->', path.relative(PROJECT, out));
