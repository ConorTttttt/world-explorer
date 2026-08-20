import { useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import {
  EmergencyCard,
  VaultCategory,
  VaultDocument,
  VaultFile,
  VaultSettings,
} from '../shared/types';
import { defaultThresholds } from '../shared/utils/vault';
import { refreshStorage, useStorage } from './useStorage';

/**
 * Storage keys for the vault. Exported so backup/export and any future
 * migration can name them rather than repeating the strings.
 */
export const VAULT_DOCUMENTS_KEY = 'we_vault_documents';
export const VAULT_CATEGORIES_KEY = 'we_vault_categories';
export const EMERGENCY_CARD_KEY = 'we_emergency_card';
export const VAULT_SETTINGS_KEY = 'we_vault_settings';

/** Subdirectory of the document directory holding every vault attachment. */
const VAULT_DIR = 'vault';

/**
 * Seeded the first time the vault is opened. Ids are stable strings rather
 * than generated uuids: documents reference a category by id, so the defaults
 * have to survive a reinstall and mean the same thing afterwards.
 */
export const DEFAULT_VAULT_CATEGORIES: VaultCategory[] = [
  { id: 'identity', label: 'Identity', emoji: '🛂', isDefault: true, isHidden: false, sortOrder: 0 },
  { id: 'insurance', label: 'Insurance', emoji: '🏥', isDefault: true, isHidden: false, sortOrder: 1 },
  { id: 'financial', label: 'Financial', emoji: '💳', isDefault: true, isHidden: false, sortOrder: 2 },
  { id: 'current_trip', label: 'Current Trip', emoji: '✈️', isDefault: true, isHidden: false, sortOrder: 3 },
  { id: 'other', label: 'Other', emoji: '📄', isDefault: true, isHidden: false, sortOrder: 4 },
];

export const EMPTY_EMERGENCY_CARD: EmergencyCard = {
  bloodType: '',
  allergies: '',
  medications: '',
  emergencyContactName: '',
  emergencyContactRelation: '',
  emergencyContactPhone: '',
  secondaryContactName: '',
  secondaryContactRelation: '',
  secondaryContactPhone: '',
  medicalNotes: '',
};

export const DEFAULT_VAULT_SETTINGS: VaultSettings = {
  biometricEnabled: false,
  lastAuthTime: null,
  authSessionDurationMinutes: 30,
  expiryThresholds: defaultThresholds(),
};

/* -------------------------------------------------------------------------- */
/* Hooks                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Every stored document, archived ones included — filter on `isArchived` at
 * the call site.
 *
 * Deliberately read-only: documents own files on disk, so writes have to go
 * through saveDocument/deleteDocument, which keep the two in step. Handing out
 * a raw setter would let a screen drop a document and leak its scans.
 */
export function useVaultDocuments() {
  const [documents, , isLoaded] = useStorage<VaultDocument[]>(VAULT_DOCUMENTS_KEY, []);
  return [documents, isLoaded] as const;
}

/**
 * Guards the one-time seed below. Module-level rather than per-hook because
 * several screens can mount this hook at once and each would otherwise write
 * the defaults; and per-session rather than persisted so that a user who hides
 * every category doesn't get them re-created under them mid-session.
 */
let categoriesSeeded = false;

export function useVaultCategories() {
  const [categories, setCategories, isLoaded] = useStorage<VaultCategory[]>(
    VAULT_CATEGORIES_KEY,
    []
  );

  useEffect(() => {
    // Waiting for isLoaded matters: before the read lands `categories` is just
    // the empty seed, and writing the defaults then would overwrite whatever
    // is actually stored.
    if (!isLoaded || categoriesSeeded || categories.length > 0) return;
    categoriesSeeded = true;
    setCategories(DEFAULT_VAULT_CATEGORIES.map(category => ({ ...category })));
  }, [isLoaded, categories.length, setCategories]);

  return [categories, setCategories, isLoaded] as const;
}

export function useEmergencyCard() {
  return useStorage<EmergencyCard>(EMERGENCY_CARD_KEY, EMPTY_EMERGENCY_CARD);
}

export function useVaultSettings() {
  return useStorage<VaultSettings>(VAULT_SETTINGS_KEY, DEFAULT_VAULT_SETTINGS);
}

/* -------------------------------------------------------------------------- */
/* Document writes                                                             */
/* -------------------------------------------------------------------------- */

let writes: Promise<unknown> = Promise.resolve();

/**
 * Serialises document writes. Both writers below are read-modify-write against
 * a single AsyncStorage key, so two overlapping calls — saving a document
 * while another finishes attaching a scan — would read the same array and the
 * later write would silently drop the earlier one's change.
 */
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writes.then(task, task);
  // Keep the chain alive past a rejection; the caller still sees its own error.
  writes = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function readDocuments(): Promise<VaultDocument[]> {
  const raw = await AsyncStorage.getItem(VAULT_DOCUMENTS_KEY);
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VaultDocument[]) : [];
  } catch (err) {
    console.error(err);
    return [];
  }
}

async function writeDocuments(documents: VaultDocument[]): Promise<void> {
  await AsyncStorage.setItem(VAULT_DOCUMENTS_KEY, JSON.stringify(documents));
  // useStorage caches per key, so a direct write has to be pushed back into
  // that cache or mounted screens keep rendering the pre-write list.
  await refreshStorage([VAULT_DOCUMENTS_KEY]);
}

