import geoDataRaw from '../data/countries.json';
import { Country, GeoFeature } from '../types';
import { getCountryCode, getCountryName, getFeatureCentroid } from './geo';

const geoData = geoDataRaw as unknown as { features: GeoFeature[] };

let cache: Country[] | null = null;

/**
 * Country options for pickers: code, display name, and an approximate centroid
 * used as the map position for places added on the phone.
 *
 * Derived from the same GeoJSON the globe and analytics screen already load, so
 * the list can't drift from the rest of the app. Walking every polygon costs
 * ~60ms, so the result is memoized for the life of the JS context and built
 * lazily — screens that never open a picker never pay for it.
 */
export function getCountryOptions(): Country[] {
  if (cache) return cache;

  const seen = new Set<string>();
  const out: Country[] = [];

  for (const f of geoData.features) {
    const code = getCountryCode(f);
    const name = getCountryName(f);
    if (!code || !name || seen.has(code)) continue;
    seen.add(code);
    out.push({ code, name, ...getFeatureCentroid(f.geometry) });
  }

  out.sort((a, b) => a.name.localeCompare(b.name));
  cache = out;
  return out;
}

let codeByName: Map<string, string> | null = null;

/**
 * The code for a country held as a bare name — a contact's "lives in" country,
 * say, which the picker stores by name rather than by code. '' when the name
 * isn't one we know, since a made-up code would resolve to a wrong flag.
 * Memoized alongside the options themselves, as building either walks the whole
 * GeoJSON.
 */
export function getCountryCodeForName(name: string): string {
  if (!name) return '';
  if (!codeByName) {
    codeByName = new Map(getCountryOptions().map(c => [c.name.toLowerCase(), c.code]));
  }
  return codeByName.get(name.trim().toLowerCase()) ?? '';
}
