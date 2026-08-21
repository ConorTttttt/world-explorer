import { TransportMode, Trip, TripPlace } from '../types';
import { getFlagUrlForCountryCode } from './flags';
import { getTransportMeta } from './transport';
import { transportEmoji } from './tripPath';
import { getTripStatus, todayString } from './tripStatus';

/**
 * The breakdown behind a trip's Stats tab: how long it ran, which countries and
 * cities it touched, and how it got between them.
 *
 * Everything here is derived on demand from the trip's stops rather than stored
 * alongside them — editing a stop's date has to move the numbers, and a cached
 * copy would be one more thing to keep in step.
 */

const MS_PER_DAY = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Midnight UTC for a yyyy-mm-dd string, or null if it isn't one.
 *
 * UTC on purpose, matching getTripStats: a local-time difference can come out
 * at 23 or 25 hours across a daylight-saving boundary, which rounds to the
 * wrong number of days.
 */
function toUtcMs(date: string | null | undefined): number | null {
  const match = date ? DATE_RE.exec(date.trim()) : null;
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export interface CountryStat {
  /** Our internal country code (ADM0_A3), as stored on the stop. */
  code: string;
  name: string;
  /** flagcdn URL, or null for the few countries with no ISO 3166-1 code. */
  flagUrl: string | null;
  /** Days allocated to this country, or null when none of its stops are dated. */
  days: number | null;
}

export interface CityStat {
  label: string;
  countryName: string;
  /** yyyy-mm-dd, or null when the stop was never dated. */
  date: string | null;
  /** Days spent at this stop, or null when it was never dated. */
  days: number | null;
}

export interface TransportStat {
  mode: TransportMode;
  label: string;
  emoji: string;
  /** Legs arrived at by this mode. */
  count: number;
}

export interface TripStatsDetail {
  /** The three headline figures, in the order the grid shows them. */
  overview: { days: number; countries: number; cities: number };
  countries: CountryStat[];
  /**
   * Total days handed out across `countries`. The denominator for the country
   * bars, rather than `overview.days`: days are allocated from the first dated
   * stop onwards, so a trip whose startDate precedes its first stop has fewer
   * allocated days than calendar days, and dividing by the latter would leave
   * the bars quietly failing to fill.
   */
  allocatedDays: number;
  cities: CityStat[];
  transport: TransportStat[];
  /** Legs with any transport mode recorded — the denominator for its bars. */
  totalLegs: number;
}

/**
 * Trip length in days, counted inclusively: the 1st to the 3rd is three days.
 * A trip still running with no end date is counted up to today. Anything the
 * dates can't answer is 0 rather than null — the overview grid always shows a
 * number, and "0 days" is the honest reading of a trip with no dates on it.
 */
function getOverviewDays(trip: Trip, today: string): number {
  const start = toUtcMs(trip.startDate);
  if (start === null) return 0;

  const end = toUtcMs(trip.endDate);
  if (end !== null) return end < start ? 0 : Math.round((end - start) / MS_PER_DAY) + 1;

  // No end date. Only a trip that's actually under way has run for a knowable
  // length; one that merely started in the past has no end to measure to.
  if (getTripStatus(trip, today) !== 'active') return 0;
  const now = toUtcMs(today);
  if (now === null || now < start) return 0;
  return Math.round((now - start) / MS_PER_DAY) + 1;
}

/**
 * Guards the day-by-day walk below. A trip spanning more than a decade is a
 * mistyped year rather than a real itinerary, and without a ceiling one bad
 * digit spins the loop for millions of iterations during a render.
 */
const MAX_ALLOCATED_DAYS = 3660;

/**
 * Days spent at each dated stop, keyed by its index in `trip.places`.
 *
 * A stop's span runs from its arrival date up to an explicit leave date, or
 * otherwise to the day before the next dated stop's arrival — the same rule
 * getTripSpine uses to size the timeline's day ranges, so the two views of a
 * trip never disagree. The last dated stop runs to the trip's end date, or to
 * today for one still under way. Spans are disjoint by construction, so
 * summing them per country can't double-count a day, and a stop the traveller
 * left early doesn't go on donating its empty days to the country they left.
 */
function allocateDaysByStop(trip: Trip, today: string): Map<number, number> {
  const dated = trip.places
    .map((place, index) => ({ place, index, ms: toUtcMs(place.date) }))
    .filter(
      (entry): entry is { place: TripPlace; index: number; ms: number } => entry.ms !== null
    )
    .sort((a, b) => a.ms - b.ms);

  const out = new Map<number, number>();
  if (dated.length === 0) return out;

  const tripEndMs = toUtcMs(trip.endDate);
  const isActive = getTripStatus(trip, today) === 'active';
  const todayMs = toUtcMs(today);

  dated.forEach((entry, i) => {
    const next = dated[i + 1];
    const leave = entry.place.leaveDate?.trim();
    const leaveMs = leave && DATE_RE.test(leave) ? toUtcMs(leave) : null;

    let toMs: number;
    if (leaveMs !== null && leaveMs >= entry.ms) {
      toMs = leaveMs;
    } else if (next) {
      toMs = next.ms - MS_PER_DAY;
      // Two stops dated the same day: the earlier one doesn't get a negative span.
      if (toMs < entry.ms) toMs = entry.ms;
    } else if (tripEndMs !== null && tripEndMs >= entry.ms) {
      toMs = tripEndMs;
    } else if (isActive && todayMs !== null && todayMs >= entry.ms) {
      toMs = todayMs;
    } else {
      toMs = entry.ms;
    }

    toMs = Math.min(toMs, entry.ms + MAX_ALLOCATED_DAYS * MS_PER_DAY);
    out.set(entry.index, Math.round((toMs - entry.ms) / MS_PER_DAY) + 1);
  });

  return out;
}

/** Days per country: each dated stop's span, credited to its own country. */
function allocateDaysByCountry(trip: Trip, daysByStop: Map<number, number>): Map<string, number> {
  const out = new Map<string, number>();
  daysByStop.forEach((days, index) => {
    const code = trip.places[index]?.countryCode;
    if (code) out.set(code, (out.get(code) ?? 0) + days);
  });
  return out;
}

/** Sorts undated entries after dated ones, keeping travel order within each. */
function byDateThenOrder(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  // Stored yyyy-mm-dd sorts lexicographically in date order, so no parsing.
  return a < b ? -1 : 1;
}

export function getTripStatsDetail(
  trip: Trip,
  today: string = todayString()
): TripStatsDetail {
  const daysByStop = allocateDaysByStop(trip, today);
  const daysByCountry = allocateDaysByCountry(trip, daysByStop);

  // One entry per country, carrying the earliest date seen there so the list
  // can run in the order the trip reaches them.
  const countryOrder: string[] = [];
  const countryNames = new Map<string, string>();
  const firstDate = new Map<string, string | null>();
  let cityCount = 0;

  trip.places.forEach(place => {
    if (place.type === 'city') cityCount++;

    const code = place.countryCode;
    if (!code) return;

    if (!countryNames.has(code)) {
      countryOrder.push(code);
      countryNames.set(code, place.countryName || code);
      firstDate.set(code, null);
    }

    const date = place.date?.trim() || null;
    if (date) {
      const seen = firstDate.get(code) ?? null;
      if (!seen || date < seen) firstDate.set(code, date);
    }
  });

  const countries: CountryStat[] = countryOrder
    .map(code => ({
      code,
      name: countryNames.get(code) ?? code,
      flagUrl: getFlagUrlForCountryCode(code, 'w40'),
      days: daysByCountry.get(code) ?? null,
    }))
    .sort((a, b) => {
      const byDate = byDateThenOrder(firstDate.get(a.code) ?? null, firstDate.get(b.code) ?? null);
      if (byDate !== 0) return byDate;
      // Same first date (or both undated) — fall back to travel order.
      return countryOrder.indexOf(a.code) - countryOrder.indexOf(b.code);
    });

  const cities: CityStat[] = trip.places
    .map((place, index) => ({ place, index }))
    .filter(entry => entry.place.type === 'city')
    .map(({ place, index }) => ({
      label: place.label,
      countryName: place.countryName,
      date: place.date?.trim() || null,
      days: daysByStop.get(index) ?? null,
    }))
    .sort((a, b) => byDateThenOrder(a.date, b.date));

  const transportCounts = new Map<TransportMode, number>();
  let totalLegs = 0;
  trip.places.forEach(place => {
    const mode = place.transportMode;
    if (!mode) return;
    transportCounts.set(mode, (transportCounts.get(mode) ?? 0) + 1);
    totalLegs++;
  });

  const transport: TransportStat[] = [...transportCounts.entries()]
    .map(([mode, count]) => ({
      mode,
      label: getTransportMeta(mode).label,
      emoji: transportEmoji(mode),
      count,
    }))
    .sort((a, b) => b.count - a.count);

  let allocatedDays = 0;
  daysByCountry.forEach(days => {
    allocatedDays += days;
  });

  return {
    overview: {
      days: getOverviewDays(trip, today),
      countries: countryOrder.length,
      cities: cityCount,
    },
    countries,
    allocatedDays,
    cities,
    transport,
    totalLegs,
  };
}
