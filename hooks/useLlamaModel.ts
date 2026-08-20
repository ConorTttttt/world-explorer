import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import {
  DOWNLOAD_DIRS, ModelRole, ModelSource, basename, checkModelFile, guessRole, isGgufName,
  toPlainPath,
} from '../shared/utils/modelFiles';
import { refreshStorage, useStorage } from './useStorage';

/**
 * Getting a GGUF model onto the device and remembering where it is.
 *
 * Nothing here loads or runs anything — that needs llama.rn, which needs a
 * native build. This half is plain file handling and works today, so the
 * several gigabytes can be sorted out while the build is still being set up.
 *
 * Two ways in, and the first is the one to prefer:
 *
 * - **Link** a file already in Downloads. Stores its path and copies nothing.
 *   Needs All Files Access, because llama.cpp opens the file with the C
 *   library and Android will not hand out a shared-storage path without it.
 * - **Import** through the document picker, which copies the file into the
 *   app's own storage. Needs no permission at all, and is the fallback for
 *   when All Files Access is refused or the file is somewhere unusual.
 */

export const MODEL_WEIGHTS_KEY = 'we_llm_weights';
export const MODEL_PROJECTOR_KEY = 'we_llm_projector';

/** Subdirectory of the document directory holding imported copies. */
const MODEL_DIR = 'llm';

export interface InstalledModelFile {
  /**
   * A plain POSIX path, already stripped of any `file://` scheme — the form
   * llama.cpp can open. Not a URI, deliberately: storing one would push the
   * conversion onto every reader and one of them would forget.
   */
  path: string;
  filename: string;
  sizeBytes: number;
  source: ModelSource;
  importedAt: string; // ISO timestamp
}

function storageKey(role: ModelRole): string {
  return role === 'weights' ? MODEL_WEIGHTS_KEY : MODEL_PROJECTOR_KEY;
}

function copyTarget(role: ModelRole): File {
  const dir = new Directory(Paths.document, MODEL_DIR);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return new File(dir, role === 'weights' ? 'weights.gguf' : 'projector.gguf');
}

/**
 * The model's weights, if one has been set up.
 *
 * Read-only on purpose: the file on disk and the record of it have to move
 * together, so writes go through the functions below.
 */
export function useModelWeights() {
  const [file, , isLoaded] = useStorage<InstalledModelFile | null>(MODEL_WEIGHTS_KEY, null);
  return [file, isLoaded] as const;
}

/** The multimodal projector, if one has been set up. */
export function useModelProjector() {
  const [file, , isLoaded] = useStorage<InstalledModelFile | null>(MODEL_PROJECTOR_KEY, null);
  return [file, isLoaded] as const;
}

async function writeRecord(role: ModelRole, record: InstalledModelFile | null): Promise<void> {
  const key = storageKey(role);
  await AsyncStorage.setItem(key, JSON.stringify(record));
  // useStorage caches per key, so a direct write has to be pushed back into
  // that cache or mounted screens keep rendering the pre-write value.
  await refreshStorage([key]);
}

/* -------------------------------------------------------------------------- */
/* Finding what's already on the phone                                         */
/* -------------------------------------------------------------------------- */

/** A GGUF sitting in shared storage, not yet chosen. */
export interface FoundModel {
  path: string;
  filename: string;
  sizeBytes: number;
  /** What the filename suggests it is. The user can still say otherwise. */
  likelyRole: ModelRole;
}

/**
 * Every GGUF in the usual download folders.
 *
 * Returns empty both when there is genuinely nothing there and when the app
 * lacks All Files Access — the two are indistinguishable from here, because
 * Android answers an unpermitted listing with "no such directory" rather than
 * an error worth catching. The screen treats an empty result as "either", which
 * is the only honest reading.
 *
 * Only the top level of each folder is scanned. Recursing shared storage on a
 * phone with a few thousand files is slow enough to look broken, and a model
 * downloaded by a browser lands at the top level.
 */
export function listDownloadedModels(): FoundModel[] {
  const found: FoundModel[] = [];
  const seen = new Set<string>();

  DOWNLOAD_DIRS.forEach(dirPath => {
    try {
      const dir = new Directory(dirPath);
      if (!dir.exists) return;

      dir.list().forEach(entry => {
        if (!(entry instanceof File)) return;

        const path = toPlainPath(entry.uri);
        const filename = basename(path);
        if (!isGgufName(filename)) return;

        // /sdcard is a symlink to /storage/emulated/0 on most devices, so the
        // same file turns up twice under two names.
        const key = `${filename}:${entry.size ?? 0}`;
        if (seen.has(key)) return;
        seen.add(key);

        found.push({
          path,
          filename,
          sizeBytes: entry.size ?? 0,
          likelyRole: guessRole(filename),
        });
      });
    } catch {
      // An unreadable folder is the normal case without All Files Access.
      // Nothing to report per-folder; the empty result says it.
    }
  });

  return found.sort((a, b) => b.sizeBytes - a.sizeBytes);
}

