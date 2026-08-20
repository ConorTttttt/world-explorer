import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

/**
 * Picked images live in a cache/temp location that isn't guaranteed to
 * survive app restarts, so every picked photo is copied into its own
 * subdirectory of the document directory (which is), and only that copy's
 * URI is ever stored.
 *
 * Keyed by subdirectory name: journal shots go to photos/, trip covers to
 * trip-covers/, so a cover the user swaps out can be cleaned up without having
 * to work out whether some stop still references the file.
 */
const dirs = new Map<string, Directory>();

/**
 * Resolved on first use rather than at import time. Touching the filesystem
 * while the module loads means any failure there — an unavailable document
 * directory, a platform without this API — throws during import and takes down
 * every screen that transitively imports this file, rather than just the photo
 * picker. Trip stops import it, so that would be the whole app.
 */
function ensureDir(name: string): Directory {
  let dir = dirs.get(name);
  if (!dir) {
    dir = new Directory(Paths.document, name);
    dirs.set(name, dir);
  }
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

function extensionOf(uri: string): string {
  return uri.match(/\.[a-zA-Z0-9]+$/)?.[0] ?? '.jpg';
}

/**
 * Copies one picked image into `dirName` under the document directory and
 * returns the permanent URI. Exported so other pickers (trip covers) get the
 * same naming and the same guarantee without duplicating the copy.
 */
export function persistInto(sourceUri: string, dirName: string): string {
  const dir = ensureDir(dirName);
  const filename = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}${extensionOf(sourceUri)}`;
  const dest = new File(dir, filename);
  new File(sourceUri).copy(dest);
  return dest.uri;
}

function persist(sourceUri: string): string {
  return persistInto(sourceUri, 'photos');
}

/** Copies an (already cropped) avatar image into its permanent home. */
export function persistPhoto(sourceUri: string): string {
  return persist(sourceUri);
}

const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'],
  quality: 0.7,
};

/** Opens the photo library for a single image and returns its persisted URI, or null if cancelled/denied. */
export async function pickPhoto(): Promise<string | null> {
  const uri = await pickRawPhoto();
  return uri ? persist(uri) : null;
}

/**
 * Opens the photo library for a single image and returns it exactly as picked
 * — not yet copied anywhere permanent. For flows that crop before persisting
 * (the avatar and trip-cover pickers): persisting the original first would
 * leave an orphaned, uncropped copy behind every time.
 */
export async function pickRawPhoto(): Promise<string | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;

  const result = await ImagePicker.launchImageLibraryAsync(PICKER_OPTIONS);
  if (result.canceled || result.assets.length === 0) return null;

  return result.assets[0].uri;
}

/** Opens the photo library for multiple images and returns their persisted URIs (empty if cancelled/denied). */
export async function pickPhotos(selectionLimit = 10): Promise<string[]> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return [];

  const result = await ImagePicker.launchImageLibraryAsync({
    ...PICKER_OPTIONS,
    allowsMultipleSelection: true,
    selectionLimit,
  });
  if (result.canceled) return [];

  return result.assets.map(a => persist(a.uri));
}

/** Best-effort cleanup for a photo that's no longer referenced anywhere. */
export function deletePhoto(uri: string) {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Not fatal — an orphaned file just sits unused in the app's own storage.
  }
}
