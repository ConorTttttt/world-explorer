import * as ImagePicker from 'expo-image-picker';
import { deletePhoto, persistInto } from './photos';

/**
 * Cover photos chosen for a trip's hero, kept apart from the journal shots in
 * photos/. The separation is what makes cleanup safe: anything in here was
 * picked for exactly one trip's hero and is referenced nowhere else, so
 * replacing or removing a cover can delete the file, while a journal photo
 * pinned as a cover must be left alone — a stop still shows it.
 */
const COVER_DIR = 'trip-covers';

/**
 * Quality sits above the journal's 0.7: a cover is shown 240px tall across the
 * full width, where the compression the thumbnails get away with is visible.
 */
const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'],
  quality: 0.85,
};

/**
 * Opens the photo library for one image and returns it exactly as picked —
 * not yet copied into trip-covers/. The cover picker crops before persisting,
 * so the caller is expected to run the result through `persistCover` (or
 * discard it) rather than treat this URI as permanent.
 */
export async function pickRawCoverPhoto(): Promise<string | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;

  const result = await ImagePicker.launchImageLibraryAsync(PICKER_OPTIONS);
  if (result.canceled || result.assets.length === 0) return null;

  return result.assets[0].uri;
}

/** Copies a (already cropped) cover image into its permanent home. */
export function persistCover(uri: string): string {
  return persistInto(uri, COVER_DIR);
}

/** True when this URI is a cover we copied in, rather than a pinned journal photo. */
export function isOwnedCover(uri: string | null | undefined): boolean {
  return !!uri && uri.includes(`/${COVER_DIR}/`);
}

/**
 * Deletes a cover file, but only one of ours. Passing a journal photo that was
 * pinned through the cover picker is a no-op: the stop it belongs to still
 * renders it, and deleting the file would leave that stop with a broken image.
 */
export function discardCover(uri: string | null | undefined) {
  if (isOwnedCover(uri)) deletePhoto(uri as string);
}