/**
 * Whether a set-up file is still where it was left.
 *
 * Only meaningful for linked files, which the app does not own — the user is
 * free to clear their Downloads folder and Android's storage manager is free to
 * do it for them.
 */
export function modelFileExists(file: InstalledModelFile | null): boolean {
  if (!file) return false;
  try {
    return new File(file.path).exists;
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/* Setting one up                                                              */
/* -------------------------------------------------------------------------- */

export type ImportOutcome =
  | { status: 'ready'; file: InstalledModelFile }
  | { status: 'cancelled' }
  | { status: 'rejected'; reason: string };

/** Drops the app's own copy, if this role had one. */
function discardCopy(role: ModelRole): void {
  try {
    const existing = copyTarget(role);
    if (existing.exists) existing.delete();
  } catch {
    // A stranded copy wastes space but breaks nothing.
  }
}

/**
 * Uses a file where it already is, storing only its path.
 *
 * The cheap path, and the right default: a model is gigabytes, and copying it
 * into the app leaves two of them on the phone unless the user thinks to go
 * back and delete the original.
 */
export async function linkModelFile(
  role: ModelRole,
  found: FoundModel
): Promise<ImportOutcome> {
  const check = checkModelFile(role, found.filename, found.sizeBytes);
  if (!check.ok) {
    return { status: 'rejected', reason: check.reason ?? 'That file cannot be used.' };
  }

  // Switching from a copy to a link: the copy is now dead weight.
  discardCopy(role);

  const record: InstalledModelFile = {
    path: found.path,
    filename: found.filename,
    sizeBytes: found.sizeBytes,
    source: 'linked',
    importedAt: new Date().toISOString(),
  };

  await writeRecord(role, record);
  return { status: 'ready', file: record };
}

/**
 * Picks a GGUF and copies it into the app's own storage.
 *
 * The fallback, for when the file cannot be read where it lies. Three things
 * here are load-bearing and none are obvious:
 *
 * - The MIME filter has to be the wildcard. GGUF has no registered MIME type,
 *   so any narrower filter greys the file out in the picker and it cannot be
 *   chosen at all.
 * - `copyToCacheDirectory: true`. The picker returns a `content://` URI, which
 *   has no underlying `java.io.File` — expo-file-system's copy and move both
 *   resolve one and throw on a content URI. Only the picker's own native code
 *   can read through the content resolver, so it has to do the staging.
 * - **Move**, not copy, out of the cache. Both live on the app's internal
 *   volume, so the move is a rename: instant, and it never holds two copies of
 *   three gigabytes at once.
 */
export async function importModelFile(role: ModelRole): Promise<ImportOutcome> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
  });

  if (picked.canceled || !picked.assets?.length) return { status: 'cancelled' };

  const asset = picked.assets[0];
  const filename = asset.name ?? 'model.gguf';

  // The picker reports a size for most providers; fall back to the staged file
  // when it doesn't, since the size check is what catches LFS pointer files.
  const staged = new File(asset.uri);
  const sizeBytes = asset.size ?? staged.size ?? 0;

  const check = checkModelFile(role, filename, sizeBytes);
  if (!check.ok) {
    // Leave nothing behind: the staged copy of a rejected file is dead weight,
    // and for a real model that is gigabytes of it.
    try {
      if (staged.exists) staged.delete();
    } catch {
      // The cache is the system's to clear; failing to tidy is not an error.
    }
    return { status: 'rejected', reason: check.reason ?? 'That file cannot be used.' };
  }

  const dest = copyTarget(role);

  // Replacing an existing copy: the old file goes first, or the move lands
  // beside it and the phone holds both.
  discardCopy(role);

  try {
    staged.move(dest);
  } catch {
    // Some devices put the cache and the document directory on different
    // volumes, where a rename is impossible and a real copy is the only way.
    staged.copy(dest);
    try {
      if (staged.exists) staged.delete();
    } catch {
      // As above.
    }
  }

  const record: InstalledModelFile = {
    path: toPlainPath(dest.uri),
    filename,
    sizeBytes: dest.size ?? sizeBytes,
    source: 'copied',
    importedAt: new Date().toISOString(),
  };

  await writeRecord(role, record);
  return { status: 'ready', file: record };
}

/**
 * Forgets a model file.
 *
 * A copy the app made is deleted with it. A linked file is only forgotten —
 * deleting someone's download because they unpicked it here would be a
 * genuinely destructive surprise, and it is not this app's file to remove.
 */
export async function removeModelFile(role: ModelRole): Promise<void> {
  const raw = await AsyncStorage.getItem(storageKey(role));

  let source: ModelSource = 'copied';
  try {
    const stored = raw ? (JSON.parse(raw) as InstalledModelFile | null) : null;
    if (stored?.source) source = stored.source;
  } catch {
    // An unreadable record still deserves clearing; assume the cautious case
    // and delete nothing but the app's own copy.
  }

  if (source === 'copied') discardCopy(role);

  await writeRecord(role, null);
}
