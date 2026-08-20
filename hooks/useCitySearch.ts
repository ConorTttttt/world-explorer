import { useEffect, useMemo, useState } from 'react';
import { searchCitiesGlobal, searchCitiesInCountry } from '../shared/data/cities';
import { CityEntry } from '../shared/types';
import { getNominatimCached, nominatimResultToCityEntry } from '../shared/utils/nominatim';

export interface CitySearchResult {
  city: CityEntry;
  source: 'bundled' | 'nominatim' | 'custom';
}

export interface UseCitySearchOptions {
  /** Restrict to one country. Omit to search the world. */
  countryCode?: string;
  minQueryLength?: number;
  debounceMs?: number;
  maxBundledResults?: number;
  /** Ask Nominatim only when the bundled data returned fewer than this. */
  nominatimFallbackThreshold?: number;
}

interface CitySearchState {
  results: CitySearchResult[];
  isLoadingNominatim: boolean;
}

/** Shared empty result, so clearing state twice doesn't re-render. */
const NO_RESULTS: CitySearchResult[] = [];

/**
 * City search over the bundled dataset, topped up from Nominatim.
 *
 * The bundled half is synchronous and always runs, so typing never waits on the
 * network. Nominatim is only asked when the local data came up short — a search
 * that already found three cities doesn't need OpenStreetMap's opinion, and not
 * asking keeps us well inside their usage policy.
 *
 * Fetched places are appended below the bundled ones rather than mixed in:
 * they carry no population, so there's nothing honest to rank them by.
 */
export function useCitySearch(
  query: string,
  options: UseCitySearchOptions = {}
): CitySearchState {
  const {
    countryCode,
    minQueryLength = 2,
    debounceMs = 300,
    maxBundledResults = 10,
    nominatimFallbackThreshold = 3,
  } = options;

  const trimmed = query.trim();

  const bundled = useMemo<CitySearchResult[]>(() => {
    if (trimmed.length < minQueryLength) return [];

    const cities = countryCode
      ? searchCitiesInCountry(countryCode, trimmed)
      : searchCitiesGlobal(trimmed);

    return cities.slice(0, maxBundledResults).map(city => ({ city, source: 'bundled' as const }));
  }, [trimmed, minQueryLength, countryCode, maxBundledResults]);

  const [nominatim, setNominatim] = useState<CitySearchResult[]>(NO_RESULTS);
  const [isLoadingNominatim, setIsLoadingNominatim] = useState(false);

  const needsFallback =
    trimmed.length >= minQueryLength && bundled.length < nominatimFallbackThreshold;

  useEffect(() => {
    if (!needsFallback) {
      setNominatim(NO_RESULTS);
      setIsLoadingNominatim(false);
      return;
    }

    // Dropped immediately rather than when the next response lands — otherwise
    // the previous query's places sit under the new query's bundled ones for as
    // long as the fetch takes.
    setNominatim(NO_RESULTS);
    setIsLoadingNominatim(true);

    // Guards the two ways a request goes stale: unmount, and the query moving
    // on while a slower response is still in flight.
    let cancelled = false;

    const timer = setTimeout(async () => {
      let extra: CitySearchResult[] = NO_RESULTS;

      try {
        const results = await getNominatimCached(trimmed);

        // A place already offered from bundled data shouldn't appear twice
        // under a different source.
        const seen = new Set(
          bundled.map(r => `${r.city.countryCode}::${r.city.name.toLowerCase()}`)
        );

        const mapped: CitySearchResult[] = [];
        for (const result of results) {
          const city = nominatimResultToCityEntry(result);
          const key = `${city.countryCode}::${city.name.toLowerCase()}`;
          if (seen.has(key)) continue;
          seen.add(key);
          mapped.push({ city, source: 'nominatim' });
        }
        extra = mapped;
      } catch {
        // getNominatimCached already swallows its own failures; this is only
        // here so an unexpected one can't leave the spinner running forever.
      }

      if (cancelled) return;
      setNominatim(extra);
      setIsLoadingNominatim(false);
    }, debounceMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [needsFallback, trimmed, debounceMs, bundled]);

  return useMemo(
    () => ({
      results: needsFallback ? [...bundled, ...nominatim] : bundled,
      isLoadingNominatim,
    }),
    [bundled, nominatim, needsFallback, isLoadingNominatim]
  );
}
