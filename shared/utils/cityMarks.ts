import { CityEntry, CityMark, CountryStatus } from '../types';

/**
 * City visit tracking, stored under the `we_cities` key as CityMark[].
 *
 * Only marked cities are persisted — the 8,000-row dataset stays read-only and
 * an unmarked city simply has no entry. That keeps storage proportional to what
 * the user has actually done rather than to the size of the dataset, and it
 * matches the shape the web app already exports.
 */

/** Stable key for a city, matching the `id` format on CityMark. */
export function cityMarkId(countryCode: string, name: string): string {
  return `${countryCode}::${name.toLowerCase()}`;
}

/**
 * Lookup table for rendering a list. Building this once per render beats
 * scanning the marks array for every row — countries like China list 896.
 */
export function buildCityStatusMap(marks: CityMark[]): Map<string, CountryStatus> {
  const map = new Map<string, CountryStatus>();
  for (const mark of marks) {
    if (mark.status !== 'none') map.set(mark.id, mark.status);
  }
  return map;
}

/**
 * Returns the marks list with `city` set to `status`. Setting 'none' drops the
 * entry entirely rather than storing a tombstone, so clearing a mark leaves no
 * residue behind.
 */
export function setCityMark(
  marks: CityMark[],
  city: CityEntry,
  status: CountryStatus
): CityMark[] {
  const id = cityMarkId(city.countryCode, city.name);
  const without = marks.filter(m => m.id !== id);

  if (status === 'none') return without;

  const mark: CityMark = {
    id,
    name: city.name,
    countryCode: city.countryCode,
    countryName: city.countryName,
    lat: city.lat,
    lng: city.lng,
    status,
    // Reserved for cities the user adds by hand; everything here comes from
    // the bundled dataset.
    isCustom: false,
  };

  return [...without, mark];
}

/** How many cities in a country are marked visited. */
export function countVisitedCities(marks: CityMark[], countryCode: string): number {
  let count = 0;
  for (const mark of marks) {
    if (mark.countryCode === countryCode && mark.status === 'visited') count++;
  }
  return count;
}
