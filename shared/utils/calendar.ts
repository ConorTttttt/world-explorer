/**
 * Month-grid maths for the date picker.
 *
 * Everything is computed with UTC primitives and formatted straight back to
 * yyyy-mm-dd. Building dates in local time and letting `toISOString` do the
 * formatting would shift the day across the date line for anyone west of UTC —
 * the classic "picked the 5th, saved the 4th" bug.
 */

/** Sunday-first, matching getUTCDay()'s numbering. */
export const WEEKDAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export interface MonthGrid {
  year: number;
  /** 1-12, so it lines up with the yyyy-MM-dd the app stores. */
  month: number;
  /** e.g. "August 2026", in the device's locale. */
  label: string;
  /** Rows of seven; null is padding before the 1st or after the last day. */
  weeks: (number | null)[][];
}

export function daysInMonth(year: number, month: number): number {
  // Day 0 of the following month is the last day of this one.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Weekday the 1st falls on, 0 = Sunday. */
export function firstWeekdayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
}

export function formatISODate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseISODate(
  value: string
): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;

  return { year, month, day };
}

/** Steps `delta` months, rolling the year over as needed. */
export function shiftMonth(
  year: number,
  month: number,
  delta: number
): { year: number; month: number } {
  const zeroBased = month - 1 + delta;
  return {
    year: year + Math.floor(zeroBased / 12),
    // `%` keeps the sign of the dividend in JS, so a negative step needs the
    // extra +12 to land back in 0-11 rather than going negative.
    month: ((zeroBased % 12) + 12) % 12 + 1,
  };
}

export function getMonthGrid(year: number, month: number): MonthGrid {
  const total = daysInMonth(year, month);
  const lead = firstWeekdayOfMonth(year, month);

  const cells: (number | null)[] = [
    ...Array<null>(lead).fill(null),
    ...Array.from({ length: total }, (_, i) => i + 1),
  ];
  // Pad the tail so the final row is a full week.
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  return {
    year,
    month,
    label: new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }),
    weeks,
  };
}

/**
 * Short month names in the device's locale, January first, for the month
 * picker's grid. Built from a fixed year so the labels never depend on which
 * year happens to be on show.
 */
export function getMonthLabels(): string[] {
  return Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(2000, i, 1)).toLocaleDateString(undefined, {
      month: 'short',
      timeZone: 'UTC',
    })
  );
}

/** Full month name in the device's locale, e.g. "August". */
export function getMonthName(month: number): string {
  return new Date(Date.UTC(2000, month - 1, 1)).toLocaleDateString(undefined, {
    month: 'long',
    timeZone: 'UTC',
  });
}

/**
 * Short weekday form for a stored date, e.g. "Mon 3 Jun". No year: it's for
 * lists of consecutive days, where the weekday is what a reader is actually
 * scanning for and the year is already established by the context.
 */
export function formatWeekdayDate(value: string): string {
  const parsed = parseISODate(value);
  if (!parsed) return value;

  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  const weekday = date.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' });
  const dayMonth = date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  return `${weekday} ${dayMonth}`;
}

/** Human-readable form for a stored date, e.g. "5 Aug 2026". */
export function formatDisplayDate(value: string): string {
  const parsed = parseISODate(value);
  if (!parsed) return value;
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).toLocaleDateString(
    undefined,
    { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }
  );
}
