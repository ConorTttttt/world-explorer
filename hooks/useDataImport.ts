import AsyncStorage from '@react-native-async-storage/async-storage';
import { refreshStorage } from './useStorage';
import {
  ALL_CATEGORIES, BACKUP_VERSION, BackupCategory, BackupSections, PortableBackup,
  RestoreMode, RestorePlan, planRestore, sectionCount,
} from '../shared/utils/backupPlanning';
import { cleanupBackupFiles, embedBackupMedia, materialiseBackupMedia } from '../shared/utils/backupMedia';
import { CityMark, CountryData, Person, Trip } from '../shared/types';

/** Only permanent user data. Ephemeral caches and GB-sized model weights are excluded. */
const KEY = {
  countries: 'we_countries', cities: 'we_cities', contacts: 'we_people',
  trips: 'we_trips', sublists: 'we_packing_sublists', presets: 'we_packing_presets',
  lists: 'we_packing_lists', documents: 'we_vault_documents',
  categories: 'we_vault_categories', emergency: 'we_emergency_card',
  vaultSettings: 'we_vault_settings', userSettings: 'we_user_settings',
  themeMode: 'we_theme_mode', mapView: 'we_map_view',
  contactsSort: 'we_contacts_sort', quizBest: 'we_quiz_best',
} as const;
const EXPENSE_PREFIX = 'we_expenses_';

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function withId(v: unknown): v is Record<string, unknown> {
  return isRecord(v) && typeof v.id === 'string' && v.id.length > 0 &&
    v.id.length <= 256 && !['__proto__', 'prototype', 'constructor'].includes(v.id) &&
    !v.id.includes('/') && !v.id.includes('\\') && !/[\x00-\x1f]/.test(v.id);
}
function typedList(v: unknown, required: string[]): boolean {
  return Array.isArray(v) && v.every(row =>
    withId(row) && required.every(field => typeof row[field] === 'string')
  );
}
function validCategories(sections: Partial<BackupSections>): boolean {
  if (sections.countries !== undefined && (
    !isRecord(sections.countries) ||
    !Object.entries(sections.countries).every(([code, status]) =>
      /^[A-Z]{3}$/.test(code) && ['visited', 'want', 'none'].includes(status as string))
  )) return false;
  if (sections.cities !== undefined && !typedList(sections.cities, ['name', 'countryCode'])) return false;
  if (sections.contacts !== undefined && !typedList(sections.contacts, ['name'])) return false;
  if (sections.trips !== undefined && (
    !typedList(sections.trips, ['name']) ||
    !sections.trips.every(t => /^[a-zA-Z0-9_-]{1,128}$/.test(t.id) &&
      Array.isArray(t.places) && Array.isArray(t.personIds) &&
      t.places.every(p => isRecord(p) && typeof p.label === 'string' &&
        (!p.photos || Array.isArray(p.photos))))
  )) return false;
  if (sections.packing !== undefined && (
    !isRecord(sections.packing) || !typedList(sections.packing.sublists, ['name']) ||
    !typedList(sections.packing.presets, ['name']) ||
    !Array.isArray(sections.packing.lists) ||
    !sections.packing.lists.every(l => isRecord(l) && typeof l.tripId === 'string' &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(l.tripId) && Array.isArray(l.items))
  )) return false;
  if (sections.expenses !== undefined && (
    !isRecord(sections.expenses) || !Object.entries(sections.expenses).every(([id, rows]) =>
      /^[a-zA-Z0-9_-]{1,128}$/.test(id) && Array.isArray(rows) && rows.every(e => withId(e) &&
        e.tripId === id &&
        typeof e.tripId === 'string' && typeof e.amount === 'number' &&
        typeof e.currency === 'string' && Array.isArray(e.personIds)))
  )) return false;
  if (sections.vault !== undefined && (
    !isRecord(sections.vault) ||
    !typedList(sections.vault.documents, ['title', 'categoryId']) ||
    !sections.vault.documents.every(d => /^[a-zA-Z0-9_-]{1,128}$/.test(d.id) &&
      Array.isArray(d.files) && d.files.every(f => withId(f) && typeof f.uri === 'string')) ||
    !typedList(sections.vault.categories, ['label']) ||
    (sections.vault.emergencyCard !== undefined && !isRecord(sections.vault.emergencyCard)) ||
    (sections.vault.settings !== undefined && !isRecord(sections.vault.settings))
  )) return false;
  if (sections.preferences !== undefined && !isRecord(sections.preferences)) return false;
  return true;
}

