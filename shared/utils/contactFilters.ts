import { Person } from '../types';
import { getCountryCodeForName } from './countries';

/**
 * The four ways a contact list can be narrowed: where you met them (country /
 * city) and where they live now (country / city). Each dimension holds at most
 * one value — null means "any".
 */
export type ContactFilterKey = 'metCountry' | 'metCity' | 'livesInCountry' | 'livesInCity';

export type ContactFilters = Record<ContactFilterKey, string | null>;

export const EMPTY_CONTACT_FILTERS: ContactFilters = {
  metCountry: null,
  metCity: null,
  livesInCountry: null,
  livesInCity: null,
};

export interface ContactFilterDimension {
  key: ContactFilterKey;
  /** Used as the picker title and the inactive pill label. */
  label: string;
  /** Prefix on the pill once a value is chosen ("Met in: Portugal"). */
  shortLabel: string;
  valueOf: (person: Person) => string;
  /** Only set for country dimensions, so options can show a flag. */
  countryCodeOf?: (person: Person) => string;
}

export const CONTACT_FILTER_DIMENSIONS: ContactFilterDimension[] = [
  {
    key: 'metCountry',
    label: 'Met in country',
    shortLabel: 'Met in',
    valueOf: p => p.countryName,
    countryCodeOf: p => p.countryCode,
  },
  {
    key: 'metCity',
    label: 'Met in city',
    shortLabel: 'Met in',
    valueOf: p => p.city,
  },
  {
    key: 'livesInCountry',
    label: 'Lives in country',
    shortLabel: 'Lives in',
    valueOf: p => p.livesInCountry,
    countryCodeOf: p => getCountryCodeForName(p.livesInCountry),
  },
  {
    key: 'livesInCity',
    label: 'Lives in city',
    shortLabel: 'Lives in',
    valueOf: p => p.livesInCity,
  },
];

export function getContactFilterDimension(key: ContactFilterKey): ContactFilterDimension {
  // Non-null: every key in the union has an entry above.
  return CONTACT_FILTER_DIMENSIONS.find(d => d.key === key)!;
}

/** Values are compared loosely so "lisbon " and "Lisbon" count as one place. */
function norm(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/**
 * True when the person satisfies every active filter. `exceptKey` skips one
 * dimension, which is what lets a picker list the values still reachable given
 * the *other* filters without narrowing away the list you're looking at.
 */
export function matchesContactFilters(
  person: Person,
  filters: ContactFilters,
  exceptKey?: ContactFilterKey
): boolean {
  return CONTACT_FILTER_DIMENSIONS.every(d => {
    if (d.key === exceptKey) return true;
    const selected = filters[d.key];
    if (!selected) return true;
    return norm(d.valueOf(person)) === norm(selected);
  });
}

const SEARCH_FIELDS: ((p: Person) => string)[] = [
  p => p.name,
  p => p.countryName,
  p => p.city,
  p => p.nationality,
  p => p.livesInCity,
  p => p.livesInCountry,
];

function matchesSearch(person: Person, search: string): boolean {
  const q = norm(search);
  if (!q) return true;
  return SEARCH_FIELDS.some(get => norm(get(person)).includes(q));
}

export function filterPeople(
  people: Person[],
  filters: ContactFilters,
  search: string
): Person[] {
  return people.filter(p => matchesSearch(p, search) && matchesContactFilters(p, filters));
}

export interface ContactFilterOption {
  /** Display form — the first spelling seen for this value. */
  value: string;
  count: number;
  /** '' when the dimension isn't a country or the name didn't resolve. */
  countryCode: string;
}

/**
 * The selectable values for one dimension, drawn from the contacts themselves
 * so the list can only ever offer places you've actually recorded. Counts
 * respect the other active filters, so a combination that would come back empty
 * is never offered.
 */
export function buildContactFilterOptions(
  people: Person[],
  filters: ContactFilters,
  key: ContactFilterKey
): ContactFilterOption[] {
  const dimension = getContactFilterDimension(key);
  const byValue = new Map<string, ContactFilterOption>();

  people.forEach(person => {
    const raw = dimension.valueOf(person).trim();
    if (!raw) return;
    if (!matchesContactFilters(person, filters, key)) return;

    const existing = byValue.get(raw.toLowerCase());
    if (existing) {
      existing.count += 1;
      // One contact may have the country code set where an earlier one didn't,
      // so fill the flag in whenever we first learn it.
      if (!existing.countryCode) existing.countryCode = dimension.countryCodeOf?.(person) ?? '';
    } else {
      byValue.set(raw.toLowerCase(), {
        value: raw,
        count: 1,
        countryCode: dimension.countryCodeOf?.(person) ?? '',
      });
    }
  });

  return [...byValue.values()].sort(
    (a, b) => b.count - a.count || a.value.localeCompare(b.value)
  );
}

/** Dimensions worth showing a pill for — ones at least one contact has filled in. */
export function getAvailableContactFilterKeys(people: Person[]): ContactFilterKey[] {
  return CONTACT_FILTER_DIMENSIONS
    .filter(d => people.some(p => d.valueOf(p).trim()))
    .map(d => d.key);
}

export function countActiveContactFilters(filters: ContactFilters): number {
  return CONTACT_FILTER_DIMENSIONS.filter(d => filters[d.key]).length;
}

/**
 * How the contact list is ordered. 'dateAddedAsc' — oldest first — is the
 * default because it's what the list has always shown: new contacts are
 * appended to storage, so leaving the sort untouched must not reorder anyone
 * who never opens the control.
 */
export type ContactSort = 'dateAddedAsc' | 'dateAddedDesc' | 'nameAsc' | 'nameDesc';

export const DEFAULT_CONTACT_SORT: ContactSort = 'dateAddedAsc';

export interface ContactSortOption {
  value: ContactSort;
  label: string;
}

export const CONTACT_SORT_OPTIONS: ContactSortOption[] = [
  { value: 'dateAddedDesc', label: 'Newest added' },
  { value: 'dateAddedAsc', label: 'Oldest added' },
  { value: 'nameAsc', label: 'Name (A–Z)' },
  { value: 'nameDesc', label: 'Name (Z–A)' },
];

export function sortPeople(people: Person[], sort: ContactSort): Person[] {
  const sorted = [...people];
  switch (sort) {
    case 'dateAddedAsc':
      return sorted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case 'dateAddedDesc':
      return sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case 'nameAsc':
      return sorted.sort((a, b) => a.name.localeCompare(b.name));
    case 'nameDesc':
      return sorted.sort((a, b) => b.name.localeCompare(a.name));
  }
}
