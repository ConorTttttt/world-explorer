import {
  CityMark, CountryData, EmergencyCard, PackingPreset, PackingSubList, Person,
  Trip, TripExpense, TripPackingList, UserSettings, VaultCategory, VaultDocument,
  VaultSettings,
} from '../types';

/**
 * Portable backup format. Every section is optional so a user can share just
 * their contacts or packing lists without exporting their entire travel history.
 * Media assets are addressed by backup-media: tokens, never device-local URIs.
 */
export const BACKUP_VERSION = 2;
export const BACKUP_CATEGORIES = [
  { key: 'countries', label: 'Countries', detail: 'Visited and wish-list countries' },
  { key: 'cities', label: 'Cities', detail: 'Marked and custom cities' },
  { key: 'contacts', label: 'Contacts', detail: 'People met, birthdays and notes' },
  { key: 'trips', label: 'Trips', detail: 'Itineraries, journals and trip covers' },
  { key: 'packing', label: 'Packing', detail: 'Sub-lists, presets and trip lists' },
  { key: 'expenses', label: 'Expenses', detail: 'Spending, currencies and splits' },
  { key: 'vault', label: 'Document vault', detail: 'Documents, emergency card and PDFs' },
  { key: 'preferences', label: 'Settings', detail: 'Home location, theme and quiz records' },
] as const;

export type BackupCategory = (typeof BACKUP_CATEGORIES)[number]['key'];
export type RestoreMode = 'merge' | 'replace';

export interface PackingBackup {
  sublists: PackingSubList[];
  presets: PackingPreset[];
  lists: TripPackingList[];
}
export interface VaultBackup {
  documents: VaultDocument[];
  categories: VaultCategory[];
  emergencyCard?: EmergencyCard;
  settings?: VaultSettings;
}
export interface PreferencesBackup {
  userSettings?: UserSettings;
  themeMode?: string;
  mapView?: string;
  contactsSort?: unknown;
  quizBest?: unknown;
}
export interface BackupSections {
  countries: CountryData;
  cities: CityMark[];
  contacts: Person[];
  trips: Trip[];
  packing: PackingBackup;
  expenses: Record<string, TripExpense[]>;
  vault: VaultBackup;
  preferences: PreferencesBackup;
}
export interface BackupMedia {
  mimeType: string;
  sizeBytes: number;
  data: string; // base64, not a file path from the exporting device
}
export interface PortableBackup {
  app: 'world-explorer';
  version: 2;
  exportedAt: string;
  sections: Partial<BackupSections>;
  media: Record<string, BackupMedia>;
  photosIncluded: boolean;
}
export interface SectionCounts {
  incoming: number;
  existing: number;
  added: number;
  updated: number;
  skipped: number;
  duplicates: number;
  replaced: number;
}
export interface RestorePlan {
  sections: Partial<BackupSections>;
  counts: Partial<Record<BackupCategory, SectionCounts>>;
  personIdMap: Record<string, string>;
  tripIdMap: Record<string, string>;
}

export const ALL_CATEGORIES: BackupCategory[] = BACKUP_CATEGORIES.map(x => x.key);

export function sectionCount(category: BackupCategory, value: BackupSections[BackupCategory]): number {
  switch (category) {
    case 'countries': return Object.keys(value as CountryData).length;
    case 'cities': return (value as CityMark[]).length;
    case 'contacts': return (value as Person[]).length;
    case 'trips': return (value as Trip[]).length;
    case 'packing': {
      const p = value as PackingBackup;
      return p.sublists.length + p.presets.length + p.lists.length;
    }
    case 'expenses': return Object.values(value as Record<string, TripExpense[]>)
      .reduce((n, expenses) => n + expenses.length, 0);
    case 'vault': return (value as VaultBackup).documents.length + (value as VaultBackup).categories.length
      + ((value as VaultBackup).emergencyCard ? 1 : 0);
    case 'preferences': return Object.keys(value as PreferencesBackup).length;
  }
}