/** Remove original-device URIs from legacy backups. V2 requires embedded media. */
function normaliseMediaReferences(backup: PortableBackup, legacy: boolean): PortableBackup | null {
  const sections: Partial<BackupSections> = { ...backup.sections };
  function mediaRef(uri: unknown): string | undefined {
    if (typeof uri !== 'string') return undefined;
    if (uri.startsWith('backup-media:') && backup.media[uri]) return uri;
    if (legacy) return undefined;
    throw new Error('A media reference has no matching asset in the backup.');
  }
  try {
    if (sections.contacts) {
      sections.contacts = sections.contacts.map(p => {
        const photoUri = mediaRef(p.photoUri);
        return { ...p, photoUri };
      });
    }
    if (sections.trips) {
      sections.trips = sections.trips.map(t => ({
        ...t,
        coverPhotoUri: mediaRef(t.coverPhotoUri),
        heroMode: mediaRef(t.coverPhotoUri) ? t.heroMode : (t.heroMode === 'photo' ? 'map' : t.heroMode),
        places: t.places.map(p => ({
          ...p, photos: (p.photos ?? []).map(mediaRef).filter((x): x is string => !!x),
        })),
      }));
    }
    if (sections.vault) {
      sections.vault = {
        ...sections.vault,
        documents: sections.vault.documents.map(d => ({
          ...d,
          files: d.files.map(f => {
            const uri = mediaRef(f.uri);
            return uri ? { ...f, uri } : null;
          }).filter((f): f is NonNullable<typeof f> => f !== null),
        })),
      };
    }
    return { ...backup, sections };
  } catch { return null; }
}

/** V2 format and previous seven-key backups are both accepted. */
export function parseBackup(raw: unknown): PortableBackup | null {
  if (!isRecord(raw)) return null;
  if (raw.app === 'world-explorer' && raw.version === BACKUP_VERSION) {
    if (!isRecord(raw.sections) || !isRecord(raw.media)) return null;
    const sections = raw.sections as Partial<BackupSections>;
    if (!ALL_CATEGORIES.some(key => sections[key] !== undefined)) return null;
    if (!validCategories(sections)) return null;

    const media = raw.media as PortableBackup['media'];
    for (const [token, asset] of Object.entries(media)) {
      if (!token.startsWith('backup-media:') || !isRecord(asset) ||
          typeof asset.mimeType !== 'string' || !/^(image\/[a-z0-9.+-]+|application\/pdf)$/.test(asset.mimeType) ||
          !Number.isSafeInteger(asset.sizeBytes) || asset.sizeBytes <= 0 ||
          typeof asset.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(asset.data) ||
          asset.data.length % 4 !== 0 ||
          Math.floor(asset.data.length * 3 / 4) - (asset.data.endsWith('==') ? 2 : asset.data.endsWith('=') ? 1 : 0) !== asset.sizeBytes
      ) return null;
    }
    return normaliseMediaReferences({
      app: 'world-explorer', version: 2,
      exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '',
      sections, media,
      photosIncluded: raw.photosIncluded === true,
    }, false);
  }

  // Previous backups stored these seven keys at the top level and did not
  // bundle photographs. Keep backwards compatibility without importing broken
  // file:/// URIs from another device.
  const sections: Partial<BackupSections> = {};
  if (raw.we_countries !== undefined) sections.countries = raw.we_countries as CountryData;
  if (raw.we_cities !== undefined) sections.cities = raw.we_cities as CityMark[];
  if (raw.we_people !== undefined) sections.contacts = raw.we_people as Person[];
  if (raw.we_trips !== undefined) sections.trips = raw.we_trips as Trip[];
  if (raw.we_packing_sublists !== undefined || raw.we_packing_presets !== undefined ||
      raw.we_packing_lists !== undefined) {
    sections.packing = {
      sublists: (raw.we_packing_sublists ?? []) as BackupSections['packing']['sublists'],
      presets: (raw.we_packing_presets ?? []) as BackupSections['packing']['presets'],
      lists: (raw.we_packing_lists ?? []) as BackupSections['packing']['lists'],
    };
  }
  if (!ALL_CATEGORIES.some(key => sections[key] !== undefined) || !validCategories(sections)) return null;
  return normaliseMediaReferences({
    app: 'world-explorer', version: 2,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '',
    sections, media: {}, photosIncluded: false,
  }, true);
}

