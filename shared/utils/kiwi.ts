/**
 * Kiwi.com flight search deep links.
 *
 * URL pattern:
 *   https://www.kiwi.com/en/search/tiles/[origin]/[destination]/[outbound]/[return]/
 *
 * Both ends of the search are place *slugs* — a name lowercased, hyphenated and
 * stripped back to ASCII — rather than airport codes, so a search can be built
 * from what the user typed and from the country names already in the GeoJSON
 * dataset. Kiwi does the place matching on its side; the app's job is only to
 * hand it a well-formed path.
 *
 * A slug names a place from the inside out, each level hyphenated onto the last,
 * which is what disambiguates the small places:
 *
 *   london-united-kingdom
 *   texas-united-states
 *   rome-italy
 *   sao-paulo-state-of-sao-paulo-brazil
 *   italy                                 ← a whole country needs no qualifier
 *
 * So an origin is city-then-country and a destination country stands alone. The
 * return segment is optional — dropping it searches one way — and the literal
 * `anytime` in the date position searches with no date restriction at all,
 * which is what a country you have only daydreamed about wants. A date can also
 * carry a `_flexN` suffix, which widens it by N days either side.
 */

import { isValidDateString } from './dates';
import { fold } from './search';
import { todayString } from './tripStatus';

/**
 * Every destination here is a whole country, which is Kiwi's `tiles` view — a
 * map of where in the country you could land, rather than the `results` list a
 * single-city destination opens.
 */
const KIWI_SEARCH_BASE = 'https://www.kiwi.com/en/search/tiles';

/**
 * Kiwi's brand green. Not a theme token on purpose — it identifies somebody
 * else's product, so it stays the same in both palettes.
 */
export const KIWI_BRAND_COLOR = '#00B2A9';

/**
 * Country names Kiwi spells differently to the GeoJSON dataset. Everything not
 * listed here converts cleanly, so this stays a list of genuine exceptions
 * rather than a mirror of the country list.
 *
 * These apply to the home country too, not just the destination: an origin in
 * the States has to come out as `texas-united-states`, never
 * `texas-united-states-of-america`.
 */
export const KIWI_COUNTRY_OVERRIDES: Record<string, string> = {
  'United States of America': 'united-states',
  'United Kingdom': 'united-kingdom',
  'Czech Republic': 'czech-republic',
  'South Korea': 'south-korea',
  'North Korea': 'north-korea',
  'Bosnia and Herzegovina': 'bosnia-and-herzegovina',
  'United Arab Emirates': 'united-arab-emirates',
  'Dominican Republic': 'dominican-republic',
  'Trinidad and Tobago': 'trinidad-and-tobago',
  'Papua New Guinea': 'papua-new-guinea',
  'New Zealand': 'new-zealand',
  'Sri Lanka': 'sri-lanka',
  'South Africa': 'south-africa',
  'Saudi Arabia': 'saudi-arabia',
  'Costa Rica': 'costa-rica',
  'El Salvador': 'el-salvador',
  'Puerto Rico': 'puerto-rico',
};

/**
 * A place name as a URL slug: "United Kingdom" → "united-kingdom".
 *
 * Accents are folded rather than dropped, because dropping them mangles names
 * the app really does carry — "Côte d'Ivoire" has to reach Kiwi as
 * "cote-divoire", not "cte-divoire". Everything else outside a-z, 0-9 and the
 * hyphen goes, apostrophes included.
 */
export function buildKiwiSlug(name: string): string {
  return fold(name)
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^-+|-+$/g, '');
}

/** A country slug, honouring the spellings Kiwi uses for its exceptions. */
function buildCountrySlug(countryName: string): string {
  return KIWI_COUNTRY_OVERRIDES[countryName.trim()] ?? buildKiwiSlug(countryName);
}

/**
 * Where the search departs from: `london-united-kingdom`.
 *
 * Either half can be missing and the slug still has to be a place Kiwi can
 * resolve, so a city with no country goes on its own and a country with no city
 * searches the whole country. A city the user has already qualified themselves
 * ("London, United Kingdom") isn't qualified twice.
 */
export function buildKiwiOriginSlug(homeCity: string, homeCountry: string): string {
  const city = buildKiwiSlug(homeCity);
  const country = buildCountrySlug(homeCountry);

  if (!city) return country;
  if (!country || city === country || city.endsWith(`-${country}`)) return city;

  return `${city}-${country}`;
}

/**
 * A date as the search path wants it. Stored dates are already yyyy-mm-dd and
 * pass straight through; anything else is parsed and reformatted, and a value
 * that isn't a date at all returns null so the caller can leave the segment out
 * rather than put a broken one in.
 */
function toSearchDate(value: string): string | null {
  if (isValidDateString(value)) return value;

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : todayString(parsed);
}

/**
 * Both dates widened by N days either side: `2026-08-22_flex5`. Zero or absent
 * searches the exact dates, which is what a trip with tickets already in mind
 * wants.
 */
function withFlex(date: string, flexDays?: number): string {
  return flexDays && flexDays > 0 ? `${date}_flex${Math.round(flexDays)}` : date;
}

export interface KiwiSearchParams {
  homeCity: string;
  homeCountry: string;
  destinationCountry: string;
  /** yyyy-mm-dd. Today's date when it isn't given. */
  outboundDate?: string;
  /** yyyy-mm-dd. Omitted entirely when it isn't given, i.e. a one-way search. */
  returnDate?: string;
  /** Days of slack either side of both dates. Exact dates when unset. */
  flexDays?: number;
}

/** A dated search — the trip you have already put dates against. */
export function buildKiwiUrl(params: KiwiSearchParams): string {
  const origin = buildKiwiOriginSlug(params.homeCity, params.homeCountry);
  const destination = buildCountrySlug(params.destinationCountry);
  const outbound = (params.outboundDate && toSearchDate(params.outboundDate)) || todayString();
  const inbound = params.returnDate ? toSearchDate(params.returnDate) : null;

  const segments = [origin, destination, withFlex(outbound, params.flexDays)];
  if (inbound) segments.push(withFlex(inbound, params.flexDays));

  return `${KIWI_SEARCH_BASE}/${segments.join('/')}/`;
}

/**
 * An undated search: every flight Kiwi has, whenever it goes. The one to open
 * from a country you are only thinking about, where a date would be a guess.
 *
 * `homeCountry` is last and optional only to keep the two-argument call working
 * — pass it whenever it's known, since it's what pins the origin down.
 */
export function buildKiwiUrlNoDate(
  homeCity: string,
  destinationCountry: string,
  homeCountry = ''
): string {
  const origin = buildKiwiOriginSlug(homeCity, homeCountry);

  return `${KIWI_SEARCH_BASE}/${origin}/${buildCountrySlug(destinationCountry)}/anytime/`;
}
