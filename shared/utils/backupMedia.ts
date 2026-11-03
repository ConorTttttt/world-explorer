import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import {
  BackupMedia, BackupSections, PortableBackup,
} from './backupPlanning';

/**
 * A v2 backup never contains device-local media paths. The reference is an
 * opaque token whose payload is embedded in the JSON file, so it can be
 * restored on Android or iOS with new paths on the receiving device.
 *
 * A photo is optional; PDFs in the selected vault category are always
 * included because omitting an actual document would be data loss.
 */
const PREFIX = 'backup-media:';
const MAX_MEDIA_BYTES = 200 * 1024 * 1024;

function isPhoto(mime: string): boolean { return mime.startsWith('image/'); }

function mimeFor(uri: string, hinted?: string): string {
  if (hinted === 'application/pdf' || /\.pdf(?:\?|$)/i.test(uri)) return 'application/pdf';
  if (hinted?.startsWith('image/')) return hinted;
  const ext = uri.split('?')[0].split('.').pop()?.toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'heic') return 'image/heic';
  if (ext === 'heif') return 'image/heif';
  if (ext === 'gif') return 'image/gif';
  return 'image/jpeg';
}

function extension(mime: string): string {
  switch (mime) {
    case 'application/pdf': return '.pdf';
    case 'image/png': return '.png';
    case 'image/webp': return '.webp';
    case 'image/heic': return '.heic';
    case 'image/heif': return '.heif';
    case 'image/gif': return '.gif';
    default: return '.jpg';
  }
}

export function isBackupMediaReference(uri: string): boolean {
  return uri.startsWith(PREFIX);
}

/** Reads actual media data, not its original device path. */
export async function embedBackupMedia(
  input: Partial<BackupSections>,
  includePhotos: boolean
): Promise<{ sections: Partial<BackupSections>; media: Record<string, BackupMedia>; photoCount: number; pdfCount: number }> {
  const media: Record<string, BackupMedia> = {};
  const byUri = new Map<string, string>();
  let photoCount = 0;
  let pdfCount = 0;
  let bytes = 0;

  async function embed(uri: string, hinted?: string): Promise<string> {
    const existing = byUri.get(uri);
    if (existing) return existing;
    if (!uri.startsWith('file://') && !uri.startsWith('content://')) {
      throw new Error('A saved photo or document is not a local file. Remove the broken attachment and retry.');
    }

    const file = new File(uri);
    if (!file.exists) throw new Error('A photo or document could not be found. Please review your attachments before exporting.');
    if (file.size <= 0) throw new Error('An attached photo or document is empty.');
    bytes += file.size;
    if (bytes > MAX_MEDIA_BYTES) {
      throw new Error('The selected attachments exceed 200 MB. Export smaller categories or turn off photographs.');
    }

    const mimeType = mimeFor(uri, hinted || file.type);
    const token = PREFIX + randomUUID();
    media[token] = { mimeType, sizeBytes: file.size, data: await file.base64() };
    byUri.set(uri, token);
    if (isPhoto(mimeType)) photoCount++; else pdfCount++;
    return token;
  }

  const sections: Partial<BackupSections> = { ...input };
  if (input.contacts) {
    const contacts = [];
    for (const p of input.contacts) {
      const { photoUri, ...fields } = p;
      contacts.push({
        ...fields,
        ...(includePhotos && photoUri ? { photoUri: await embed(photoUri) } : {}),
      });
    }
    sections.contacts = contacts;
  }

  if (input.trips) {
    const trips = [];
    for (const trip of input.trips) {
      const { coverPhotoUri, ...fields } = trip;
      const places = [];
      for (const place of trip.places) {
        const { photos, ...placeFields } = place;
        const restoredPhotos: string[] = [];
        if (includePhotos) {
          for (const uri of photos ?? []) restoredPhotos.push(await embed(uri));
        }
        places.push({ ...placeFields, photos: restoredPhotos });
      }
      trips.push({
        ...fields, places,
        heroMode: includePhotos && coverPhotoUri ? trip.heroMode : (trip.heroMode === 'photo' ? 'map' : trip.heroMode),
        ...(includePhotos && coverPhotoUri ? { coverPhotoUri: await embed(coverPhotoUri) } : {}),
      });
    }
    sections.trips = trips;
  }

  if (input.vault) {
    const documents = [];
    for (const doc of input.vault.documents) {
      const files = [];
      for (const file of doc.files) {
        if (!includePhotos && file.mimeType.startsWith('image/')) continue;
        const uri = await embed(file.uri, file.mimeType);
        files.push({ ...file, uri });
      }
      documents.push({ ...doc, files });
    }
    sections.vault = { ...input.vault, documents };
  }

  return { sections, media, photoCount, pdfCount };
}

