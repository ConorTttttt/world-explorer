import { GeoFeature } from '../types';
import { getCountryCodeForName } from './countries';
import { getCountryCode } from './geo';
import geoDataRaw from '../data/countries.json';

const geoData = geoDataRaw as unknown as { features: GeoFeature[] };

// A handful of countries have ISO_A2 set to the placeholder "-99" in this
// dataset. Most have a well-known real code we can hardcode; two (Northern
// Cyprus, Somaliland) have no official ISO 3166-1 code at all, so those
// fall back to no flag rather than guessing.
const ISO2_OVERRIDES: Record<string, string> = {
  France: 'fr',
  Norway: 'no',
};

export function getFlagCode(feature: GeoFeature): string | null {
  const iso2 = feature.properties.ISO_A2;
  if (iso2 && iso2 !== '-99' && iso2.length === 2) return iso2.toLowerCase();

  const name = feature.properties.ADMIN || feature.properties.NAME;
  if (ISO2_OVERRIDES[name]) return ISO2_OVERRIDES[name];

  return null;
}

export function getFlagUrl(flagCode: string | null, width: 'w40' | 'w80' | 'w160' = 'w80'): string | null {
  if (!flagCode) return null;
  return `https://flagcdn.com/${width}/${flagCode}.png`;
}

let flagCodeByCountryCode: Map<string, string | null> | null = null;

function getFlagCodeMap(): Map<string, string | null> {
  if (!flagCodeByCountryCode) {
    flagCodeByCountryCode = new Map(
      geoData.features.map(f => [getCountryCode(f), getFlagCode(f)])
    );
  }
  return flagCodeByCountryCode;
}

/**
 * Same lookup as getFlagUrl, but from our internal country code rather than a
 * GeoJSON feature — for places (like a person's shared-trip places) that only
 * carry the code, not the feature it came from.
 */
export function getFlagUrlForCountryCode(
  countryCode: string,
  width: 'w40' | 'w80' | 'w160' = 'w80'
): string | null {
  return getFlagUrl(getFlagCodeMap().get(countryCode) ?? null, width);
}

/**
 * And the same again from a bare country name, for the fields that store one —
 * a contact's "lives in" country. Null when the name isn't a country we know,
 * so the caller can fall back rather than show someone else's flag.
 */
export function getFlagUrlForCountryName(
  countryName: string,
  width: 'w40' | 'w80' | 'w160' = 'w80'
): string | null {
  const code = getCountryCodeForName(countryName);
  return code ? getFlagUrlForCountryCode(code, width) : null;
}
