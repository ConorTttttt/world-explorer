import { Trip, TripPlace } from '../types';
import { getFlagUrlForCountryCode } from './flags';

/**
 * The trip timeline as the detail screen draws it: one continuous run of stops
 * in travel order, cut into country sections that become sticky dividers.
 *
 * Sections are runs of *consecutive* stops in the same country, not one section
 * per country. A trip that crosses back — Thailand, Vietnam, Thailand — gets
 * three sections, because merging the two Thai stretches would need the stops
 * reordered and the story the timeline tells is chronological.
 */

const MS_PER_DAY = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function toUtcMs(date: string | null | undefined): number | null {
  const match = date ? DATE_RE.exec(date.trim()) : null;
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function fromUtcMs(ms: number): string {
  const date = new Date(ms);
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

function addDays(date: string, delta: number): string {
  const ms = toUtcMs(date);
  return ms === null ? date : fromUtcMs(ms + delta * MS_PER_DAY);
}

function daysBetween(from: string, to: string): number {
  const a = toUtcMs(from);
  const b = toUtcMs(to);
  if (a === null || b === null) return 0;
  return Math.round((b - a) / MS_PER_DAY);
}

export interface SpineStop {
  place: TripPlace;
  /** Position in `trip.places`, so edits can be written back to the right stop. */
  index: number;
  /**
   * 1-based position within the undated run, for stops with no date to show.
   * Null once the stop has dates, where the day span says it better.
   */
  ordinal: number | null;
  /** Day numbers relative to the trip's first day, inclusive. Null when undated. */
  dayFrom: number | null;
  dayTo: number | null;
  /** yyyy-mm-dd span this stop covers. Null when undated. */
  dateFrom: string | null;
  dateTo: string | null;
  /** True for the first stop of the whole trip, which has no line above it. */
  isFirst: boolean;
}

export interface SpineSection {
  /** Stable across renders, and unique even when a country is visited twice. */
  key: string;
  countryCode: string;
  countryName: string;
  flagUrl: string | null;
  stops: SpineStop[];
  /**
   * True on the first section made of undated stops. The screen puts its
   * "Itinerary overview" divider above this one.
   */
  startsUndated: boolean;
}

/**
 * Travel order: dated stops by date, then the undated ones in the order they
 * were added. Matches groupPlacesByDay, so the timeline, the hero's route line
 * and the stats all walk the trip the same way.
 */
function orderedIndexes(places: TripPlace[]): number[] {
  const dated: { index: number; date: string }[] = [];
  const undated: number[] = [];

  places.forEach((place, index) => {
    const date = place.date?.trim();
    if (date && DATE_RE.test(date)) dated.push({ index, date });
    else undated.push(index);
  });

  // Stored yyyy-mm-dd sorts lexicographically in date order. Ties keep their
  // stored order, which is the order the stops were travelled in that day.
  dated.sort((a, b) => (a.date === b.date ? a.index - b.index : a.date < b.date ? -1 : 1));

  return [...dated.map(entry => entry.index), ...undated];
}

/**
 * The span a dated stop covers: from its own date up to the day before the next
 * one, so consecutive stops tile the trip instead of every stop claiming a
 * single day. The last stop runs to the trip's end date when there is one.
 */
function datedSpans(
  places: TripPlace[],
  order: number[],
  endDate: string
): Map<number, { from: string; to: string }> {
  const dates = order
    .map(index => ({ index, date: places[index].date?.trim() ?? '' }))
    .filter(entry => DATE_RE.test(entry.date));

  const spans = new Map<number, { from: string; to: string }>();
  const tripEnd = toUtcMs(endDate);

  dates.forEach((entry, i) => {
    const next = dates[i + 1];
    let to: string;

    // An explicit leave date wins over the inferred one, as long as it's a
    // real date on or after arrival — a stray earlier date would draw the
    // stop with a negative span.
    const leave = places[entry.index].leaveDate?.trim();
    const leaveMs = leave && DATE_RE.test(leave) ? toUtcMs(leave) : null;

    if (leaveMs !== null && leaveMs! >= toUtcMs(entry.date)!) {
      to = leave!;
    } else if (next) {
      to = addDays(next.date, -1);
      // Two stops on the same day: the earlier one doesn't get a negative span.
      if (toUtcMs(to)! < toUtcMs(entry.date)!) to = entry.date;
    } else {
      to = tripEnd !== null && tripEnd >= toUtcMs(entry.date)! ? endDate : entry.date;
    }

    spans.set(entry.index, { from: entry.date, to });
  });

  return spans;
}

export function getTripSpine(trip: Trip): SpineSection[] {
  const order = orderedIndexes(trip.places);
  if (order.length === 0) return [];

  const spans = datedSpans(trip.places, order, trip.endDate);

  // Day 1 is the trip's start date when it has one, otherwise the first stop
  // that carries a date — a trip can be dated stop by stop without ever having
  // the range filled in on the trip itself. Whichever of the two comes first
  // wins, so a stop dated before the trip's own start still reads as Day 1
  // rather than counting backwards into negative days.
  const firstSpan = order.map(i => spans.get(i)).find(Boolean);
  const startMs = toUtcMs(trip.startDate);
  const firstStopMs = toUtcMs(firstSpan?.from ?? null);
  const base =
    startMs !== null && (firstStopMs === null || startMs <= firstStopMs)
      ? trip.startDate
      : firstSpan?.from ?? '';

  const sections: SpineSection[] = [];
  let undatedOrdinal = 0;
  let seenUndated = false;

  order.forEach((index, position) => {
    const place = trip.places[index];
    const span = spans.get(index) ?? null;
    const isUndated = span === null;

    if (isUndated) undatedOrdinal++;

    const stop: SpineStop = {
      place,
      index,
      ordinal: isUndated ? undatedOrdinal : null,
      dayFrom: span && base ? daysBetween(base, span.from) + 1 : null,
      dayTo: span && base ? daysBetween(base, span.to) + 1 : null,
      dateFrom: span?.from ?? null,
      dateTo: span?.to ?? null,
      isFirst: position === 0,
    };

    const code = place.countryCode || '';
    const last = sections[sections.length - 1];
    // A new section on a change of country, and always where the dated stops
    // give way to the undated ones, so the overview divider lands on a break.
    const startsRun = isUndated && !seenUndated;
    const sameRun = last && last.countryCode === code && !startsRun;

    if (sameRun) {
      last.stops.push(stop);
    } else {
      sections.push({
        key: `${code || 'none'}-${index}`,
        countryCode: code,
        countryName: place.countryName || place.label || 'Elsewhere',
        flagUrl: code ? getFlagUrlForCountryCode(code, 'w80') : null,
        stops: [stop],
        startsUndated: startsRun,
      });
    }

    if (isUndated) seenUndated = true;
  });

  return sections;
}

/** "1 Oct" / "1 Oct 2025" when the year isn't the one already on show. */
function formatDay(date: string, withYear: boolean): string {
  const ms = toUtcMs(date);
  if (ms === null) return date;
  return new Date(ms).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}

/** "1 Oct – 3 Oct", or just "1 Oct" when the stop is a single day. */
export function formatStopDates(from: string, to: string): string {
  const spansYears = from.slice(0, 4) !== to.slice(0, 4);
  if (from === to) return formatDay(from, true);
  return `${formatDay(from, spansYears)} – ${formatDay(to, true)}`;
}

/** "Day 3" for a single day, "Day 1–3" for a stay. */
export function formatStopDays(from: number, to: number): string {
  return from === to ? `Day ${from}` : `Day ${from}–${to}`;
}

/**
 * Where a new stop's arrival calendar should open. New stops are always
 * appended, so it's the last stop's leave date (or its arrival date, lacking
 * one) — same as `previousStopEnd` elsewhere. The very first stop has no
 * previous one to go by, so it falls back to the trip's own start date
 * instead of leaving the calendar to open on today's month.
 */
export function getNextStopDefaultDate(places: TripPlace[], startDate: string): string | undefined {
  const last = places[places.length - 1];
  if (last) return last.leaveDate?.trim() || last.date?.trim() || undefined;
  return startDate.trim() || undefined;
}