/**
 * Inserts the document, or replaces the one with the same id. `updatedAt` is
 * stamped here so no caller has to remember to, and `createdAt` is taken from
 * the stored copy on an update so an edit can't rewrite when it was first
 * added. Resolves with the saved list.
 */
export function saveDocument(doc: VaultDocument): Promise<VaultDocument[]> {
  return enqueue(async () => {
    const documents = await readDocuments();
    const existing = documents.find(d => d.id === doc.id);
    const saved: VaultDocument = {
      ...doc,
      createdAt: existing?.createdAt ?? doc.createdAt,
      updatedAt: new Date().toISOString(),
    };

    const next = existing
      ? documents.map(d => (d.id === doc.id ? saved : d))
      : [...documents, saved];

    await writeDocuments(next);
    return next;
  });
}

/**
 * Removes the document and the scans attached to it. Resolves with the
 * remaining list; a missing id is a no-op rather than an error.
 */
export function deleteDocument(id: string): Promise<VaultDocument[]> {
  return enqueue(async () => {
    const documents = await readDocuments();
    const target = documents.find(d => d.id === id);
    if (!target) return documents;

    const next = documents.filter(d => d.id !== id);

    // Metadata first, files second. If this order fails halfway the worst case
    // is an orphaned file sitting in the app's own storage; the other order
    // would leave a live document pointing at images that no longer exist.
    await writeDocuments(next);
    deleteDocumentFiles(target);

    return next;
  });
}

/**
 * Repoints every document on one category at another, in a single write.
 * Deleting a custom category needs this: a document whose categoryId no longer
 * resolves would vanish from every list while still taking up storage.
 * Resolves with the saved list.
 */
export function moveDocumentsToCategory(
  fromCategoryId: string,
  toCategoryId: string
): Promise<VaultDocument[]> {
  return enqueue(async () => {
    const documents = await readDocuments();
    if (!documents.some(d => d.categoryId === fromCategoryId)) return documents;

    const now = new Date().toISOString();
    const next = documents.map(d =>
      d.categoryId === fromCategoryId ? { ...d, categoryId: toCategoryId, updatedAt: now } : d
    );

    await writeDocuments(next);
    return next;
  });
}

/**
 * Rewrites sortOrder to match the given id order, in a single write. Ids not
 * in the list — documents on other categories — keep the sortOrder they had,
 * since a category list only ever reorders its own rows.
 * Resolves with the saved list.
 */
export function reorderDocuments(orderedIds: string[]): Promise<VaultDocument[]> {
  return enqueue(async () => {
    const documents = await readDocuments();
    const order = new Map(orderedIds.map((id, index) => [id, index]));

    const next = documents.map(d => {
      const sortOrder = order.get(d.id);
      return sortOrder === undefined || sortOrder === d.sortOrder ? d : { ...d, sortOrder };
    });

    // A drag that ended where it started shouldn't cost a write or bump any
    // document's place in the list.
    if (next.every((d, i) => d === documents[i])) return documents;

    await writeDocuments(next);
    return next;
  });
}

/* -------------------------------------------------------------------------- */
/* Files                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Each document gets its own folder, which is what makes deleting a document's
 * attachments a single directory delete — including any file that was copied
 * in but never made it into the saved record.
 */
function ensureDocumentDir(documentId: string): Directory {
  const dir = new Directory(Paths.document, VAULT_DIR, documentId);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** The extension each stored attachment type is written with. */
const EXTENSIONS: Record<VaultFile['mimeType'], string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'application/pdf': '.pdf',
};

function mimeTypeOf(sourceUri: string): VaultFile['mimeType'] {
  if (/\.png$/i.test(sourceUri)) return 'image/png';
  if (/\.jpe?g$/i.test(sourceUri)) return 'image/jpeg';
  if (/\.pdf$/i.test(sourceUri)) return 'application/pdf';

  // Android's picker can hand back a content:// URI with no extension at all,
  // so fall back to what the file itself reports.
  try {
    const reported = new File(sourceUri).type;
    if (reported === 'image/png') return 'image/png';
    if (reported === 'application/pdf') return 'application/pdf';
  } catch {
    // Unreadable source — the copy in saveVaultFile reports the real error.
  }
  return 'image/jpeg';
}

/**
 * Copies a picked image or PDF into the document's permanent folder and
 * describes the copy. Picked files live in a cache location the system is free
 * to clear, so only the returned VaultFile's `uri` is safe to store.
 *
 * Async even though the copy underneath is synchronous: callers await it
 * alongside saveDocument anyway, and this leaves room for the copy to move off
 * the main thread without every call site changing.
 */
export async function saveVaultFile(uri: string, documentId: string): Promise<VaultFile> {
  const dir = ensureDocumentDir(documentId);
  const id = randomUUID();
  const mimeType = mimeTypeOf(uri);
  const filename = `${id}${EXTENSIONS[mimeType]}`;

  const dest = new File(dir, filename);
  new File(uri).copy(dest);

  return {
    id,
    filename,
    mimeType,
    uri: dest.uri,
    sizeBytes: dest.size,
    createdAt: new Date().toISOString(),
  };
}

/** Best-effort removal of a single attachment the user detached from a document. */
export function deleteVaultFile(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Not fatal — an orphaned file just sits unused in the app's own storage.
  }
}

function deleteDocumentFiles(doc: VaultDocument): void {
  doc.files.forEach(file => deleteVaultFile(file.uri));

  try {
    const dir = new Directory(Paths.document, VAULT_DIR, doc.id);
    if (dir.exists) dir.delete();
  } catch {
    // Same as above: losing the folder is a cleanup nicety, not a failure.
  }
}
