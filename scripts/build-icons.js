// Regenerates the app icons from assets/logo.jfif.
//
//   node scripts/build-icons.js
//
// The source is already icon-shaped — a navy rounded square with the compass
// artwork on it — but it is sitting on a white page with a drop shadow. Both
// stores mask the icon themselves, so what they want is the artwork full-bleed
// with no surround; handing over the white page would put a white frame around
// a rounded icon inside a rounded mask.
//
// Three steps: find the artwork, drop the white it sits on, and emit the two
// sizes app.json refers to.
//
// jimp-compact comes in with @expo/image-utils, so this needs no dependency of
// its own.
const path = require('path');
const Jimp = require('jimp-compact');

const PROJECT = path.join(__dirname, '..');
const SOURCE = path.join(PROJECT, 'assets', 'logo.jfif');
const ICON = path.join(PROJECT, 'assets', 'icon.png');
const ADAPTIVE = path.join(PROJECT, 'assets', 'adaptive-icon.png');

const SIZE = 1024;

/**
 * Anything lighter than this counts as page rather than artwork.
 *
 * The drop shadow bottoms out around 226, and the navy is far below 200, so
 * this separates them cleanly. The white *inside* the artwork — the compass and
 * the plane — is also above it, which is why the fill below is a flood from the
 * edges rather than a blanket replace: a blanket one would erase the compass.
 */
const LIGHT_THRESHOLD = 200;

/**
 * How much of the adaptive icon the artwork may occupy.
 *
 * Android masks the foreground to a shape it does not tell you in advance and
 * can animate it beyond its bounds, so only the middle ~66% is guaranteed to
 * survive. 62% leaves a margin on top of that.
 */
const ADAPTIVE_SCALE = 0.62;

/**
 * The luminance band that separates the compass from the tile behind it.
 *
 * Measured, not guessed: across the finished icon the navy sits between 6 and
 * 58, the white artwork between 211 and 255, and only about a twentieth of the
 * pixels fall in between — those are the antialiased edges. The band sits well
 * inside that gap: starting at 70 left a faint ghost of the tile's outline,
 * because the navy carries a gradient whose lighter end climbs into the low
 * 70s. Ramping across 120–200 clears it and still keeps the edges smooth
 * rather than jagged.
 */
const ARTWORK_FLOOR = 120;
const ARTWORK_CEILING = 200;

function luminance(rgba) {
  return 0.299 * rgba.r + 0.587 * rgba.g + 0.114 * rgba.b;
}

function isLight(img, x, y) {
  return luminance(Jimp.intToRGBA(img.getPixelColor(x, y))) > LIGHT_THRESHOLD;
}

/** The tight box around everything that isn't page. */
function artworkBounds(img) {
  const { width, height } = img.bitmap;
  let top = height;
  let left = width;
  let right = -1;
  let bottom = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (isLight(img, x, y)) continue;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      if (x < left) left = x;
      if (x > right) right = x;
    }
  }

  if (right < 0) throw new Error('No artwork found — the source looks blank.');
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/**
 * Replaces the page colour still showing in the rounded corners with the
 * artwork's own navy.
 *
 * A flood from the four corners, so only light pixels connected to an edge are
 * touched. The compass and the plane are white too, but they are surrounded by
 * navy and never reached.
 */
function fillCorners(img, fill) {
  const { width, height } = img.bitmap;
  const seen = new Uint8Array(width * height);
  const stack = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]];

  while (stack.length > 0) {
    const [x, y] = stack.pop();
    if (x < 0 || y < 0 || x >= width || y >= height) continue;

    const index = y * width + x;
    if (seen[index]) continue;
    seen[index] = 1;

    if (!isLight(img, x, y)) continue;

    img.setPixelColor(fill, x, y);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
}

async function main() {
  const source = await Jimp.read(SOURCE);
  const bounds = artworkBounds(source);

  const art = source.clone().crop(bounds.left, bounds.top, bounds.width, bounds.height);

  // Sampled from inside the artwork rather than hardcoded, so a re-coloured
  // logo keeps working without editing this script.
  const navy = art.getPixelColor(Math.floor(art.bitmap.width / 2), 4);

  fillCorners(art, navy);

  // The crop is very nearly square but not exactly; letting resize stretch it
  // would skew the compass, so it goes onto a square of its own colour.
  const side = Math.max(art.bitmap.width, art.bitmap.height);
  const squared = new Jimp(side, side, navy).composite(
    art,
    Math.floor((side - art.bitmap.width) / 2),
    Math.floor((side - art.bitmap.height) / 2)
  );

  await squared.clone().resize(SIZE, SIZE).writeAsync(ICON);

  // The adaptive foreground is the compass alone, on transparency.
  //
  // Not the whole tile: Android composites the foreground over
  // adaptiveIcon.backgroundColor, and a navy tile on a navy background draws a
  // visible square-within-a-square as soon as the two shades differ at all —
  // which they do, since the tile carries a gradient and the background is one
  // flat colour. Lifting the artwork out and letting the background be the
  // background is what an adaptive icon is actually for.
  const inner = Math.round(SIZE * ADAPTIVE_SCALE);
  const offset = Math.round((SIZE - inner) / 2);

  const lifted = squared.clone().resize(inner, inner);
  lifted.scan(0, 0, lifted.bitmap.width, lifted.bitmap.height, function scanner(x, y, idx) {
    const data = this.bitmap.data;
    const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    const alpha = (lum - ARTWORK_FLOOR) / (ARTWORK_CEILING - ARTWORK_FLOOR);

    data[idx] = 255;
    data[idx + 1] = 255;
    data[idx + 2] = 255;
    data[idx + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
  });

  const foreground = new Jimp(SIZE, SIZE, 0x00000000).composite(lifted, offset, offset);
  await foreground.writeAsync(ADAPTIVE);

  const rgba = Jimp.intToRGBA(navy);
  const hex = `#${[rgba.r, rgba.g, rgba.b]
    .map(v => v.toString(16).padStart(2, '0'))
    .join('')}`;

  console.log('source      :', `${source.bitmap.width}x${source.bitmap.height}`);
  console.log('artwork box :', `${bounds.width}x${bounds.height} at ${bounds.left},${bounds.top}`);
  console.log('navy        :', hex);
  console.log('icon        :', path.relative(PROJECT, ICON), `${SIZE}x${SIZE}`);
  console.log('adaptive    :', path.relative(PROJECT, ADAPTIVE), `compass lifted onto transparency, ${inner}px`);
  console.log('\nSet android.adaptiveIcon.backgroundColor to', hex, 'to match.');
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
