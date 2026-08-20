import { CountryData, GeoFeature, HomeLocation, Person, Trip, TripPlace } from '../types';

// The 7 standard continents (excludes the tiny "Seven seas (open ocean)" bucket
// used by Natural Earth for French Southern Territories, which isn't a real continent)
const STANDARD_CONTINENTS = [
  'Africa',
  'Asia',
  'Europe',
  'North America',
  'South America',
  'Oceania',
  'Antarctica',
];

export interface ContinentStat {
  continent: string;
  total: number;
  visited: number;
  want: number;
}

export function getContinentBreakdown(features: GeoFeature[], countryData: CountryData): ContinentStat[] {
  const map = new Map<string, ContinentStat>();

  features.forEach(f => {
    const continent = f.properties.CONTINENT;
    if (!STANDARD_CONTINENTS.includes(continent)) return;

    const code = f.properties.ADM0_A3 || f.properties.ISO_A3 || f.properties.ADMIN;
    const status = countryData[code] ?? 'none';

    if (!map.has(continent)) {
      map.set(continent, { continent, total: 0, visited: 0, want: 0 });
    }
    const entry = map.get(continent)!;
    entry.total++;
    if (status === 'visited') entry.visited++;
    if (status === 'want') entry.want++;
  });

  // Sort by continent order for a stable, sensible display
  return STANDARD_CONTINENTS
    .map(c => map.get(c))
    .filter((c): c is ContinentStat => !!c && c.total > 0);
}

export function getContinentsVisitedCount(breakdown: ContinentStat[]): number {
  return breakdown.filter(c => c.visited > 0).length;
}

export interface PeopleCountryStat {
  countryName: string;
  count: number;
}

export function getCountriesMetPeopleFrom(people: Person[]): PeopleCountryStat[] {
  const map = new Map<string, PeopleCountryStat>();
  people.forEach(p => {
    if (!p.countryName) return;
    if (!map.has(p.countryCode)) {
      map.set(p.countryCode, { countryName: p.countryName, count: 0 });
    }
    map.get(p.countryCode)!.count++;
  });
  return Array.from(map.values()).sort((a, b) => b.count - a.count);
}

const EARTH_RADIUS_KM = 6371;

export interface FurthestHomeDistance {
  distanceKm: number;
  place: TripPlace;
  tripName: string;
}

/**
 * Finds the most distant recorded stop on the Earth's surface. Great-circle
 * distance is used rather than a map straight line, so it stays meaningful for
 * trips that cross an ocean or the antimeridian.
 */
export function getFurthestDistanceFromHome(
  homeLocation: HomeLocation | null | undefined,
  trips: Trip[]
): FurthestHomeDistance | null {
  if (!homeLocation) return null;

  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  let furthest: FurthestHomeDistance | null = null;

  trips.forEach(trip => {
    trip.places.forEach(place => {
      if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) return;

      const latDifference = toRadians(place.lat - homeLocation.lat);
      const lngDifference = toRadians(place.lng - homeLocation.lng);
      const a = Math.sin(latDifference / 2) ** 2 +
        Math.cos(toRadians(homeLocation.lat)) * Math.cos(toRadians(place.lat)) *
        Math.sin(lngDifference / 2) ** 2;
      const distanceKm = EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

      if (!furthest || distanceKm > furthest.distanceKm) {
        furthest = { distanceKm, place, tripName: trip.name };
      }
    });
  });

  return furthest;
}
