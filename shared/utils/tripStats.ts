import { TransportMode, Trip } from '../types';

export interface TripStats {
  /** Length of the trip in days, or null when the dates can't give one. */
  dayCount: number | null;
  /** Distinct country codes across every stop. */
  countryCount: number;
  /** Stops recorded as a city. */
  cityCount: number;
  /** Contacts tagged on the trip. */
  peopleCount: number;
  /** Photos attached across every stop. */
  photoCount: number;
  /** Transport mode used for the most arrivals, or null if none were recorded. */
  topTransport: TransportMode | null;
}

/**
 * Midnight UTC for a yyyy-mm-dd string, or null if it isn't one.
 *
 * UTC on purpose: a local-time difference can come out at 23 or 25 hours across
 * a daylight-saving boundary, which rounds to the wrong number of days.
 */
function toUtcMs(date: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

const MS_PER_DAY = 86_400_000;

/**
 * Trip length in days, counted inclusively: the 1st to the 3rd is three days,
 * and a trip that starts and ends on the same date is one day rather than zero.
 * Null when either date is missing or the range runs backwards.
 */
function getDayCount(startDate: string, endDate: string): number | null {
  const start = toUtcMs(startDate);
  const end = toUtcMs(endDate);
  if (start === null || end === null || end < start) return null;
  return Math.round((end - start) / MS_PER_DAY) + 1;
}

/** Summary figures for a trip's stats row. */
export function getTripStats(trip: Trip): TripStats {
  const countries = new Set<string>();
  let cityCount = 0;
  let photoCount = 0;
  const transportCounts = new Map<TransportMode, number>();

  trip.places.forEach(place => {
    if (place.countryCode) countries.add(place.countryCode);
    if (place.type === 'city') cityCount++;
    photoCount += place.photos?.length ?? 0;
    if (place.transportMode) {
      transportCounts.set(
        place.transportMode,
        (transportCounts.get(place.transportMode) ?? 0) + 1
      );
    }
  });

  // Map preserves insertion order, so a tie keeps whichever mode was met first
  // travelling through the trip rather than picking arbitrarily.
  let topTransport: TransportMode | null = null;
  let topCount = 0;
  for (const [mode, count] of transportCounts) {
    if (count > topCount) {
      topCount = count;
      topTransport = mode;
    }
  }

  return {
    dayCount: getDayCount(trip.startDate, trip.endDate),
    countryCount: countries.size,
    cityCount,
    peopleCount: trip.personIds.length,
    photoCount,
    topTransport,
  };
}

export interface CountryPhoto {
  uri: string;
  tripId: string;
  tripName: string;
  /** The stop the photo was attached to, e.g. "Lisbon". */
  placeLabel: string;
}

/**
 * Every photo taken at a stop in one country, across all trips, in trip order.
 *
 * Matches on the stored country code rather than the name: places carry the same
 * ADM0_A3 code the globe and analytics grid use, so a country whose name differs
 * between datasets still lines up.
 */
export function getCountryPhotos(trips: Trip[], countryCode: string): CountryPhoto[] {
  if (!countryCode) return [];

  const out: CountryPhoto[] = [];
  trips.forEach(trip => {
    trip.places.forEach(place => {
      if (place.countryCode !== countryCode) return;
      place.photos?.forEach(uri => {
        out.push({ uri, tripId: trip.id, tripName: trip.name, placeLabel: place.label });
      });
    });
  });
  return out;
}

/** Every photo attached to the trip, in travel order. */
export function getTripPhotos(trip: Trip): string[] {
  const photos: string[] = [];
  trip.places.forEach(place => {
    place.photos?.forEach(uri => photos.push(uri));
  });
  return photos;
}

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Which photo leads a trip's card.
 *
 * A pinned `coverPhotoUri` wins, but only while that photo is still attached to
 * the trip — deleting it from the journal deletes the file, so a stale pin would
 * render a broken image rather than falling back.
 *
 * Otherwise one of the trip's photos is chosen from `seed`. Seeded rather than
 * random per call: the same trip must resolve to the same photo for every
 * render of a screen, or the grid would flicker on each keystroke. Passing a
 * fresh seed (a new app load, a new day) rotates the choice.
 */
export function pickTripCover(trip: Trip, seed: number): string | null {
  const photos = getTripPhotos(trip);
  if (trip.coverPhotoUri && photos.includes(trip.coverPhotoUri)) {
    return trip.coverPhotoUri;
  }
  if (photos.length === 0) return null;
  // Parens matter: `%` binds tighter than `>>>`, so without them this indexes
  // with the raw hash and comes back undefined.
  return photos[((hashString(trip.id) ^ seed) >>> 0) % photos.length];
}
