import { GeoFeature, GeoJSON } from '../types';
import { searchCitiesGlobal } from '../data/cities';
import countriesGeo from '../data/countries.json';
import { fold } from './fold';
import { getCountryCode, getCountryName, getFeatureCentroid } from './geo';

// fold moved to ./fold so the city data can use it without importing this
// module, which imports the city data. Re-exported because callers across the
// app already import it from here.
export { fold };

export type SearchResultKind = 'country' | 'city';

export interface SearchResult {
  kind: SearchResultKind;
  /** Stable list key. */
  id: string;
  /** Primary line — country or city name. */
  label: string;
  /** Secondary line — continent, or "Country · 2.1M · Capital". */
  sublabel: string;
  countryCode: string;
  countryName: string;
  /** Present for cities; countries resolve their centroid lazily on select. */
  lat: number | null;
  lng: number | null;
  score: number;
}

interface IndexedCountry {
  code: string;
  name: string;
  searchKey: string;
  continent: string;
  pop: number;
  feature: GeoFeature;
}

let countryIndex: IndexedCountry[] | null = null;

function getCountryIndex(): IndexedCountry[] {
  if (countryIndex) return countryIndex;

  countryIndex = (countriesGeo as unknown as GeoJSON).features.map(f => ({
    code: getCountryCode(f),
    name: getCountryName(f),
    searchKey: fold(getCountryName(f)),
    continent: f.properties.CONTINENT || '',
    pop: f.properties.POP_EST || 0,
    feature: f,
  }));

  return countryIndex;
}

// Match quality bands. A result's band dominates its popularity, so typing
// "chin" puts China above Chennai even though both match.
const EXACT = 1000;
const PREFIX = 800;
const WORD_START = 600;
const SUBSTRING = 400;

function matchScore(key: string, query: string): number {
  if (key === query) return EXACT;
  if (key.startsWith(query)) return PREFIX;

  // Start of any later word — so "york" finds "New York".
  let from = 0;
  for (;;) {
    const space = key.indexOf(' ', from);
    if (space === -1) break;
    if (key.startsWith(query, space + 1)) return WORD_START;
    from = space + 1;
  }

  if (key.includes(query)) return SUBSTRING;
  return 0;
}

/** Log-scaled popularity, kept small enough to only break ties within a band. */
function popularityBonus(pop: number): number {
  if (pop <= 0) return 0;
  return Math.min(99, Math.log10(pop) * 11);
}

function formatPop(pop: number): string {
  if (pop >= 1_000_000) return `${(pop / 1_000_000).toFixed(pop >= 10_000_000 ? 0 : 1)}M`;
  if (pop >= 1_000) return `${Math.round(pop / 1_000)}k`;
  return String(pop);
}

export interface SearchOptions {
  limit?: number;
  /**
   * Which kinds to search. Defaults to both. Callers that source their cities
   * elsewhere — the place search now takes them from useCitySearch, so they
   * arrive with a Nominatim fallback behind them — pass `['country']` to skip
   * the city scan rather than run it and throw the results away.
   */
  kinds?: SearchResultKind[];
}

/**
 * Searches countries and cities together, ranked by match quality then
 * popularity. Returns [] for queries shorter than two characters — one letter
 * matches thousands of rows and produces meaningless ordering.
 */
export function searchPlaces(rawQuery: string, options: SearchOptions = {}): SearchResult[] {
  const limit = options.limit ?? 25;
  const kinds = options.kinds;
  const wantCountries = !kinds || kinds.includes('country');
  const wantCities = !kinds || kinds.includes('city');
  const query = fold(rawQuery.trim());
  if (query.length < 2) return [];

  const results: SearchResult[] = [];

  for (const c of wantCountries ? getCountryIndex() : []) {
    // Countries also match on their 3-letter code, so "usa" and "deu" work.
    let score = matchScore(c.searchKey, query);
    if (!score && c.code.toLowerCase() === query) score = EXACT;
    if (!score) continue;

    results.push({
      kind: 'country',
      id: `country:${c.code}`,
      label: c.name,
      sublabel: c.continent,
      countryCode: c.code,
      countryName: c.name,
      lat: null,
      lng: null,
      // Countries edge out equally-matching cities — at this zoom level
      // they're the more likely intent.
      score: score + popularityBonus(c.pop) + 120,
    });
  }

  // Candidate selection is delegated to the city index rather than scanning all
  // ~69,600 rows here — it caps the field per country and returns at most 15,
  // which are then scored on the same scale as countries so the two interleave.
  for (const city of wantCities ? searchCitiesGlobal(query) : []) {
    // Scored against the transliteration key as well, or a city the index found
    // only by that key — "Zurich" matching the row spelled "Zuerich" — would be
    // dropped again here.
    const score = Math.max(
      matchScore(city.searchKey, query),
      city.altKey !== undefined ? matchScore(city.altKey, query) : 0
    );
    if (!score) continue;

    const bits = [city.countryName, formatPop(city.pop)];
    if (city.capital) bits.push('Capital');

    results.push({
      kind: 'city',
      id: `city:${city.countryCode}:${city.name}:${city.lat}`,
      label: city.name,
      sublabel: bits.join(' · '),
      countryCode: city.countryCode,
      countryName: city.countryName,
      lat: city.lat,
      lng: city.lng,
      score: score + popularityBonus(city.pop) + (city.capital ? 40 : 0),
    });
  }

  results.sort((a, b) => b.score - a.score || a.label.length - b.label.length);
  return results.slice(0, limit);
}

/**
 * Resolves the camera target for a result. City coordinates come straight from
 * the dataset; country centroids are computed here rather than at index time
 * so typing never pays for geometry it may not use.
 */
export function resolveTarget(
  result: SearchResult
): { lat: number; lng: number; altitude: number } | null {
  if (result.kind === 'city' && result.lat !== null && result.lng !== null) {
    return { lat: result.lat, lng: result.lng, altitude: 0.55 };
  }

  const entry = getCountryIndex().find(c => c.code === result.countryCode);
  if (!entry) return null;

  const { lat, lng } = getFeatureCentroid(entry.feature.geometry);
  return { lat, lng, altitude: 1.6 };
}
