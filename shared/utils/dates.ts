/**
 * True when `s` is a real calendar date in the yyyy-mm-dd form used throughout
 * storage. Checks the round trip too, so "2025-02-31" is rejected rather than
 * silently rolling over into March the way `new Date()` would.
 */
export function isValidDateString(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

const MS_PER_DAY = 86_400_000;

/**
 * Whole days from `today` to `date`, both yyyy-mm-dd. Negative once the date has
 * passed, null if either string isn't a real date.
 *
 * Both sides are parsed as UTC midnight, so the difference is always an exact
 * multiple of a day — parsing one as local time would land on 23- or 25-hour
 * gaps across a DST boundary and round the wrong way.
 */
export function daysUntil(date: string, today: string): number | null {
  if (!isValidDateString(date) || !isValidDateString(today)) return null;
  return Math.round(
    (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / MS_PER_DAY
  );
}
