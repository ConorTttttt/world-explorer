import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, BackHandler, ActivityIndicator, Image } from 'react-native';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { GlobeView, GlobeHandle, GlobeOfflineReason } from '../../components/globe/GlobeView';
import { MapProjectionToggle } from '../../components/globe/MapProjectionToggle';
import { StopPreviewCard } from '../../components/globe/StopPreviewCard';
import { TripScrubber } from '../../components/globe/TripScrubber';
import { useTabBarSpace } from '../../components/ui/TabBar';
import { CountrySheet } from '../../components/sheets/CountrySheet';
import { PlaceSearch } from '../../components/search/PlaceSearch';
import { useStorage } from '../../hooks/useStorage';
import { CityEntry, CityMark, CountryData, CountryStatus, MapProjection, Person, Trip } from '../../shared/types';
import { getCities } from '../../shared/data/cities';
import { setCityMark } from '../../shared/utils/cityMarks';
import { SearchResult, resolveTarget } from '../../shared/utils/search';
import { mergeCountryStatus } from '../../shared/utils/countryStatus';
import { getFitAltitude, getPointsCentroid } from '../../shared/utils/geo';
import { getFlagUrlForCountryCode } from '../../shared/utils/flags';
import { getStopThumbnails } from '../../shared/utils/thumbnails';
import { getStopStates, toGlobePlaces } from '../../shared/utils/tripPath';
import { formatStopDates, getTripSpine } from '../../shared/utils/tripSpine';
import { todayString } from '../../shared/utils/tripStatus';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';

interface Selection {
  code: string;
  name: string;
  /** Set when the country was reached by searching a city inside it. */
  via?: string;
}

// Let the camera get most of the way to the target before the sheet slides up,
// so the movement reads as "we flew there" rather than "a panel appeared".
const SHEET_DELAY_MS = 700;

