import { useEffect, useState } from 'react';
import { ClimateNormals } from '../shared/utils/climate';
import { ActualWeather, fetchActualWeather, fetchClimateNormals } from '../shared/utils/climateApi';

interface ClimateState {
  normals: ClimateNormals | null;
  loading: boolean;
}

/**
 * Climate normals for a point, fetched once and cached on device.
 *
 * Pass null coordinates when there's nothing to look up yet — the hook stays
 * idle rather than firing a request for 0,0 in the Atlantic.
 */
export function useClimate(lat: number | null, lng: number | null): ClimateState {
  const [state, setState] = useState<ClimateState>({ normals: null, loading: false });

  useEffect(() => {
    if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      setState({ normals: null, loading: false });
      return;
    }

    // Guards against a slow response for a previous location landing after the
    // user has already moved on to another country.
    let cancelled = false;
    setState({ normals: null, loading: true });

    fetchClimateNormals(lat, lng).then(normals => {
      if (!cancelled) setState({ normals, loading: false });
    });

    return () => {
      cancelled = true;
    };
  }, [lat, lng]);

  return state;
}

interface ActualWeatherState {
  weather: ActualWeather | null;
  loading: boolean;
}

/** What the weather actually did at a place over a past date range. */
export function useActualWeather(
  lat: number | null,
  lng: number | null,
  startDate: string | null,
  endDate: string | null
): ActualWeatherState {
  const [state, setState] = useState<ActualWeatherState>({ weather: null, loading: false });

  useEffect(() => {
    if (lat === null || lng === null || !startDate || !endDate) {
      setState({ weather: null, loading: false });
      return;
    }

    let cancelled = false;
    setState({ weather: null, loading: true });

    fetchActualWeather(lat, lng, startDate, endDate).then(weather => {
      if (!cancelled) setState({ weather, loading: false });
    });

    return () => {
      cancelled = true;
    };
  }, [lat, lng, startDate, endDate]);

  return state;
}
