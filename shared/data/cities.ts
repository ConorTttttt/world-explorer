import { CityEntry } from '../types';
import { collapseDigraphs, fold } from '../utils/fold';

/**
 * The bundled city dataset: GeoNames cities5000, ~69,600 rows.
 *
 * Shipped as an array of CityEntry objects rather than the tuple format the
 * 8,000-row build used. `require` rather than `import` on purpose — with
 * resolveJsonModule on, a JSON import makes the compiler read and type all
 * 8.6 MB of it, which is enough to stall the editor's language server.
 */
const raw = require('./cities-geonames.json') as CityEntry[];

/**
 * The dataset keys countries by ISO 3166 alpha-3, but the globe keys them by
 * Natural Earth's ADM0_A3, and the two disagree on four territories. A city
 * whose code isn't the map's code can't be grouped under its country — the
 * country sheet for Kosovo would come up empty — so the codes are reconciled
 * on the way in, the same way scripts/build-cities.js reconciled them.
 *
 * Only these four differ; everything else already agrees.
 */
const COUNTRY_CODE_ALIASES: Record<string, string> = {
  XKX: 'KOS', // Kosovo
  PSE: 'PSX', // Palestine
  SSD: 'SDS', // South Sudan
  ESH: 'SAH', // Western Sahara
};

export interface IndexedCity extends CityEntry {
  /** Lowercased, accent-folded name used for matching. */
  searchKey: string;
  /**
   * Second matching key for the ~2,700 names stored as a ue/oe/ae
   * transliteration, so "Zurich" finds the row spelled "Zuerich". Absent when
   * the name has no digraph to collapse, which is most of them.
   */
  altKey?: string;
}

let cache: IndexedCity[] | null = null;

/**
 * Hydrated city list, ordered by population descending (as shipped).
 *
 * Folding ~69,600 names costs real time on a mid-range phone, so it happens on
 * first use rather than at import — a session that never opens search never
 * pays for it. The rows are augmented in place instead of being copied into new
 * objects: a second array of 69,600 objects is memory this app doesn't need to
 * spend, since nothing mutates the dataset afterwards.
 */
export function getCities(): IndexedCity[] {
  if (cache) return cache;

  const rows = raw as IndexedCity[];
  for (const city of rows) {
    const key = fold(city.name);
    city.searchKey = key;

    const collapsed = collapseDigraphs(key);
    if (collapsed !== key) city.altKey = collapsed;

    const alias = COUNTRY_CODE_ALIASES[city.countryCode];
    if (alias) city.countryCode = alias;
  }

  cache = rows;
  return cache;
}

let countryIndex: Map<string, number[]> | null = null;

/**
 * countryCode → row indices into getCities().
 *
 * Built in one pass and shared, so a country lookup never re-filters the whole
 * dataset. Indices rather than city objects — at this row count the index is
 * touched for every country the user opens, and numbers are cheap to hold.
 */
function getCountryIndex(): Map<string, number[]> {
  if (countryIndex) return countryIndex;

  const index = new Map<string, number[]>();
  const cities = getCities();

  for (let i = 0; i < cities.length; i++) {
    const code = cities[i].countryCode;
    const list = index.get(code);
    if (list) list.push(i);
    else index.set(code, [i]);
  }

  countryIndex = index;
  return countryIndex;
}

const byCountry = new Map<string, IndexedCity[]>();

/**
 * Cities in one country, capital first then largest by population.
 *
 * Counts are wildly uneven — the US has over 5,000 rows and the median country
 * has far fewer — so callers should virtualise the long ones. Each country's
 * sorted list is built once on first request and kept.
 *
 * Duplicate names within a country are dropped, keeping the largest. CityMark
 * ids are `countryCode::name`, so the ~2,400 duplicate pairs in the dataset
 * (China alone has several Suzhous) would otherwise share one mark and toggle
 * in lockstep.
 */
export function getCitiesForCountry(countryCode: string): IndexedCity[] {
  const cached = byCountry.get(countryCode);
  if (cached) return cached;

  const cities = getCities();
  const indices = getCountryIndex().get(countryCode);
  if (!indices) {
    byCountry.set(countryCode, []);
    return [];
  }

  const seen = new Set<string>();
  const list: IndexedCity[] = [];

  // Source order is population-descending, so the first of a duplicate pair is
  // the largest one.
  for (const i of indices) {
    const city = cities[i];
    const key = city.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(city);
  }

  // Already population-descending, so only the capital needs lifting.
  list.sort((a, b) => Number(b.capital) - Number(a.capital));

  byCountry.set(countryCode, list);
  return list;
}

// Match quality bands. A result's band dominates its population, so typing
// "chin" ranks China's exact matches above a larger city that merely contains
// the letters.
const EXACT = 3;
const PREFIX = 2;
const WORD_START = 1;
const CONTAINS = 0;

/**
 * How well a folded key matches a folded query, or -1 for no match.
 *
 * WORD_START is what makes "york" find "New York". It sits between prefix and
 * contains: a word-start match is also a substring match, so this only affects
 * ordering, never which cities match.
 */
