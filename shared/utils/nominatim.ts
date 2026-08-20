import AsyncStorage from '@react-native-async-storage/async-storage';
import { CityEntry, NominatimCache, NominatimResult } from '../types';

/**
 * Nominatim lookup for places the bundled dataset doesn't carry.
 *
 * cities5000 stops at 5,000 inhabitants, which leaves out most villages and a
 * fair number of places people actually go — Hay-on-Wye has 1,500. This asks
 * OpenStreetMap for those, and is strictly a fallback: every failure path here
 * returns empty rather than throwing, because search must keep working offline.
 */

const CACHE_KEY = 'we_nominatim_cache';

/** Results older than this are refetched — populations and names drift. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * ISO 3166-1 alpha-2 → the ADM0_A3 code the rest of the app keys countries by.
 *
 * Nominatim answers in alpha-2, the globe and the city dataset use Natural
 * Earth's ADM0_A3. Mostly that's just alpha-2 → alpha-3, but four entries
 * differ (EH, PS, SS, XK) and are mapped to the map's code so a fetched place
 * lands on the right country.
 */
export const ISO2_TO_ADM0A3: Record<string, string> = {
  AD:'AND',AE:'ARE',AF:'AFG',AG:'ATG',AI:'AIA',AL:'ALB',AM:'ARM',AO:'AGO',AQ:'ATA',AR:'ARG',
  AS:'ASM',AT:'AUT',AU:'AUS',AW:'ABW',AX:'ALA',AZ:'AZE',BA:'BIH',BB:'BRB',BD:'BGD',BE:'BEL',
  BF:'BFA',BG:'BGR',BH:'BHR',BI:'BDI',BJ:'BEN',BL:'BLM',BM:'BMU',BN:'BRN',BO:'BOL',BQ:'BES',
  BR:'BRA',BS:'BHS',BT:'BTN',BV:'BVT',BW:'BWA',BY:'BLR',BZ:'BLZ',CA:'CAN',CC:'CCK',CD:'COD',
  CF:'CAF',CG:'COG',CH:'CHE',CI:'CIV',CK:'COK',CL:'CHL',CM:'CMR',CN:'CHN',CO:'COL',CR:'CRI',
  CU:'CUB',CV:'CPV',CW:'CUW',CX:'CXR',CY:'CYP',CZ:'CZE',DE:'DEU',DJ:'DJI',DK:'DNK',DM:'DMA',
  DO:'DOM',DZ:'DZA',EC:'ECU',EE:'EST',EG:'EGY',EH:'SAH',ER:'ERI',ES:'ESP',ET:'ETH',FI:'FIN',
  FJ:'FJI',FK:'FLK',FM:'FSM',FO:'FRO',FR:'FRA',GA:'GAB',GB:'GBR',GD:'GRD',GE:'GEO',GF:'GUF',
  GG:'GGY',GH:'GHA',GI:'GIB',GL:'GRL',GM:'GMB',GN:'GIN',GP:'GLP',GQ:'GNQ',GR:'GRC',GS:'SGS',
  GT:'GTM',GU:'GUM',GW:'GNB',GY:'GUY',HK:'HKG',HM:'HMD',HN:'HND',HR:'HRV',HT:'HTI',HU:'HUN',
  ID:'IDN',IE:'IRL',IL:'ISR',IM:'IMN',IN:'IND',IO:'IOT',IQ:'IRQ',IR:'IRN',IS:'ISL',IT:'ITA',
  JE:'JEY',JM:'JAM',JO:'JOR',JP:'JPN',KE:'KEN',KG:'KGZ',KH:'KHM',KI:'KIR',KM:'COM',KN:'KNA',
  KP:'PRK',KR:'KOR',KW:'KWT',KY:'CYM',KZ:'KAZ',LA:'LAO',LB:'LBN',LC:'LCA',LI:'LIE',LK:'LKA',
  LR:'LBR',LS:'LSO',LT:'LTU',LU:'LUX',LV:'LVA',LY:'LBY',MA:'MAR',MC:'MCO',MD:'MDA',ME:'MNE',
  MF:'MAF',MG:'MDG',MH:'MHL',MK:'MKD',ML:'MLI',MM:'MMR',MN:'MNG',MO:'MAC',MP:'MNP',MQ:'MTQ',
  MR:'MRT',MS:'MSR',MT:'MLT',MU:'MUS',MV:'MDV',MW:'MWI',MX:'MEX',MY:'MYS',MZ:'MOZ',NA:'NAM',
  NC:'NCL',NE:'NER',NF:'NFK',NG:'NGA',NI:'NIC',NL:'NLD',NO:'NOR',NP:'NPL',NR:'NRU',NU:'NIU',
  NZ:'NZL',OM:'OMN',PA:'PAN',PE:'PER',PF:'PYF',PG:'PNG',PH:'PHL',PK:'PAK',PL:'POL',PM:'SPM',
  PN:'PCN',PR:'PRI',PS:'PSX',PT:'PRT',PW:'PLW',PY:'PRY',QA:'QAT',RE:'REU',RO:'ROU',RS:'SRB',
  RU:'RUS',RW:'RWA',SA:'SAU',SB:'SLB',SC:'SYC',SD:'SDN',SE:'SWE',SG:'SGP',SH:'SHN',SI:'SVN',
  SJ:'SJM',SK:'SVK',SL:'SLE',SM:'SMR',SN:'SEN',SO:'SOM',SR:'SUR',SS:'SDS',ST:'STP',SV:'SLV',
  SX:'SXM',SY:'SYR',SZ:'SWZ',TC:'TCA',TD:'TCD',TF:'ATF',TG:'TGO',TH:'THA',TJ:'TJK',TK:'TKL',
  TL:'TLS',TM:'TKM',TN:'TUN',TO:'TON',TR:'TUR',TT:'TTO',TV:'TUV',TW:'TWN',TZ:'TZA',UA:'UKR',
  UG:'UGA',UM:'UMI',US:'USA',UY:'URY',UZ:'UZB',VA:'VAT',VC:'VCT',VE:'VEN',VG:'VGB',VI:'VIR',
  VN:'VNM',VU:'VUT',WF:'WLF',WS:'WSM',XK:'KOS',YE:'YEM',YT:'MYT',ZA:'ZAF',ZM:'ZMB',ZW:'ZWE',
};