function clean(s: string | undefined | null): string {
  return (s || '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

function contactIdentity(person: Person): string | null {
  const name = clean(person.name);
  if (!name) return null;
  // A name alone is not enough: two people can have the same name.
  if (person.birthday) return `birth:${name}|${person.birthday}`;
  if (person.city && person.countryName)
    return `met:${name}|${clean(person.city)}|${clean(person.countryName)}`;
  return null;
}

function tripIdentity(trip: Trip): string | null {
  return trip.name && trip.startDate
    ? `${clean(trip.name)}|${trip.startDate}|${trip.endDate || ''}`
    : null;
}

function cityIdentity(city: CityMark): string | null {
  return city.countryCode && city.name
    ? `${clean(city.countryCode)}|${clean(city.name)}`
    : null;
}

function expenseIdentity(expense: TripExpense): string | null {
  return expense.date && expense.notes && Number.isFinite(expense.amount)
    ? `${expense.tripId}|${expense.date}|${expense.amount}|${expense.currency}|${clean(expense.notes)}`
    : null;
}

function mergeContact(current: Person, incoming: Person): Person {
  // Missing/omitted photos must never erase a photo already on this device.
  const fields = Object.fromEntries(
    Object.entries(incoming).filter(([, v]) => v !== undefined && v !== null && v !== '')
  ) as Partial<Person>;
  return { ...current, ...fields, id: current.id, createdAt: current.createdAt };
}

function mergeTrip(current: Trip, incoming: Trip): Trip {
  // A metadata-only backup must not erase photos already on this device.
  // Match stops by place and arrival, not just array index (stops can move).
  const places = incoming.places.map((place, i) => {
    const previous = current.places.find(p =>
      p.type === place.type && p.countryCode === place.countryCode &&
      p.label === place.label && p.date === place.date
    ) ?? (current.places[i]?.label === place.label ? current.places[i] : undefined);
    return {
      ...previous, ...place,
      photos: place.photos?.length ? place.photos : (previous?.photos ?? []),
    };
  });
  return {
    ...current, ...incoming,
    id: current.id, createdAt: current.createdAt,
    coverPhotoUri: incoming.coverPhotoUri || current.coverPhotoUri,
    heroMode: incoming.coverPhotoUri
      ? incoming.heroMode
      : current.coverPhotoUri ? current.heroMode : incoming.heroMode,
    places,
  };
}

function mergeDocument(current: VaultDocument, incoming: VaultDocument): VaultDocument {
  // Keep existing attachments when the backup omitted photographs.
  const files = [...current.files];
  for (const file of incoming.files) {
    const i = files.findIndex(existing => existing.id === file.id);
    if (i === -1) files.push(file);
    else files[i] = file;
  }
  return { ...current, ...incoming, id: current.id, files };
}

interface MergeResult<T> {
  values: T[];
  counts: SectionCounts;
  ids: Record<string, string>;
}
function countBase(existing: number, incoming: number): SectionCounts {
  return { incoming, existing, added: 0, updated: 0, skipped: 0, duplicates: 0, replaced: 0 };
}
function joinRecords<T>(
  existing: T[], incoming: T[], mode: RestoreMode,
  id: (row: T) => string,
  identity: (row: T) => string | null = () => null,
  combine: (oldRow: T, newRow: T) => T = (oldRow, newRow) => ({ ...oldRow, ...newRow, id: id(oldRow) } as T)
): MergeResult<T> {
  const counts = countBase(existing.length, incoming.length);
  if (mode === 'replace') {
    counts.added = incoming.length;
    counts.replaced = existing.length;
    return { values: incoming, counts, ids: {} };
  }

  const values = existing.slice();
  const byId = new Map(existing.map((row, i) => [id(row), i]));
  const byIdentity = new Map<string, number>();
  existing.forEach((row, i) => {
    const key = identity(row);
    if (key && !byIdentity.has(key)) byIdentity.set(key, i);
  });
  const ids: Record<string, string> = Object.create(null);

  incoming.forEach(row => {
    const originalId = id(row);
    const natural = identity(row);
    const match = byId.get(originalId) ?? (natural ? byIdentity.get(natural) : undefined);
    if (match === undefined) {
      const i = values.push(row) - 1;
      byId.set(originalId, i);
      if (natural && !byIdentity.has(natural)) byIdentity.set(natural, i);
      counts.added++;
      return;
    }

    counts.duplicates++;
    const before = values[match];
    ids[originalId] = id(before);
    const after = combine(before, row);
    if (JSON.stringify(before) === JSON.stringify(after)) counts.skipped++;
    else {
      values[match] = after;
      counts.updated++;
    }
  });
  return { values, counts, ids };
}

function statusMerge(current: string | undefined, incoming: string): string {
  // Never demote a visited country to a wish-list country during a merge.
  if (current === 'visited' || incoming === 'visited') return 'visited';
  if (current === 'want' || incoming === 'want') return 'want';
  return incoming;
}

export function planRestore(
  backup: PortableBackup,
  current: Partial<BackupSections>,
  selected: BackupCategory[],
  mode: RestoreMode
): RestorePlan {
  const sections: Partial<BackupSections> = {};
  const counts: Partial<Record<BackupCategory, SectionCounts>> = {};
  const personIdMap: Record<string, string> = Object.create(null);
  const tripIdMap: Record<string, string> = Object.create(null);
  const allowed = (key: BackupCategory) => selected.includes(key) && backup.sections[key] !== undefined;

  if (allowed('countries')) {
    const incoming = backup.sections.countries!;
    const old: CountryData = current.countries ?? {};
    const c = countBase(Object.keys(old).length, Object.keys(incoming).length);
    const next: CountryData = mode === 'replace' ? { ...incoming } : { ...old };
    if (mode === 'replace') {
      c.added = Object.keys(incoming).length;
      c.replaced = Object.keys(old).length;
    } else {
      Object.entries(incoming).forEach(([code, value]) => {
        if (!(code in old)) c.added++;
        else {
          c.duplicates++;
          if (statusMerge(old[code], value) !== old[code]) c.updated++;
          else c.skipped++;
        }
        next[code] = statusMerge(old[code], value) as CountryData[string];
      });
    }
    sections.countries = next;
    counts.countries = c;
  }

  if (allowed('cities')) {
    const r = joinRecords(current.cities ?? [], backup.sections.cities!, mode, x => x.id, cityIdentity);
    sections.cities = r.values; counts.cities = r.counts;
  }

  if (allowed('contacts')) {
    const r = joinRecords(current.contacts ?? [], backup.sections.contacts!, mode, x => x.id, contactIdentity, mergeContact);
    sections.contacts = r.values; counts.contacts = r.counts;
    Object.assign(personIdMap, r.ids);
  }

  if (allowed('trips')) {
    const incoming = backup.sections.trips!.map(t => ({
      ...t,
      personIds: t.personIds.map(id => personIdMap[id] ?? id),
      places: t.places.map(p => ({
        ...p,
        personIds: p.personIds?.map(id => personIdMap[id] ?? id),
      })),
    }));
    const r = joinRecords(current.trips ?? [], incoming, mode, t => t.id, tripIdentity, mergeTrip);
    sections.trips = r.values; counts.trips = r.counts;
    Object.assign(tripIdMap, r.ids);
  }

  if (allowed('packing')) {
    const old: PackingBackup = current.packing ?? { sublists: [], presets: [], lists: [] };
    const input = backup.sections.packing!;
    const sub = joinRecords(old.sublists, input.sublists, mode, x => x.id, x => clean(x.name));
    const presets = joinRecords(old.presets, input.presets.map(p => ({
      ...p, subListIds: p.subListIds.map(id => sub.ids[id] ?? id),
    })), mode, x => x.id);
    const lists = joinRecords(old.lists, input.lists.map(p => ({
      ...p,
      tripId: tripIdMap[p.tripId] ?? p.tripId,
      items: p.items.map(item => ({
        ...item,
        sourceSubListId: item.sourceSubListId
          ? sub.ids[item.sourceSubListId] ?? item.sourceSubListId : null,
      })),
    })), mode, x => x.tripId);
    sections.packing = { sublists: sub.values, presets: presets.values, lists: lists.values };
    counts.packing = {
      incoming: sub.counts.incoming + presets.counts.incoming + lists.counts.incoming,
      existing: sub.counts.existing + presets.counts.existing + lists.counts.existing,
      added: sub.counts.added + presets.counts.added + lists.counts.added,
      updated: sub.counts.updated + presets.counts.updated + lists.counts.updated,
      skipped: sub.counts.skipped + presets.counts.skipped + lists.counts.skipped,
      duplicates: sub.counts.duplicates + presets.counts.duplicates + lists.counts.duplicates,
      replaced: sub.counts.replaced + presets.counts.replaced + lists.counts.replaced,
    };
  }

  if (allowed('expenses')) {
    const old = current.expenses ?? {};
    const next: Record<string, TripExpense[]> = Object.assign(Object.create(null), mode === 'merge' ? old : {});
    const c = countBase(sectionCount('expenses', old), sectionCount('expenses', backup.sections.expenses!));
    if (mode === 'replace') c.replaced = c.existing;
    for (const [originalTripId, expenses] of Object.entries(backup.sections.expenses!)) {
      const tripId = tripIdMap[originalTripId] ?? originalTripId;
      const mapped = expenses.map(e => ({
        ...e, tripId,
        personIds: e.personIds.map(id => personIdMap[id] ?? id),
        payerId: e.payerId ? personIdMap[e.payerId] ?? e.payerId : null,
      }));
      const r = joinRecords(mode === 'merge' ? (next[tripId] ?? []) : [], mapped, mode, e => e.id, expenseIdentity);
      next[tripId] = r.values;
      c.added += r.counts.added; c.updated += r.counts.updated;
      c.skipped += r.counts.skipped; c.duplicates += r.counts.duplicates;
    }
    sections.expenses = next;
    counts.expenses = c;
  }

  if (allowed('vault')) {
    const old: VaultBackup = current.vault ?? { documents: [], categories: [] };
    const incoming = backup.sections.vault!;
    const categories = joinRecords(old.categories, incoming.categories, mode, c => c.id, c => clean(c.label));
    const incomingDocs = incoming.documents.map(d => ({
      ...d,
      categoryId: categories.ids[d.categoryId] ?? d.categoryId,
      tripId: d.tripId ? tripIdMap[d.tripId] ?? d.tripId : d.tripId,
    }));
    const docs = joinRecords(old.documents, incomingDocs, mode, d => d.id, () => null, mergeDocument);
    const settings = incoming.settings
      ? { ...(mode === 'merge' ? old.settings : {}), ...incoming.settings,
          // A biometric unlock session must never be transferred between phones.
          biometricEnabled: mode === 'merge' ? (old.settings?.biometricEnabled ?? false) : false,
          lastAuthTime: null }
      : old.settings;
    sections.vault = {
      documents: docs.values, categories: categories.values,
      emergencyCard: incoming.emergencyCard
        ? { ...(mode === 'merge' ? old.emergencyCard : {}), ...incoming.emergencyCard } : old.emergencyCard,
      settings,
    };
    counts.vault = {
      incoming: sectionCount('vault', incoming),
      existing: sectionCount('vault', old),
      added: docs.counts.added + categories.counts.added,
      updated: docs.counts.updated + categories.counts.updated,
      skipped: docs.counts.skipped + categories.counts.skipped,
      duplicates: docs.counts.duplicates + categories.counts.duplicates,
      replaced: docs.counts.replaced + categories.counts.replaced,
    };
    if (incoming.emergencyCard) {
      if (!old.emergencyCard || mode === 'replace') counts.vault.added++;
      else if (JSON.stringify(old.emergencyCard) === JSON.stringify(incoming.emergencyCard))
        counts.vault.skipped++;
      else counts.vault.updated++;
    }
  }

  if (allowed('preferences')) {
    const old = current.preferences ?? {};
    const incoming = backup.sections.preferences!;
    const next: PreferencesBackup = mode === 'merge' ? { ...old, ...incoming } : incoming;
    const c = countBase(Object.keys(old).length, Object.keys(incoming).length);
    Object.entries(incoming).forEach(([key, value]) => {
      if (!(key in old)) c.added++;
      else if (JSON.stringify((old as Record<string, unknown>)[key]) === JSON.stringify(value)) c.skipped++;
      else c.updated++;
    });
    if (mode === 'replace') { c.replaced = c.existing; c.updated = 0; }
    sections.preferences = next;
    counts.preferences = c;
  }
  return { sections, counts, personIdMap, tripIdMap };
}