function matchBand(key: string, query: string): number {
  if (key === query) return EXACT;
  if (key.startsWith(query)) return PREFIX;

  let from = 0;
  for (;;) {
    const space = key.indexOf(' ', from);
    if (space === -1) break;
    if (key.startsWith(query, space + 1)) return WORD_START;
    from = space + 1;
  }

  return key.includes(query) ? CONTAINS : -1;
}

/** Best band across a city's keys — its name, and the collapsed spelling when
 * the dataset transliterated one. */
function cityBand(city: IndexedCity, query: string): number {
  const band = matchBand(city.searchKey, query);
  if (city.altKey === undefined) return band;
  return Math.max(band, matchBand(city.altKey, query));
}

/**
 * Cities in one country matching a query, best match first.
 *
 * Exact and prefix matches outrank the rest, so "san" in Spain offers San
 * Sebastián before Santander's neighbours.
 */
export function searchCitiesInCountry(countryCode: string, query: string): IndexedCity[] {
  const q = fold(query.trim());
  if (!q) return [];

  const matches: { city: IndexedCity; band: number }[] = [];

  for (const city of getCitiesForCountry(countryCode)) {
    const band = cityBand(city, q);
    if (band >= 0) matches.push({ city, band });
  }

  // Stable within a band, and the list arrives capital-first then
  // population-descending, so ties keep that order.
  matches.sort((a, b) => b.band - a.band);
  return matches.slice(0, 10).map(m => m.city);
}

/** Buckets are capped while scanning so a two-letter query can't collect
 * thousands of rows before sorting. Deep enough that the per-country cap below
 * still has candidates to fall back on. */
const BUCKET_CAP = 200;

/**
 * Cities anywhere matching a query, best match first.
 *
 * Scans the whole dataset, which is fast enough to run on every keystroke:
 * one pass, no allocation per row, and the source order does most of the
 * ranking work.
 *
 * `limitPerCountry` keeps one country from filling the list — without it
 * "springfield" is fifteen American ones. Returns at most 15 results, and
 * nothing at all below two characters, where the ordering would be noise.
 */
export function searchCitiesGlobal(query: string, limitPerCountry: number = 3): IndexedCity[] {
  const q = fold(query.trim());
  if (q.length < 2) return [];

  // One bucket per band, each already population-descending because the source
  // is — so no sort is needed beyond bucket order.
  const buckets: IndexedCity[][] = [[], [], [], []];

  for (const city of getCities()) {
    const band = cityBand(city, q);
    if (band < 0) continue;
    const bucket = buckets[band];
    if (bucket.length < BUCKET_CAP) bucket.push(city);
  }

  const results: IndexedCity[] = [];
  const perCountry = new Map<string, number>();
  const seen = new Set<string>();

  for (let band = EXACT; band >= CONTAINS && results.length < 15; band--) {
    for (const city of buckets[band]) {
      if (results.length >= 15) break;

      // Same duplicate-name problem as getCitiesForCountry: two rows sharing a
      // CityMark id must not both be offerable.
      const key = `${city.countryCode}::${city.name.toLowerCase()}`;
      if (seen.has(key)) continue;

      const used = perCountry.get(city.countryCode) ?? 0;
      if (used >= limitPerCountry) continue;

      seen.add(key);
      perCountry.set(city.countryCode, used + 1);
      results.push(city);
    }
  }

  return results;
}

/**
 * A city by exact name, or null.
 *
 * Case- and accent-insensitive: a booking confirmation writes "Zurich" where
 * the dataset has "Zürich". With no country to narrow it, the largest match
 * wins — the Paris an email means far more often than the one in Texas.
 */
export function getCityByName(name: string, countryCode?: string): IndexedCity | null {
  const key = fold(name.trim());
  if (!key) return null;

  const matches = (c: IndexedCity) => c.searchKey === key || c.altKey === key;

  if (countryCode) {
    return getCitiesForCountry(countryCode).find(matches) ?? null;
  }

  return getCities().find(matches) ?? null;
}

/**
 * The nearest city to a point, or null if none is within `radiusKm`.
 *
 * Equirectangular approximation rather than haversine — over tens of
 * kilometres the difference is metres, and this runs against every row.
 * Degenerates near the poles, where there are no cities to find anyway.
 */
export function getCityByCoordinates(
  lat: number,
  lng: number,
  radiusKm: number = 50
): IndexedCity | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const kmPerLat = 111;
  const kmPerLng = 111 * Math.cos((lat * Math.PI) / 180);

  // Compared squared, so the per-row square root is never taken.
  const limitSq = radiusKm * radiusKm;
  let best: IndexedCity | null = null;
  let bestSq = Infinity;

  for (const city of getCities()) {
    const dLat = (city.lat - lat) * kmPerLat;
    const dLng = (city.lng - lng) * kmPerLng;
    const distSq = dLat * dLat + dLng * dLng;

    if (distSq < bestSq && distSq <= limitSq) {
      bestSq = distSq;
      best = city;
    }
  }

  return best;
}
