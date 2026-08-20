import { Trip, TripStatus } from '../types';

export const TRIP_STATUS_LABELS: Record<TripStatus, string> = {
  planned: 'Planned',
  active: 'Active',
  completed: 'Completed',
};

/**
 * Today as yyyy-mm-dd in the device's own timezone.
 *
 * Trip dates are stored as bare yyyy-mm-dd strings with no time or zone, so
 * comparisons stay in that same form: those strings sort lexicographically in
 * date order, which makes `<` and `>` exact. Going through `new Date(d)` would
 * parse the stored date as UTC midnight and compare it against a local instant,
 * putting the boundary hours off by up to a day either side of the date line.
 */
export function todayString(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Status implied by a trip's dates: upcoming start is planned, today falling
 * inside the range is active, a passed end is completed.
 *
 * Either date may be empty. A trip with only one of them is treated as lasting
 * that single day, so an undated-end trip that started last week reads as
 * completed rather than running forever. A trip with no dates at all has
 * nothing to derive from and is reported as planned — override it on the card
 * if it was actually a past trip.
 */
export function deriveTripStatus(
  startDate: string,
  endDate: string,
  today: string = todayString()
): TripStatus {
  const start = startDate || endDate;
  const end = endDate || startDate;

  if (!start) return 'planned';
  if (today < start) return 'planned';
  if (today > end) return 'completed';
  return 'active';
}

/** A trip's effective status: the manual override when set, the dates otherwise. */
export function getTripStatus(trip: Trip, today: string = todayString()): TripStatus {
  return trip.status ?? deriveTripStatus(trip.startDate, trip.endDate, today);
}

/**
 * The subset of colour tokens a status badge needs. Declared structurally
 * rather than importing ColorTokens so this folder stays free of app-level
 * imports — ColorTokens satisfies it as-is.
 */
export interface TripStatusColorTokens {
  want: string;
  wantTint: string;
  visited: string;
  visitedTint: string;
  textMuted: string;
  wash: string;
}

/**
 * Badge colours per status: amber for planned (the same token the "want to go"
 * state uses), green for active, slate for completed — textMuted is the slate,
 * over the neutral wash. Shared so the list card and the detail sheet can't
 * drift apart.
 */
export function tripStatusPalette(
  status: TripStatus,
  colors: TripStatusColorTokens
): { fg: string; bg: string } {
  if (status === 'planned') return { fg: colors.want, bg: colors.wantTint };
  if (status === 'active') return { fg: colors.visited, bg: colors.visitedTint };
  return { fg: colors.textMuted, bg: colors.wash };
}