export default function MapScreen() {
  const { colors, mode } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tabBarSpace = useTabBarSpace();
  const router = useRouter();

  // Set by the Trips tab's "View on map" action.
  const { tripId } = useLocalSearchParams<{ tripId?: string }>();

  const [countryData, setCountryData] = useStorage<CountryData>('we_countries', {});
  const [cityMarks, setCityMarks] = useStorage<CityMark[]>('we_cities', []);
  const [trips] = useStorage<Trip[]>('we_trips', []);
  const [selectedCountry, setSelectedCountry] = useState<Selection | null>(null);

  // Stored rather than local state, so the choice holds across restarts. Both
  // renderers live in the one WebView, so this only decides which is on show.
  const [mapView, setMapView] = useStorage<MapProjection>('we_map_view', 'globe');

  // Which trips have already had their route drawn for the user once. Only a
  // trip's first showing animates; after that it appears whole.
  const [viewedTrips, setViewedTrips, viewedTripsLoaded] =
    useStorage<string[]>('we_viewed_trips', []);

  /** The stop the scrubber is parked on, or null while the whole route shows. */
  const [selectedStop, setSelectedStop] = useState<number | null>(null);

  /** Dismissing the preview leaves the stop selected but hides its card. */
  const [previewHidden, setPreviewHidden] = useState(false);

  const [people] = useStorage<Person[]>('we_people', []);

  /** What degraded on a cold launch with no network, or null when all is well. */
  const [offlineReason, setOfflineReason] = useState<GlobeOfflineReason | null>(null);

  /**
   * Whether the city dataset has been hydrated. The ~69,600 rows are folded
   * into search keys on first use, which is long enough to be felt if it lands
   * mid-gesture — so it's done up front, behind a notice, rather than on the
   * first keystroke in the search box.
   */
  const [citiesReady, setCitiesReady] = useState(false);

  useEffect(() => {
    // A frame's grace before the work starts, so this screen paints its overlay
    // first. Without it the build runs before there's anything on screen to
    // explain the wait.
    const timer = setTimeout(() => {
      getCities();
      setCitiesReady(true);
    }, 100);

    return () => clearTimeout(timer);
  }, []);

  const globeRef = useRef<GlobeHandle>(null);
  const sheetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Read through a ref inside the draw effect: depending on the array directly
  // would re-run it the moment a trip is marked as seen, redrawing the route
  // without its animation halfway through that animation.
  const viewedTripsRef = useRef(viewedTrips);
  useEffect(() => {
    viewedTripsRef.current = viewedTrips;
  }, [viewedTrips]);

  const viewedTrip = tripId ? trips.find(t => t.id === tripId) ?? null : null;

  /**
   * The route as the globe and the scrubber both read it, carrying everything
   * the pins and the preview card need — the flag, the dates and the journal —
   * so neither has to reach back into the trip for it.
   */
  const globePlaces = useMemo(() => {
    if (!viewedTrip) return [];

    // Date spans come from the timeline's own maths, so a pin's callout says
    // the same thing the trip screen does about how long was spent there.
    const when = new Map<number, string>();
    getTripSpine(viewedTrip).forEach(section => {
      section.stops.forEach(stop => {
        if (stop.dateFrom && stop.dateTo) {
          when.set(stop.index, formatStopDates(stop.dateFrom, stop.dateTo));
        }
      });
    });

    return toGlobePlaces(viewedTrip.places, {
      when,
      tripPersonIds: viewedTrip.personIds,
      flagUrl: code => getFlagUrlForCountryCode(code, 'w80'),
    });
  }, [viewedTrip]);

  // The scrubber's own read of past/present/future. The globe works this out
  // again inside the WebView from the same rules — see shared/utils/tripPath.
  const stopStates = useMemo(
    () => getStopStates(globePlaces.map(p => p.date), todayString()),
    [globePlaces]
  );

  // What the globe shows: trips fill their countries in automatically, and
  // anything set by hand on top of that still wins. Writes go to the raw stored
  // map below, never to this merged view.
  const effectiveCountryData = useMemo(
    () => mergeCountryStatus(countryData, trips),
    [countryData, trips]
  );

  const clearSheetTimer = useCallback(() => {
    if (sheetTimer.current) {
      clearTimeout(sheetTimer.current);
      sheetTimer.current = null;
    }
  }, []);

  useEffect(() => clearSheetTimer, [clearSheetTimer]);

  const handleClearTrip = useCallback(() => {
    globeRef.current?.clearTrip();
    setSelectedStop(null);
    setPreviewHidden(false);
    // Drop the param as well, so choosing "View on map" for the same trip again
    // still registers as a change and redraws it.
    router.setParams({ tripId: '' });
  }, [router]);

  const handleCountryPress = useCallback(
    (code: string, name: string) => {
      clearSheetTimer();
      // Tapping a country the trip never reached is the user moving on from it;
      // tapping one it passed through is them inspecting the route, so that
      // leaves the trip up.
      if (viewedTrip && !viewedTrip.places.some(p => p.countryCode === code)) {
        handleClearTrip();
      }
      setSelectedCountry({ code, name });
    },
    [clearSheetTimer, handleClearTrip, viewedTrip]
  );

  const handleSearchSelect = useCallback(
    (result: SearchResult) => {
      clearSheetTimer();
      setSelectedCountry(null);

      const target = resolveTarget(result);
      if (target) {
        globeRef.current?.flyTo(target.lat, target.lng, target.altitude);
      }

      // A place fetched from Nominatim can arrive without a country code we
      // recognise. Flying there still works; opening a country sheet for a code
      // that matches nothing would only produce an empty panel.
      if (!result.countryCode) return;

      sheetTimer.current = setTimeout(
        () => {
          setSelectedCountry({
            code: result.countryCode,
            name: result.countryName,
            via: result.kind === 'city' ? result.label : undefined,
          });
          sheetTimer.current = null;
        },
        target ? SHEET_DELAY_MS : 0
      );
    },
    [clearSheetTimer]
  );

  const handleStatusChange = useCallback(
    (status: CountryStatus) => {
      if (!selectedCountry) return;
      setCountryData(prev => ({ ...prev, [selectedCountry.code]: status }));
    },
    [selectedCountry, setCountryData]
  );

  const handleCityStatusChange = useCallback(
    (city: CityEntry, status: CountryStatus) => {
      setCityMarks(prev => setCityMark(prev, city, status));
    },
    [setCityMarks]
  );

  const handleClose = useCallback(() => {
    clearSheetTimer();
    setSelectedCountry(null);
  }, [clearSheetTimer]);

  // Draw (or clear) the trip route whenever the incoming trip changes. Editing
  // a trip's stops replaces the stored object, so this redraws for that too.
  useEffect(() => {
    const globe = globeRef.current;
    if (!globe) return;

    if (!viewedTrip) {
      globe.clearTrip();
      setSelectedStop(null);
      return;
    }

    // On a cold start the seen-list reads as empty until storage lands, and
    // deciding against that would replay the animation for every trip.
    if (!viewedTripsLoaded) return;

    const places = globePlaces;
    const isFirstView = !viewedTripsRef.current.includes(viewedTrip.id);

    if (isFirstView) {
      setViewedTrips(prev =>
        prev.includes(viewedTrip.id) ? prev : [...prev, viewedTrip.id]
      );
    }

    setSelectedStop(null);
    setPreviewHidden(false);
    globe.showTrip(viewedTrip.id, places, isFirstView);

    // The animation flies its own camera along the route, so framing the whole
    // thing up front would only fight it. A trip shown whole still needs it.
    if (!isFirstView) {
      const centre = getPointsCentroid(places);
      if (centre) {
        globe.flyTo(centre.lat, centre.lng, getFitAltitude(places, centre));
      }
    }

    // A country sheet left open from earlier would cover the route.
    clearSheetTimer();
    setSelectedCountry(null);
  }, [viewedTrip, globePlaces, viewedTripsLoaded, setViewedTrips, clearSheetTimer]);

  /**
   * Thumbnails follow the route in rather than holding it up: encoding twenty
   * photos takes long enough to be felt, and the pins read perfectly well as
   * transport icons until their pictures land.
   */
  useEffect(() => {
    if (globePlaces.length === 0) return;

    let cancelled = false;
    getStopThumbnails(globePlaces.map(p => p.photoUri))
      .then(photos => {
        // The trip may have been closed, or swapped for another, while these
        // were rendering — dropping them on the wrong route is worse than none.
        if (!cancelled) globeRef.current?.setStopPhotos(photos);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [globePlaces]);

  const handleReplay = useCallback(() => {
    setSelectedStop(null);
    setPreviewHidden(false);
    globeRef.current?.dismissCallout();
    globeRef.current?.replayTrip();
  }, []);

  const handleSelectStop = useCallback((index: number) => {
    setSelectedStop(index);
    // Stepping the scrubber brings the preview back — it's the thing being
    // stepped through, so hiding it once shouldn't silence it for good.
    setPreviewHidden(false);
    globeRef.current?.scrubToStop(index);
  }, []);

  /**
   * A pin tapped on the globe. The globe has already opened its own callout;
   * this brings the scrubber and the preview card into line behind it, so all
   * three are talking about the same stop.
   */
  const handleStopPress = useCallback(
    (index: number) => {
      handleSelectStop(index);
    },
    [handleSelectStop]
  );

  /**
   * Swiping the preview card walks the route. Clamped rather than wrapping: a
   * trip has a first and a last stop, and sliding off one end back onto the
   * other would misrepresent the journey.
   */
  const stepStop = useCallback(
    (delta: number) => {
      if (globePlaces.length === 0) return;
      const from = selectedStop ?? 0;
      const next = Math.max(0, Math.min(globePlaces.length - 1, from + delta));
      if (next !== from || selectedStop === null) handleSelectStop(next);
    },
    [globePlaces.length, selectedStop, handleSelectStop]
  );

  const handleNextStop = useCallback(() => stepStop(1), [stepStop]);
  const handlePreviousStop = useCallback(() => stepStop(-1), [stepStop]);

  /** "View journal" — from a pin's callout or the preview card. */
  const handleViewJournal = useCallback(() => {
    if (!viewedTrip) return;
    router.navigate({
      pathname: '/trip/[id]',
      params: { id: viewedTrip.id, tab: 'timeline' },
    });
  }, [router, viewedTrip]);

  const handleBackToTrips = useCallback(() => {
    handleClearTrip();
    router.navigate('/trips');
  }, [handleClearTrip, router]);

  // Android back while a trip is on screen returns to the Trips tab it came
  // from. Without this the tab navigator's own handling takes over, and since
  // Map is the first tab that means backing straight out of the app. Bound only
  // while a trip is showing, so ordinary back behaviour is untouched otherwise,
  // and only while this tab is focused, so it can't intercept another tab's
  // back press. (No-op on iOS, which has no hardware back key.)
  useFocusEffect(
    useCallback(() => {
      if (!viewedTrip) return;

      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        handleBackToTrips();
        return true; // handled — don't fall through to the default
      });

      return () => subscription.remove();
    }, [viewedTrip, handleBackToTrips])
  );

  // Same problem, same fix, for the country sheet: Android back while it's
  // open should close it back to the globe rather than falling through to the
  // tab navigator and backing out of the app.
  useFocusEffect(
    useCallback(() => {
      if (!selectedCountry) return;

      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        handleClose();
        return true;
      });

      return () => subscription.remove();
    }, [selectedCountry, handleClose])
  );

  const currentStatus =
    selectedCountry ? (effectiveCountryData[selectedCountry.code] ?? 'none') : 'none';

  /** The stop the preview card is describing, or null while none is selected. */
  const previewStop = selectedStop !== null ? globePlaces[selectedStop] ?? null : null;

  // Full-size photos for the strip, read from the trip rather than the pin
  // thumbnails — those are 108px wide and meant for a marker on a globe.
  const previewPhotos = useMemo(() => {
    if (!previewStop || !viewedTrip) return [];
    return viewedTrip.places[previewStop.placeIndex]?.photos ?? [];
  }, [previewStop, viewedTrip]);

  const previewPeople = useMemo(() => {
    if (!previewStop) return [];
    return people.filter(person => previewStop.personIds.includes(person.id));
  }, [previewStop, people]);

  /**
   * What to say when the page couldn't reach the network. Only the first
   * failure is reported, and each one degrades a different part — so the notice
   * names what's actually missing rather than claiming the whole map is down.
   */
  const offlineMessage = useMemo(() => {
    if (offlineReason === 'library') return 'Offline — showing the flat map';
    if (offlineReason === 'texture') return 'Offline — the globe is without its imagery';
    if (offlineReason === 'borders') return 'Offline — using stored borders';
    return null;
  }, [offlineReason]);

  return (
    <BottomSheetModalProvider>
      <View style={[styles.container, { backgroundColor: colors.bg }]}>
        <GlobeView
          ref={globeRef}
          countryData={effectiveCountryData}
          mode={mode}
          view={mapView}
          onCountryPress={handleCountryPress}
          onStopPress={handleStopPress}
          onViewJournal={handleViewJournal}
          onOffline={setOfflineReason}
        />

        {/* Over the globe rather than instead of it: the WebView takes longer to
            boot than the city index takes to build, so hiding it here would only
            move the wait rather than remove it. Touches stop at this view, which
            also keeps the search box out of reach until it can answer. */}
        {!citiesReady && (
          <View style={styles.loadingOverlay}>
            <Image source={require('../../assets/icon.png')} style={styles.loadingLogo} />
            <Text style={styles.loadingTitle}>World Explorer</Text>
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.textMuted} />
              <Text style={styles.loadingText}>Loading city data...</Text>
            </View>
          </View>
        )}

        {!!offlineMessage && (
          <View style={styles.offlineBanner} pointerEvents="none">
            <Text style={styles.offlineText}>{offlineMessage}</Text>
          </View>
        )}

        <PlaceSearch countryData={effectiveCountryData} onSelect={handleSearchSelect} />

        <MapProjectionToggle value={mapView} onChange={setMapView} />

        {viewedTrip && (
          // One column so the banner, the replay button and the scrubber stack
          // without any of them needing to know the others' heights.
          <View
            style={[styles.tripOverlay, { bottom: spacing.lg + tabBarSpace }]}
            pointerEvents="box-none"
          >
            {/* Directly above the scrubber, so stepping through the route and
                reading about where you've landed are one movement. */}
            {!!previewStop && !previewHidden && (
              <StopPreviewCard
                stop={previewStop}
                photos={previewPhotos}
                people={previewPeople}
                position={(selectedStop ?? 0) + 1}
                total={globePlaces.length}
                onViewJournal={handleViewJournal}
                onClose={() => setPreviewHidden(true)}
                onNext={handleNextStop}
                onPrevious={handlePreviousStop}
              />
            )}

            {/* A single stop is a pin, not a route — nothing to wind through,
                but the trip still needs its replay and its way out. */}
            <TripScrubber
              places={globePlaces}
              states={stopStates}
              selectedIndex={selectedStop}
              onSelectStop={handleSelectStop}
              onReplay={globePlaces.length > 1 ? handleReplay : undefined}
              onClose={handleClearTrip}
            />
          </View>
        )}

        {selectedCountry && (
          <CountrySheet
            countryCode={selectedCountry.code}
            countryName={selectedCountry.name}
            contextLabel={selectedCountry.via}
            status={currentStatus}
            cityMarks={cityMarks}
            onStatusChange={handleStatusChange}
            onCityStatusChange={handleCityStatusChange}
            onClose={handleClose}
          />
        )}
      </View>
    </BottomSheetModalProvider>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: {
      flex: 1,
    },
    loadingOverlay: {
      ...StyleSheet.absoluteFillObject,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.md,
      backgroundColor: darkColors.bg,
    },
    loadingLogo: { width: 72, height: 72, borderRadius: radius.xl },
    loadingTitle: {
      fontFamily: fonts.heading,
      fontSize: 20,
      color: darkColors.textPrimary,
      letterSpacing: -0.3,
    },
    loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    loadingText: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },

    // Under the search field rather than over it, and never in the way of a
    // drag — this is a notice, not a control.
    offlineBanner: {
      position: 'absolute',
      top: 96,
      alignSelf: 'center',
      backgroundColor: colors.glassDark,
      borderWidth: 0.5,
      borderColor: colors.want + '66',
      borderRadius: radius.full,
      paddingHorizontal: spacing.lg,
      paddingVertical: 6,
    },
    offlineText: { fontSize: 11, fontWeight: '600', color: colors.want },

    // Sits above the tab bar rather than the top of the screen, where it would
    // collide with the search field. box-none on the view itself, so the gaps
    // between these cards still spin the globe.
    // `bottom` is set at the call site: the scrubber has to clear the tab bar,
    // which floats over the globe and is as tall as the safe-area inset makes it.
    tripOverlay: {
      position: 'absolute',
      left: spacing.lg,
      right: spacing.lg,
      gap: spacing.md,
    },
  });
}