export interface MaterialisedMedia {
  sections: Partial<BackupSections>;
  createdFiles: string[];
}

function ensureDir(kind: 'photos' | 'trip-covers' | 'vault', documentId?: string): Directory {
  if (documentId && !/^[a-zA-Z0-9_-]{1,128}$/.test(documentId)) {
    throw new Error('The backup contains an invalid document ID.');
  }
  const directory = kind === 'vault'
    ? new Directory(Paths.document, 'vault', documentId!)
    : new Directory(Paths.document, kind);
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  return directory;
}

export async function materialiseBackupMedia(
  backup: PortableBackup, input: Partial<BackupSections>
): Promise<MaterialisedMedia> {
  const createdFiles: string[] = [];
  const restored = new Map<string, string>();
  const sections: Partial<BackupSections> = { ...input };

  async function resolve(uri: string, kind: 'photos' | 'trip-covers' | 'vault', documentId?: string): Promise<string> {
    if (!isBackupMediaReference(uri)) return uri; // unchanged, locally held merge record
    const cacheKey = `${kind}|${documentId ?? ''}|${uri}`;
    const previous = restored.get(cacheKey);
    if (previous) return previous;
    const payload = backup.media[uri];
    if (!payload) throw new Error('This backup is missing an embedded photo or document.');
    const dir = ensureDir(kind, documentId);
    const output = new File(dir, randomUUID() + extension(payload.mimeType));
    output.create();
    createdFiles.push(output.uri);
    // SDK 54 writes this directly as decoded bytes, avoiding a JS Uint8Array copy.
    await output.write(payload.data, { encoding: 'base64' });
    if (output.size !== payload.sizeBytes) throw new Error('A photo or document in the backup is damaged.');
    restored.set(cacheKey, output.uri);
    return output.uri;
  }

  try {
    if (sections.contacts) {
      const people = [];
      for (const p of sections.contacts) {
        people.push({
          ...p,
          ...(p.photoUri ? { photoUri: await resolve(p.photoUri, 'photos') } : {}),
        });
      }
      sections.contacts = people;
    }

    if (sections.trips) {
      const trips = [];
      for (const t of sections.trips) {
        const places = [];
        for (const p of t.places) {
          const photos: string[] = [];
          for (const uri of p.photos ?? []) photos.push(await resolve(uri, 'photos'));
          places.push({ ...p, photos });
        }
        trips.push({
          ...t, places,
          ...(t.coverPhotoUri ? { coverPhotoUri: await resolve(t.coverPhotoUri, 'trip-covers') } : {}),
        });
      }
      sections.trips = trips;
    }

    if (sections.vault) {
      const docs = [];
      for (const d of sections.vault.documents) {
        const files = [];
        for (const f of d.files) {
          const uri = await resolve(f.uri, 'vault', d.id);
          files.push({
            ...f, uri,
            ...(isBackupMediaReference(f.uri) ? { filename: uri.split('/').pop()!, sizeBytes: new File(uri).size } : {}),
          });
        }
        docs.push({ ...d, files });
      }
      sections.vault = { ...sections.vault, documents: docs };
    }
    return { sections, createdFiles };
  } catch (error) {
    cleanupBackupFiles(createdFiles);
    throw error;
  }
}

export function cleanupBackupFiles(uris: string[]): void {
  uris.forEach(uri => {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch { /* Best effort; never mask the restore error. */ }
  });
}
