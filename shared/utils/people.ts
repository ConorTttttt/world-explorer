import { Trip, TripPlace } from '../types';

/**
 * Returns the unique set of places (countries/cities) visited alongside a
 * given contact, derived from every trip that lists them as a companion.
 * Nothing is stored directly on the person — it's always recomputed from
 * the trips data, so it can never drift out of sync.
 *
 * A stop's own personIds wins when set, so a contact only met in one city of
 * a multi-city trip doesn't show every other stop too. A stop without its own
 * personIds (trips saved before per-stop tagging existed, or ones nobody has
 * narrowed down yet) falls back to the trip's full roster.
 */
/**
 * The trip's companion list widened to include anyone tagged at an individual
 * stop. Being at one city of a trip means you were on the trip, so the trip's
 * own roster has to contain every stop's people — otherwise a stop would show
 * "With Alice" while Alice is missing from "Who came along".
 *
 * Order is preserved and the original array is returned untouched when there's
 * nothing to add, so this is safe to call on every save.
 */
export function unionStopCompanions(personIds: string[], places: TripPlace[]): string[] {
  const missing: string[] = [];

  places.forEach(place => {
    place.personIds?.forEach(id => {
      if (!personIds.includes(id) && !missing.includes(id)) missing.push(id);
    });
  });

  return missing.length === 0 ? personIds : [...personIds, ...missing];
}

/**
 * Drops a contact from the trip roster and from every stop that tagged them.
 * The inverse of unionStopCompanions: removing someone from the trip has to
 * remove them from its stops, or the next save would just re-add them.
 */
export function removeCompanion(
  personIds: string[],
  places: TripPlace[],
  personId: string
): { personIds: string[]; places: TripPlace[] } {
  return {
    personIds: personIds.filter(id => id !== personId),
    places: places.map(place =>
      place.personIds?.includes(personId)
        ? { ...place, personIds: place.personIds.filter(id => id !== personId) }
        : place
    ),
  };
}

export interface SharedCountry {
  /** '' for a place saved without one; the name is still the display label. */
  countryCode: string;
  countryName: string;
  /** Cities in this country visited together, first seen first. */
  cities: string[];
}

/**
 * Shared places folded into one row per country, with the cities you were both
 * in hanging off it. Six Japanese cities read as "Japan 6" rather than as six
 * chips that bury every other country you shared — the country is the unit
 * people think in, and the cities are the detail behind it.
 *
 * A country-type place contributes the country but no city, so a trip only ever
 * tagged at country level shows with no count and nothing to expand.
 */
export function groupSharedPlacesByCountry(places: TripPlace[]): SharedCountry[] {
  const byCountry = new Map<string, SharedCountry>();

  places.forEach(place => {
    // A country-type place carries its name in `label`; older ones may not
    // have `countryName` filled in at all.
    const name = place.countryName || (place.type === 'country' ? place.label : '');
    // Keyed by code where there is one, so two spellings of the same country
    // don't split into two rows.
    const key = place.countryCode || name.toLowerCase();
    if (!key) return;

    let entry = byCountry.get(key);
    if (!entry) {
      entry = { countryCode: place.countryCode, countryName: name, cities: [] };
      byCountry.set(key, entry);
    }

    if (place.type === 'city' && !entry.cities.includes(place.label)) {
      entry.cities.push(place.label);
    }
  });

  // Most cities first: the countries you really travelled together lead, which
  // is what matters where the list is capped.
  return [...byCountry.values()].sort(
    (a, b) => b.cities.length - a.cities.length || a.countryName.localeCompare(b.countryName)
  );
}

export function getSharedPlacesWithPerson(personId: string, trips: Trip[]): TripPlace[] {
  const places: TripPlace[] = [];
  const seen = new Set<string>();

  trips.forEach(trip => {
    const onWholeTrip = trip.personIds.includes(personId);
    trip.places.forEach(p => {
      const present = p.personIds ? p.personIds.includes(personId) : onWholeTrip;
      if (!present) return;
      const key = `${p.type}::${p.label}`;
      if (!seen.has(key)) {
        seen.add(key);
        places.push(p);
      }
    });
  });

  return places;
}