/** Snapshot used by preview and restore; unrelated categories need not load. */
export async function readBackupState(categories: BackupCategory[] = ALL_CATEGORIES): Promise<Partial<BackupSections>> {
  const selected = new Set(categories);
  const keys: string[] = [];
  const add = (...k: string[]) => keys.push(...k);
  if (selected.has('countries')) add(KEY.countries);
  if (selected.has('cities')) add(KEY.cities);
  if (selected.has('contacts')) add(KEY.contacts);
  if (selected.has('trips')) add(KEY.trips);
  if (selected.has('packing')) add(KEY.sublists, KEY.presets, KEY.lists);
  if (selected.has('vault')) add(KEY.documents, KEY.categories, KEY.emergency, KEY.vaultSettings);
  if (selected.has('preferences')) add(
    KEY.userSettings, KEY.themeMode, KEY.mapView, KEY.contactsSort, KEY.quizBest
  );

  const expenseKeys = selected.has('expenses')
    ? (await AsyncStorage.getAllKeys()).filter(k => k.startsWith(EXPENSE_PREFIX))
    : [];
  const pairs = await AsyncStorage.multiGet([...keys, ...expenseKeys]);
  const stored = new Map<string, unknown>();
  for (const [key, raw] of pairs) {
    if (raw === null) continue;
    try { stored.set(key, JSON.parse(raw)); }
    catch { throw new Error(`Stored data in ${key} is damaged. Back up or repair it before continuing.`); }
  }
  const read = (key: string) => stored.get(key);
  const result: Partial<BackupSections> = {};
  if (selected.has('countries')) result.countries = (read(KEY.countries) ?? {}) as BackupSections['countries'];
  if (selected.has('cities')) result.cities = (read(KEY.cities) ?? []) as BackupSections['cities'];
  if (selected.has('contacts')) result.contacts = (read(KEY.contacts) ?? []) as BackupSections['contacts'];
  if (selected.has('trips')) result.trips = (read(KEY.trips) ?? []) as BackupSections['trips'];
  if (selected.has('packing')) {
    result.packing = {
      sublists: (read(KEY.sublists) ?? []) as BackupSections['packing']['sublists'],
      presets: (read(KEY.presets) ?? []) as BackupSections['packing']['presets'],
      lists: (read(KEY.lists) ?? []) as BackupSections['packing']['lists'],
    };
  }
  if (selected.has('expenses')) {
    const expenses: BackupSections['expenses'] = {};
    for (const key of expenseKeys) {
      const value = read(key);
      if (!Array.isArray(value)) throw new Error(`Expense data in ${key} is damaged.`);
      expenses[key.slice(EXPENSE_PREFIX.length)] = value;
    }
    result.expenses = expenses;
  }
  if (selected.has('vault')) {
    const vaultSettings = read(KEY.vaultSettings) as BackupSections['vault']['settings'];
    result.vault = {
      documents: (read(KEY.documents) ?? []) as BackupSections['vault']['documents'],
      categories: (read(KEY.categories) ?? []) as BackupSections['vault']['categories'],
      emergencyCard: read(KEY.emergency) as BackupSections['vault']['emergencyCard'],
      // Never carry a successful biometric unlock or its timestamp in a backup.
      settings: vaultSettings
        ? { ...vaultSettings, biometricEnabled: false, lastAuthTime: null }
        : undefined,
    };
  }
  if (selected.has('preferences')) {
    const preferences: BackupSections['preferences'] = {};
    if (read(KEY.userSettings) !== undefined) preferences.userSettings = read(KEY.userSettings) as BackupSections['preferences']['userSettings'];
    if (read(KEY.themeMode) !== undefined) preferences.themeMode = read(KEY.themeMode) as string;
    if (read(KEY.mapView) !== undefined) preferences.mapView = read(KEY.mapView) as string;
    if (read(KEY.contactsSort) !== undefined) preferences.contactsSort = read(KEY.contactsSort);
    if (read(KEY.quizBest) !== undefined) preferences.quizBest = read(KEY.quizBest);
    result.preferences = preferences;
  }
  return result;
}

export function availableCategories(backup: PortableBackup): BackupCategory[] {
  return ALL_CATEGORIES.filter(key => backup.sections[key] !== undefined);
}

export function backupRecordSummary(backup: PortableBackup): string {
  return availableCategories(backup).map(key => {
    const count = sectionCount(key, backup.sections[key]!);
    return `${count} ${key}`;
  }).join(' · ');
}

export async function exportAppData(
  categories: BackupCategory[] = ALL_CATEGORIES,
  includePhotos = false
): Promise<PortableBackup> {
  if (categories.length === 0) throw new Error('Select at least one category to export.');
  const stored = await readBackupState(categories);
  const sections: Partial<BackupSections> = {};
  categories.forEach(key => {
    (sections as Record<string, unknown>)[key] = stored[key];
  });
  if (!validCategories(sections)) throw new Error('Saved data failed validation. Export cancelled.');
  const packed = await embedBackupMedia(sections, includePhotos);
  return {
    app: 'world-explorer',
    version: 2,
    exportedAt: new Date().toISOString(),
    photosIncluded: includePhotos,
    sections: packed.sections, media: packed.media,
  };
}

