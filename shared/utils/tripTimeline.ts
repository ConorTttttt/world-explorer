import { TripPlace } from '../types';

/** One day of a trip: the stops recorded against a single date, in travel order. */
export interface TripDayGroup {
  /** yyyy-mm-dd, or null for the stops with no date recorded. */
  date: string | null;
  places: TripPlace[];
}

/**
 * Groups a trip's stops into days for the timeline.
 *
 * Dated days come first in calendar order — the stored yyyy-mm-dd strings sort
 * lexicographically in date order, so no parsing is needed. Undated stops
 * collect into a single trailing group, which the screen labels "Unscheduled".
 *
 * Within a day the stops keep their stored order rather than being re-sorted,
 * because that order is the travel order the rest of the app relies on:
 * `transportMode` describes the hop from the previous stop.
 */
export function groupPlacesByDay(places: TripPlace[]): TripDayGroup[] {
  const byDate = new Map<string, TripPlace[]>();
  const undated: TripPlace[] = [];

  places.forEach(place => {
    const date = place.date?.trim();
    if (!date) {
      undated.push(place);
      return;
    }
    const existing = byDate.get(date);
    if (existing) existing.push(place);
    else byDate.set(date, [place]);
  });

  const groups: TripDayGroup[] = [...byDate.keys()]
    .sort((a, b) => a.localeCompare(b))
    .map(date => ({ date, places: byDate.get(date)! }));

  if (undated.length > 0) groups.push({ date: null, places: undated });

  return groups;
}
