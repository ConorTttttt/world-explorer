import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/**
 * Small base64 thumbnails of a stop's photos, for the pins on the globe.
 *
 * The globe is a WebView, and a page loaded from an HTML string has no origin
 * of its own — whether it may read a `file://` image from the app's document
 * directory comes down to the platform's file-access rules, which differ by
 * Android version. A data URI sidesteps the question entirely: the bytes travel
 * with the markup, so the pin either has its photo or it doesn't, with no
 * platform in between.
 *
 * That only works because they're tiny. A stop's full photo is a few hundred
 * kilobytes, which base64 across the bridge for twenty stops would be several
 * megabytes; downscaled to a pin's worth of pixels it's a few kilobytes each.
 */

/** Rendered at 36px on the globe, so this stays crisp on a 3x screen. */
const THUMB_WIDTH = 108;

/** Low enough to keep the payload small — it's a 36px circle on a moving globe. */
const THUMB_QUALITY = 0.5;

/**
 * Resolved thumbnails, keyed by source URI. Photos are immutable once written
 * (the picker copies each into the document directory under a fresh name), so a
 * hit is always still correct and the same trip reopened costs nothing.
 */
const cache = new Map<string, string | null>();

/** In-flight renders, so opening a trip twice doesn't encode everything twice. */
const pending = new Map<string, Promise<string | null>>();

async function render(uri: string): Promise<string | null> {
  try {
    const context = ImageManipulator.manipulate(uri);
    context.resize({ width: THUMB_WIDTH });
    const image = await context.renderAsync();
    const result = await image.saveAsync({
      compress: THUMB_QUALITY,
      format: SaveFormat.JPEG,
      base64: true,
    });
    return result.base64 ? `data:image/jpeg;base64,${result.base64}` : null;
  } catch {
    // A photo whose file has gone, or a format the decoder won't take. The pin
    // falls back to its transport icon, which is a fine thing for it to be.
    return null;
  }
}

/** A data-URI thumbnail for one photo, or null if it can't be made. */
export function getThumbnail(uri: string): Promise<string | null> {
  const cached = cache.get(uri);
  if (cached !== undefined) return Promise.resolve(cached);

  const inFlight = pending.get(uri);
  if (inFlight) return inFlight;

  const job = render(uri).then(result => {
    cache.set(uri, result);
    pending.delete(uri);
    return result;
  });

  pending.set(uri, job);
  return job;
}

/**
 * Thumbnails for a list of stops, one entry per stop and null where the stop
 * has no photo. Resolved together rather than one at a time so the globe can
 * patch every pin in a single message.
 */
export function getStopThumbnails(
  photoUris: (string | null)[]
): Promise<(string | null)[]> {
  return Promise.all(photoUris.map(uri => (uri ? getThumbnail(uri) : null)));
}