export function previewRestore(
  backup: PortableBackup,
  current: Partial<BackupSections>,
  categories: BackupCategory[],
  mode: RestoreMode
): RestorePlan {
  return planRestore(backup, current, categories, mode);
}

/** Maps the section-based payload back to the app's existing storage keys. */
function serializeSections(sections: Partial<BackupSections>): Map<string, string> {
  const entries = new Map<string, string>();
  const write = (key: string, value: unknown) => {
    if (value !== undefined) entries.set(key, JSON.stringify(value));
  };
  write(KEY.countries, sections.countries);
  write(KEY.cities, sections.cities);
  write(KEY.contacts, sections.contacts);
  write(KEY.trips, sections.trips);
  if (sections.packing) {
    write(KEY.sublists, sections.packing.sublists);
    write(KEY.presets, sections.packing.presets);
    write(KEY.lists, sections.packing.lists);
  }
  if (sections.expenses) {
    for (const [tripId, rows] of Object.entries(sections.expenses))
      write(EXPENSE_PREFIX + tripId, rows);
  }
  if (sections.vault) {
    write(KEY.documents, sections.vault.documents);
    write(KEY.categories, sections.vault.categories);
    write(KEY.emergency, sections.vault.emergencyCard);
    write(KEY.vaultSettings, sections.vault.settings);
  }
  if (sections.preferences) {
    write(KEY.userSettings, sections.preferences.userSettings);
    write(KEY.themeMode, sections.preferences.themeMode);
    write(KEY.mapView, sections.preferences.mapView);
    write(KEY.contactsSort, sections.preferences.contactsSort);
    write(KEY.quizBest, sections.preferences.quizBest);
  }
  return entries;
}

/**
 * Apply a previewed restore. It re-reads current data first so a delayed user
 * confirmation doesn't overwrite changes made while the sheet was open.
 * Media is staged before any storage writes; failures roll back both.
 */
export async function restoreBackup(
  backup: PortableBackup,
  categories: BackupCategory[],
  mode: RestoreMode
): Promise<RestorePlan> {
  const selected = categories.filter(key => backup.sections[key] !== undefined);
  if (!selected.length) throw new Error('Select at least one included category.');
  const current = await readBackupState(selected);
  const plan = planRestore(backup, current, selected, mode);
  const materialized = await materialiseBackupMedia(backup, plan.sections);
  const writes = serializeSections(materialized.sections);
  const toRemove: string[] = [];
  let rollbackFailed = false;

  try {
    if (mode === 'replace' && selected.includes('expenses')) {
      const currentKeys = (await AsyncStorage.getAllKeys()).filter(k => k.startsWith(EXPENSE_PREFIX));
      currentKeys.forEach(key => { if (!writes.has(key)) toRemove.push(key); });
    }
    if (mode === 'replace' && selected.includes('preferences')) {
      [KEY.userSettings, KEY.themeMode, KEY.mapView, KEY.contactsSort, KEY.quizBest]
        .forEach(key => { if (!writes.has(key)) toRemove.push(key); });
    }
    if (mode === 'replace' && selected.includes('vault')) {
      [KEY.emergency, KEY.vaultSettings].forEach(key => {
        if (!writes.has(key)) toRemove.push(key);
      });
    }
    const affected = Array.from(new Set([...writes.keys(), ...toRemove]));
    const before = await AsyncStorage.multiGet(affected);
    try {
      if (toRemove.length) await AsyncStorage.multiRemove(toRemove);
      if (writes.size) await AsyncStorage.multiSet(Array.from(writes));
      await refreshStorage(affected);
    } catch (err) {
      try {
        await AsyncStorage.multiRemove(before.filter(([, value]) => value === null).map(([key]) => key));
        await AsyncStorage.multiSet(before.filter((pair): pair is [string, string] => pair[1] !== null));
        await refreshStorage(affected);
      } catch (rollbackError) {
        rollbackFailed = true;
        console.error('Backup restore rollback failed', rollbackError);
      }
      throw err;
    }
    return plan;
  } catch (error) {
    // If rollback itself failed, the restored records may still refer to these
    // files. Leave the attachments in place instead of breaking those records.
    if (!rollbackFailed) cleanupBackupFiles(materialized.createdFiles);
    if (rollbackFailed) {
      throw new Error('Restore and rollback both failed. Some changes may have been saved. ' +
        'Do not retry until you check your existing data and make a fresh backup.');
    }
    throw error;
  }
}

export function exportFilename(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `world-explorer-${year}-${month}-${day}.json`;
}