/** One shape for the fields we read off a Nominatim row; everything optional
 * because the API omits rather than nulls. */
interface RawNominatim {
  display_name?: string;
  lat?: string;
  lon?: string;
  type?: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    country?: string;
    country_code?: string;
  };
}

/** "Hay-on-Wye, Powys, Wales, UK" → "Hay-on-Wye, Powys". */
function shortDisplayName(displayName: string): string {
  return displayName.split(',').slice(0, 2).map(part => part.trim()).filter(Boolean).join(', ');
}

function mapResult(raw: RawNominatim): NominatimResult | null {
  const displayName = raw.display_name ?? '';
  const address = raw.address ?? {};

  const name = (
    address.city ??
    address.town ??
    address.village ??
    displayName.split(',')[0] ??
    ''
  ).trim();

  const lat = parseFloat(raw.lat ?? '');
  const lng = parseFloat(raw.lon ?? '');
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  return {
    name,
    displayName: shortDisplayName(displayName) || name,
    lat,
    lng,
    countryCode: ISO2_TO_ADM0A3[(address.country_code ?? '').toUpperCase()] ?? '',
    countryName: address.country ?? '',
    type: raw.type ?? '',
    cachedAt: new Date().toISOString(),
  };
}

/**
 * Asks Nominatim for a place. Never throws — a failed lookup is silently no
 * results, because this only ever runs alongside working bundled search.
 *
 * The User-Agent is required by their usage policy; requests without one that
 * identifies the app get blocked.
 */
export async function searchNominatim(query: string): Promise<NominatimResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  // addressdetails=1 is what makes `address` present at all — without it there
  // is no country_code to map and every result would come back unplaced.
  const url =
    'https://nominatim.openstreetmap.org/search' +
    `?q=${encodeURIComponent(trimmed)}` +
    '&format=json' +
    '&addressdetails=1' +
    '&limit=8' +
    '&featuretype=city,town,village,suburb';

  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'WorldExplorerApp/1.0 (travel tracking app)',
        'Accept-Language': 'en',
      },
    });

    if (!response.ok) return [];

    const json = await response.json();
    if (!Array.isArray(json)) return [];

    return (json as RawNominatim[])
      .map(mapResult)
      .filter((result): result is NominatimResult => result !== null);
  } catch {
    return [];
  }
}

/** Queries differing only in case or spacing are the same lookup. */
function cacheKey(query: string): string {
  return query.trim().toLowerCase();
}

async function readCache(): Promise<NominatimCache> {
  try {
    const stored = await AsyncStorage.getItem(CACHE_KEY);
    if (!stored) return {};
    const parsed = JSON.parse(stored);
    return parsed && typeof parsed === 'object' ? (parsed as NominatimCache) : {};
  } catch {
    // Corrupt cache is not worth failing a search over — start it again.
    return {};
  }
}

function isFresh(results: NominatimResult[]): boolean {
  const first = results[0];
  if (!first) return false;
  const age = Date.now() - new Date(first.cachedAt).getTime();
  return Number.isFinite(age) && age < MAX_AGE_MS;
}

/**
 * Cached Nominatim search. Misses hit the network and are written back,
 * including misses that found nothing — a query for a place OSM doesn't have
 * shouldn't cost a request every time it's typed.
 *
 * Debouncing is the caller's job; this fires immediately when called.
 */
export async function getNominatimCached(query: string): Promise<NominatimResult[]> {
  const key = cacheKey(query);
  if (!key) return [];

  const cache = await readCache();
  const hit = cache[key];

  if (hit === 'not_found') return [];
  if (Array.isArray(hit) && isFresh(hit)) return hit;

  const results = await searchNominatim(query);

  try {
    // Re-read rather than reusing the copy above: a parallel search may have
    // written its own entry while this one was in flight, and that write
    // shouldn't be dropped.
    const latest = await readCache();
    latest[key] = results.length > 0 ? results : 'not_found';
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(latest));
  } catch {
    // Results are still good even if they couldn't be persisted.
  }

  return results;
}

/** A fetched place in the shape the rest of the app already handles. Population
 * is 0 — OSM doesn't reliably carry one, and these places are small by
 * definition, which is why they weren't bundled. */
export function nominatimResultToCityEntry(result: NominatimResult): CityEntry {
  return {
    name: result.name,
    countryCode: result.countryCode,
    countryName: result.countryName,
    lat: result.lat,
    lng: result.lng,
    pop: 0,
    capital: false,
  };
}

/** Drops every cached lookup — for a "Clear cache" action in settings. */
export async function clearNominatimCache(): Promise<void> {
  await AsyncStorage.removeItem(CACHE_KEY);
}
