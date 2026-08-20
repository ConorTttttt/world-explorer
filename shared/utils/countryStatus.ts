import { CountryData, CountryStatus, Trip } from '../types';
import { getTripStatus, todayString } from './tripStatus';

/**
 * Country statuses implied by the trips list: somewhere you've finished a trip
 * to counts as visited, somewhere you've only planned one counts as want.
 *
 * A trip that's under way counts as visited too — you're standing in the place,
 * so "want to go" would be wrong.
 */
export function deriveCountryStatusFromTrips(
  trips: Trip[],
  today: string = todayString()
): CountryData {
  const derived: CountryData = {};

  trips.forEach(trip => {
    const implied: CountryStatus =
      getTripStatus(trip, today) === 'planned' ? 'want' : 'visited';

    trip.places.forEach(place => {
      if (!place.countryCode) return;
      // Visited outranks want: one finished trip settles it, no matter how many
      // other trips there are still planned.
      if (implied === 'visited' || !derived[place.countryCode]) {
        derived[place.countryCode] = implied;
      }
    });
  });

  return derived;
}

/**
 * What the map and analytics should actually show: statuses implied by trips,
 * with anything set by hand layered on top.
 *
 * Stored values win outright — including an explicit "not visited", so a
 * country can still be cleared even while a trip passes through it. Deriving
 * rather than writing into storage keeps this in step with the trips: deleting
 * a trip, or moving it back to planned, updates the map by itself.
 */
export function mergeCountryStatus(
  stored: CountryData,
  trips: Trip[],
  today: string = todayString()
): CountryData {
  return { ...deriveCountryStatusFromTrips(trips, today), ...stored };
}
