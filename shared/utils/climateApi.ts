import AsyncStorage from '@react-native-async-storage/async-storage';
import { ClimateNormals, DailyReadings, aggregateNormals } from './climate';

/**
 * Open-Meteo's archive of measured historical weather. Free, no key, no
 * attribution requirement beyond crediting the project. Everything the app
 * shows about weather comes from here — none of it is estimated locally.
 */
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';

/** Whole years of history averaged into the normals. */
const SAMPLE_YEARS = 5;

const NORMALS_PREFIX = 'we_climate_';
const ACTUAL_PREFIX = 'we_weather_';

/**
 * Coordinates rounded to ~11km for cache keys. Climate barely moves at that
 * scale, so every stop in a city shares one cached record instead of each
 * triggering its own download.
 */
function coordKey(lat: number, lng: number): string {
  return `${lat.toFixed(1)}_${lng.toFixed(1)}`;
}

/** Last full calendar year — the current one is still incomplete. */
function sampleRange(now: Date = new Date()): { start: string; end: string } {
  const endYear = now.getFullYear() - 1;
  return {
    start: `${endYear - SAMPLE_YEARS + 1}-01-01`,
    end: `${endYear}-12-31`,
  };
}

async function readCache<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function writeCache(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A failed cache write only costs a refetch next time.
  }
}

/**
 * Monthly climate normals for a location, averaged from the last few complete
 * years of measurements. Cached indefinitely — normals shift over decades, not
 * between app launches. Returns null when offline or when the archive has no
 * data for the point (mid-ocean coordinates, for instance).
 */
export async function fetchClimateNormals(
  lat: number,
  lng: number
): Promise<ClimateNormals | null> {
  const key = `${NORMALS_PREFIX}${coordKey(lat, lng)}`;

  const cached = await readCache<ClimateNormals>(key);
  if (cached) return cached;

  const { start, end } = sampleRange();
  const url =
    `${ARCHIVE_URL}?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
    `&start_date=${start}&end_date=${end}` +
    '&daily=temperature_2m_mean,temperature_2m_max,precipitation_sum&timezone=UTC';

  try {
    const response = await fetch(url);
    if (!response.ok) return null;

    const body = (await response.json()) as { daily?: DailyReadings };
    if (!body.daily) return null;

    const normals = aggregateNormals(body.daily);
    if (normals) await writeCache(key, normals);
    return normals;
  } catch {
    // Offline, or the request failed — the UI just omits the weather section.
    return null;
  }
}

export interface ActualWeather {
  /** Mean of the daily means across the period, °C. */
  tempMeanC: number;
  /** Highest daily high in the period, °C. */
  tempMaxC: number;
  /** Total rainfall over the period, mm. */
  rainfallMm: number;
  /** Days of readings behind those figures. */
  days: number;
}

/**
 * What the weather actually did at a place over a date range — used for trips
 * that have already happened. Returns null for a range the archive can't cover
 * yet; it lags real time by about five days.
 */
export async function fetchActualWeather(
  lat: number,
  lng: number,
  startDate: string,
  endDate: string
): Promise<ActualWeather | null> {
  const key = `${ACTUAL_PREFIX}${coordKey(lat, lng)}_${startDate}_${endDate}`;

  const cached = await readCache<ActualWeather>(key);
  if (cached) return cached;

  const url =
    `${ARCHIVE_URL}?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
    `&start_date=${startDate}&end_date=${endDate}` +
    '&daily=temperature_2m_mean,temperature_2m_max,precipitation_sum&timezone=UTC';

  try {
    const response = await fetch(url);
    if (!response.ok) return null;

    const body = (await response.json()) as { daily?: DailyReadings };
    const daily = body.daily;
    if (!daily?.time?.length) return null;

    const means = daily.temperature_2m_mean.filter((v): v is number => typeof v === 'number');
    const maxes = daily.temperature_2m_max.filter((v): v is number => typeof v === 'number');
    const rain = daily.precipitation_sum.filter((v): v is number => typeof v === 'number');
    if (means.length === 0) return null;

    const actual: ActualWeather = {
      tempMeanC: means.reduce((a, b) => a + b, 0) / means.length,
      tempMaxC: maxes.length > 0 ? Math.max(...maxes) : Math.max(...means),
      rainfallMm: rain.reduce((a, b) => a + b, 0),
      days: means.length,
    };

    await writeCache(key, actual);
    return actual;
  } catch {
    return null;
  }
}
