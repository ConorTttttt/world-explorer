/**
 * Climate normals: monthly averages worked out from real measured daily
 * weather, plus the judgements the app draws from them.
 *
 * Nothing here invents figures — `aggregateNormals` only ever averages readings
 * handed to it by the archive API. The scoring in `rankMonths` is a heuristic
 * and is presented in the UI as a suggestion, not as fact.
 */

export interface MonthClimate {
  /** 1-12. */
  month: number;
  /** Mean daily temperature across the sampled years, °C. */
  tempMeanC: number;
  /** Mean daily high, °C — what a heat warning keys off. */
  tempMaxC: number;
  /** Typical total rainfall for the month, mm. */
  rainfallMm: number;
}

export interface ClimateNormals {
  /** Whole years of daily readings behind the averages. */
  years: number;
  months: MonthClimate[];
}

/** The shape the Open-Meteo archive returns under `daily`. */
export interface DailyReadings {
  time: string[];
  temperature_2m_mean: (number | null)[];
  temperature_2m_max: (number | null)[];
  precipitation_sum: (number | null)[];
}

export const MONTH_LABELS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/**
 * Folds daily readings into a 12-month climatology.
 *
 * Rainfall is divided by the number of distinct years contributing to each
 * month, not by the number of days — a month's figure is "how much rain falls
 * in a typical August", so it has to be a total per year, not a daily mean.
 * Returns null when a month has no usable readings at all, rather than
 * inventing a value for it.
 */
export function aggregateNormals(daily: DailyReadings): ClimateNormals | null {
  const buckets = Array.from({ length: 12 }, () => ({
    tempSum: 0,
    tempCount: 0,
    maxSum: 0,
    maxCount: 0,
    rainSum: 0,
    years: new Set<string>(),
  }));

  const allYears = new Set<string>();

  daily.time.forEach((day, i) => {
    const month = Number(day.slice(5, 7)) - 1;
    if (month < 0 || month > 11) return;
    const bucket = buckets[month];

    const mean = daily.temperature_2m_mean?.[i];
    if (typeof mean === 'number') {
      bucket.tempSum += mean;
      bucket.tempCount++;
    }
    const max = daily.temperature_2m_max?.[i];
    if (typeof max === 'number') {
      bucket.maxSum += max;
      bucket.maxCount++;
    }
    const rain = daily.precipitation_sum?.[i];
    if (typeof rain === 'number') bucket.rainSum += rain;

    const year = day.slice(0, 4);
    bucket.years.add(year);
    allYears.add(year);
  });

  const months: MonthClimate[] = [];
  buckets.forEach((bucket, i) => {
    if (bucket.tempCount === 0) return;
    months.push({
      month: i + 1,
      tempMeanC: bucket.tempSum / bucket.tempCount,
      tempMaxC: bucket.maxCount > 0 ? bucket.maxSum / bucket.maxCount : bucket.tempSum / bucket.tempCount,
      rainfallMm: bucket.years.size > 0 ? bucket.rainSum / bucket.years.size : 0,
    });
  });

  if (months.length === 0) return null;
  return { years: allYears.size, months };
}

export function getMonth(normals: ClimateNormals, month: number): MonthClimate | null {
  return normals.months.find(m => m.month === month) ?? null;
}

export function wettestMonth(normals: ClimateNormals): MonthClimate | null {
  return normals.months.reduce<MonthClimate | null>(
    (best, m) => (!best || m.rainfallMm > best.rainfallMm ? m : best),
    null
  );
}

export function driestMonth(normals: ClimateNormals): MonthClimate | null {
  return normals.months.reduce<MonthClimate | null>(
    (best, m) => (!best || m.rainfallMm < best.rainfallMm ? m : best),
    null
  );
}

/** Comfortable daily mean, in °C — the middle of this band scores best. */
const IDEAL_MIN_C = 16;
const IDEAL_MAX_C = 26;
/** Monthly rainfall at which a month scores zero on the rain half. */
const SOAKED_MM = 200;

/**
 * Scores each month 0-1 on how pleasant it is to travel in, mixing temperature
 * comfort with dryness. A heuristic, not a fact: it has no idea about
 * hurricane season, altitude, humidity or what you actually enjoy.
 */
export function scoreMonth(month: MonthClimate): number {
  const temp = month.tempMeanC;
  let tempScore: number;
  if (temp >= IDEAL_MIN_C && temp <= IDEAL_MAX_C) {
    tempScore = 1;
  } else {
    const distance = temp < IDEAL_MIN_C ? IDEAL_MIN_C - temp : temp - IDEAL_MAX_C;
    // Falls off over 15°C, so 10° outside the band still scores a third.
    tempScore = Math.max(0, 1 - distance / 15);
  }

  const rainScore = Math.max(0, 1 - month.rainfallMm / SOAKED_MM);

  // Temperature weighted a little higher: a wet warm month usually beats a dry
  // freezing one for most travel.
  return tempScore * 0.6 + rainScore * 0.4;
}

/** Months ordered best-first by `scoreMonth`. */
export function rankMonths(normals: ClimateNormals): MonthClimate[] {
  return [...normals.months].sort((a, b) => scoreMonth(b) - scoreMonth(a));
}

export interface ClimateWarning {
  kind: 'heat' | 'cold' | 'rain';
  message: string;
}

/** Mean daily high at or above this reads as extreme heat. */
const EXTREME_HEAT_C = 35;
/** Mean daily temperature at or below this reads as severe cold. */
const SEVERE_COLD_C = -5;
/**
 * Monthly rainfall at or above this is monsoon-scale. The India Meteorological
 * Department treats ~200mm+ in a month as heavy monsoon rainfall; 250 keeps the
 * warning for months that are unambiguously wet.
 */
const MONSOON_MM = 250;

/** Things worth flagging before travelling somewhere in a given month. */
export function getClimateWarnings(month: MonthClimate): ClimateWarning[] {
  const warnings: ClimateWarning[] = [];

  if (month.tempMaxC >= EXTREME_HEAT_C) {
    warnings.push({
      kind: 'heat',
      message: `Extreme heat — daily highs average ${Math.round(month.tempMaxC)}°C`,
    });
  }
  if (month.tempMeanC <= SEVERE_COLD_C) {
    warnings.push({
      kind: 'cold',
      message: `Severe cold — averages ${Math.round(month.tempMeanC)}°C`,
    });
  }
  if (month.rainfallMm >= MONSOON_MM) {
    warnings.push({
      kind: 'rain',
      message: `Peak rainy season — around ${Math.round(month.rainfallMm)}mm falls this month`,
    });
  }

  return warnings;
}

/** Rough wetness wording for a month's rainfall. */
export function describeRainfall(rainfallMm: number): string {
  if (rainfallMm < 20) return 'mostly dry';
  if (rainfallMm < 60) return 'occasional showers';
  if (rainfallMm < 120) return 'fairly wet';
  if (rainfallMm < MONSOON_MM) return 'wet';
  return 'very wet';
}

/** One-line summary, e.g. "22°C, mostly dry". */
export function describeMonth(month: MonthClimate): string {
  return `${Math.round(month.tempMeanC)}°C, ${describeRainfall(month.rainfallMm)}`;
}
