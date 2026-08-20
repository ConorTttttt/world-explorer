import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, Image, TouchableOpacity, Linking, Alert, ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import BottomSheet, {
  BottomSheetBackdrop, BottomSheetFlatList, BottomSheetTextInput,
} from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { CityEntry, CityMark, CountryStatus, Trip } from '../../shared/types';
import { getCitiesForCountry } from '../../shared/data/cities';
import { buildCityStatusMap, cityMarkId } from '../../shared/utils/cityMarks';
import { fold } from '../../shared/utils/search';
import { CitySearchResult, useCitySearch } from '../../hooks/useCitySearch';
import { getCountryOptions } from '../../shared/utils/countries';
import { getFCDOUrl, hasFCDOAdvice } from '../../shared/utils/fcdo';
import { getFlagUrlForCountryCode } from '../../shared/utils/flags';
import { buildKiwiUrl, buildKiwiUrlNoDate, KIWI_BRAND_COLOR } from '../../shared/utils/kiwi';
import { todayString } from '../../shared/utils/tripStatus';
import { CountryHeroImage, getCountryHeroImage, resolveCountryHeroImage } from '../../shared/utils/countryHero';
import { ClimatePanel } from '../ui/ClimatePanel';
import { useStorage } from '../../hooks/useStorage';
import { useUserSettings } from '../../hooks/useExpenses';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';
import { BeenHereIcon, NotVisitedIcon, WantToGoIcon } from '../ui/CountryStatusIcons';

interface CountrySheetProps {
  countryCode: string;
  countryName: string;
  status: CountryStatus;
  /**
   * Name of the city the user searched to get here, if any. Status is tracked
   * per country, so this explains why searching "Paris" opens France.
   */
  contextLabel?: string;
  cityMarks: CityMark[];
  onStatusChange: (status: CountryStatus) => void;
  // CityEntry rather than IndexedCity: a city found through Nominatim carries
  // no search keys, and marking one has to work the same as marking a bundled
  // one.
  onCityStatusChange: (city: CityEntry, status: CountryStatus) => void;
  onClose: () => void;
}

/** Above this many cities, the list gets a filter box. */
const FILTER_THRESHOLD = 8;

/** Below this, the filter box just narrows the list locally — a single letter
 * matches too much for ranked search to mean anything. */
const SEARCH_MIN_CHARS = 2;

/** A trip with dates still to come, and the search those dates imply. */
interface UpcomingTripSearch {
  trip: Trip;
  /** yyyy-mm-dd of the first stop still ahead. */
  outbound: string;
  /** yyyy-mm-dd of the last stop, or null when the trip is a single day. */
  returnDate: string | null;
}

function formatPop(pop: number): string {
  if (pop >= 1_000_000) return `${(pop / 1_000_000).toFixed(pop >= 10_000_000 ? 0 : 1)}M`;
  if (pop >= 1_000) return `${Math.round(pop / 1_000)}k`;
  return String(pop);
}

function showKiwiFailure(): void {
  Alert.alert('Flight search unavailable', 'Could not open browser. Please visit kiwi.com manually.');
}

export function CountrySheet({
  countryCode,
  countryName,
  status,
  contextLabel,
  cityMarks,
  onStatusChange,
  onCityStatusChange,
  onClose,
}: CountrySheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [heroImage, setHeroImage] = useState<CountryHeroImage | null>(() => getCountryHeroImage(countryCode));
  const statusOptions = useMemo(
    () => [
      { value: 'visited' as const, label: 'Been here', color: colors.visited, Icon: BeenHereIcon },
      { value: 'want' as const, label: 'Want to go', color: colors.want, Icon: WantToGoIcon },
      { value: 'none' as const, label: 'Not visited', color: colors.textMuted, Icon: NotVisitedIcon },
    ],
    [colors]
  );

  useEffect(() => {
    let isCurrent = true;
    setHeroImage(getCountryHeroImage(countryCode));
    resolveCountryHeroImage(countryCode).then(image => {
      if (isCurrent && image) setHeroImage(image);
    });
    return () => { isCurrent = false; };
  }, [countryCode]);

  const bottomSheetRef = useRef<BottomSheet>(null);
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState('');

  const cities = useMemo(() => getCitiesForCountry(countryCode), [countryCode]);

  // Null for the handful of territories with no ISO 3166-1 code — Northern
  // Cyprus and Somaliland have no flag to fetch, so those fall back to a globe.
  const flagUrl = useMemo(
    () => getFlagUrlForCountryCode(countryCode, 'w160'),
    [countryCode]
  );

  // Weather is looked up by point, so the country needs a representative one.
  // The picker list already carries a centroid per country.
  const centroid = useMemo(
    () => getCountryOptions().find(c => c.code === countryCode) ?? null,
    [countryCode]
  );

  // A country with no cities in the dataset shouldn't open a tall, mostly empty
  // sheet — 84 countries have exactly one city and some have none.
  const snapPoints = useMemo(
    () => (cities.length > 0 ? ['55%', '92%'] : ['48%', '78%']),
    [cities.length]
  );

  const cityStatus = useMemo(() => buildCityStatusMap(cityMarks), [cityMarks]);

  const visitedCount = useMemo(
    () => cities.reduce(
      (n, c) => n + (cityStatus.get(cityMarkId(c.countryCode, c.name)) === 'visited' ? 1 : 0),
      0
    ),
    [cities, cityStatus]
  );

  // Two modes on purpose. With nothing typed (or a single letter) this is a
  // browse list — every city in the country, which is the whole point of the
  // sheet. Once there's a real query it becomes a search, ranked and topped up
  // from Nominatim for places too small to be bundled.
  const isSearching = filter.trim().length >= SEARCH_MIN_CHARS;

  const { results: searchResults, isLoadingNominatim } = useCitySearch(filter, {
    countryCode,
    debounceMs: 300,
    nominatimFallbackThreshold: 3,
  });

  const browseCities = useMemo<CitySearchResult[]>(() => {
    const q = fold(filter.trim());
    const matched = q ? cities.filter(c => c.searchKey.includes(q)) : cities;
    return matched.map(city => ({ city, source: 'bundled' as const }));
  }, [cities, filter]);

  const listCities = isSearching ? searchResults : browseCities;

  const router = useRouter();
  const [userSettings] = useUserSettings();
  // Read through useStorage rather than AsyncStorage directly: the sheet opens
  // over tab screens that already hold this key, and a second copy of it would
  // drift the moment a trip changed underneath.
  const [trips] = useStorage<Trip[]>('we_trips', []);

  // Settings written before the home city existed come back without one.
  const homeCity = userSettings.homeCity ?? '';
  const homeCountry = userSettings.homeCountry ?? '';

  /**
   * The soonest trip with a stop in this country still ahead of it, if there is
   * one — what turns "flights to Peru someday" into a search with real dates on
   * it. Stops already in the past are skipped, so the outbound date is never one
   * Kiwi would reject.
   */
  const upcomingTrip = useMemo<UpcomingTripSearch | null>(() => {
    const today = todayString();
    const matches: UpcomingTripSearch[] = [];

    trips.forEach(trip => {
      const isHereAndAhead = trip.places.some(
        place => place.countryCode === countryCode && place.date && place.date >= today
      );
      if (!isHereAndAhead) return;

      // Stored yyyy-mm-dd sorts lexicographically in date order, so no parsing.
      const dates = trip.places
        .map(place => place.date)
        .filter((date): date is string => !!date)
        .sort();

      const outbound = dates.find(date => date >= today);
      if (!outbound) return;

      const last = dates[dates.length - 1];
      matches.push({ trip, outbound, returnDate: last === outbound ? null : last });
    });

    matches.sort((a, b) => a.outbound.localeCompare(b.outbound));
    return matches[0] ?? null;
  }, [trips, countryCode]);

  const openKiwi = useCallback((url: string) => {
    // openURL rejects when nothing on the device will take the link, and throws
    // outright on a malformed one.
    try {
      Linking.openURL(url).catch(showKiwiFailure);
    } catch {
      showKiwiFailure();
    }
  }, []);

  const openHomeLocationSettings = useCallback(
    () => router.push('/settings/home-location'),
    [router]
  );

  const searchFlights = useCallback(() => {
    // Without an origin there is no search to run, so the tap does the thing
    // that would make one possible instead.
    if (!homeCity) {
      openHomeLocationSettings();
      return;
    }
    openKiwi(buildKiwiUrlNoDate(homeCity, countryName, homeCountry));
  }, [homeCity, homeCountry, countryName, openKiwi, openHomeLocationSettings]);

  const searchTripFlights = useCallback(() => {
    if (!upcomingTrip) return;

    // The country stands in for a missing city, but with neither there is no
    // origin at all and the path would come out with a hole in it.
    if (!homeCity && !homeCountry) {
      openHomeLocationSettings();
      return;
    }

    openKiwi(buildKiwiUrl({
      homeCity,
      homeCountry,
      destinationCountry: countryName,
      outboundDate: upcomingTrip.outbound,
      returnDate: upcomingTrip.returnDate ?? undefined,
    }));
  }, [upcomingTrip, homeCity, homeCountry, countryName, openKiwi, openHomeLocationSettings]);

  const openTravelAdvice = useCallback(() => {
    // hasFCDOAdvice already gates the button, but the url is nullable so it
    // still has to be narrowed here.
    const url = getFCDOUrl(countryName);
    if (!url) return;
    Linking.openURL(url).catch(() => {});
  }, [countryName]);

  const renderBackdrop = useCallback(
    (props: any) => (
      <BottomSheetBackdrop
        {...props}
        disappearsOnIndex={-1}
        appearsOnIndex={0}
        opacity={0.5}
        onPress={onClose}
      />
    ),
    [onClose]
  );

  const renderCity = useCallback(
    ({ item }: { item: CitySearchResult }) => {
      const city = item.city;
      const fromNominatim = item.source === 'nominatim';
      const current = cityStatus.get(cityMarkId(city.countryCode, city.name)) ?? 'none';
      const isVisited = current === 'visited';
      // 'want' can arrive from imported web-app data even though this list only
      // toggles visited — show it rather than pretending it's unmarked.
      const isWanted = current === 'want';

      // A fetched place has no population to report, so it says where it came
      // from instead — which doubles as the attribution Nominatim asks for.
      const meta: string[] = [];
      if (fromNominatim) {
        meta.push('via OpenStreetMap');
      } else {
        meta.push(formatPop(city.pop));
        if (city.capital) meta.push('Capital');
      }

      return (
        <TouchableOpacity
          style={styles.cityRow}
          onPress={() => onCityStatusChange(city, isVisited ? 'none' : 'visited')}
          activeOpacity={0.6}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isVisited }}
          accessibilityLabel={`${city.name}. ${isVisited ? 'Been here' : 'Not visited'}`}
        >
          <View
            style={[
              styles.checkbox,
              isVisited && { backgroundColor: colors.visited + '26', borderColor: colors.visited },
              !isVisited && isWanted && { borderColor: colors.want },
            ]}
          >
            <Text style={styles.checkboxMark}>{isVisited ? '✓' : isWanted ? '⭐' : ''}</Text>
          </View>

          <View style={styles.cityText}>
            <Text
              style={[styles.cityName, isVisited && { color: colors.visited }]}
              numberOfLines={1}
            >
              {fromNominatim ? '🌐 ' : ''}
              {city.name}
            </Text>
            <Text style={fromNominatim ? styles.citySource : styles.cityMeta}>
              {meta.join(' · ')}
            </Text>
          </View>
        </TouchableOpacity>
      );
    },
    [cityStatus, colors, onCityStatusChange, styles]
  );

  return (
    <BottomSheet
      ref={bottomSheetRef}
      index={0}
      snapPoints={snapPoints}
      enablePanDownToClose
      onClose={onClose}
      backdropComponent={renderBackdrop}
      backgroundStyle={styles.sheet}
      handleIndicatorStyle={styles.handle}
    >
      {/* The city list is the sheet's own scrollable rather than a list nested
          inside a BottomSheetView. The wrapper sizes itself to the largest snap
          point, so a list inside it extended past the visible sheet and the last
          rows couldn't be reached. Everything above the list rides along as the
          list header instead. */}
      <BottomSheetFlatList
        data={cities.length > 0 || isSearching ? listCities : []}
        keyExtractor={r => `${r.source}:${cityMarkId(r.city.countryCode, r.city.name)}`}
        renderItem={renderCity}
        keyboardShouldPersistTaps="handled"
        // The inset replaces the design padding rather than stacking on top of
        // it — adding the two together leaves a dead band at the bottom.
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(spacing.xl, insets.bottom) },
        ]}
        // Silent while Nominatim is still out — "no cities" would be wrong for
        // the moment it takes to come back, and the footer already says so.
        ListEmptyComponent={
          isLoadingNominatim ? null : isSearching ? (
            <Text style={styles.cityEmpty}>No cities found. Try a different spelling.</Text>
          ) : cities.length > 0 ? (
            <Text style={styles.cityEmpty}>No cities match “{filter.trim()}”.</Text>
          ) : null
        }
        ListFooterComponent={
          isLoadingNominatim ? (
            <View style={styles.cityLoadingRow}>
              <ActivityIndicator size="small" color={colors.textMuted} />
              <Text style={styles.cityLoadingText}>Searching more cities...</Text>
            </View>
          ) : null
        }
        ListHeaderComponent={
          <>
        <View style={styles.hero}>
          {heroImage && (
            <Image
              source={typeof heroImage === 'string' ? { uri: heroImage } : heroImage}
              style={styles.heroImage}
              resizeMode="cover"
              onError={() => setHeroImage(null)}
            />
          )}
          <LinearGradient
            colors={[darkColors.bg + '18', darkColors.bg + 'F2']}
            locations={[0, 1]}
            style={styles.heroOverlay}
            pointerEvents="none"
          />
          {flagUrl ? (
            <Image
              source={{ uri: flagUrl }}
              style={styles.flag}
              // Flags are 4:3; cropping fills the circle instead of
              // letterboxing or squashing them.
              resizeMode="cover"
              accessibilityLabel={`Flag of ${countryName}`}
            />
          ) : (
            <View style={[styles.flag, styles.flagFallback]}>
              <Text style={styles.flagFallbackText}>🌍</Text>
            </View>
          )}

          <View style={styles.heroText}>
            <Text style={styles.countryName} numberOfLines={2}>{countryName || '—'}</Text>
            <Text style={styles.countryCode}>
              {contextLabel ? `${contextLabel} · ${countryCode}` : countryCode}
            </Text>
          </View>
          <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
            <Text style={styles.closeBtnText}>✕</Text>
          </TouchableOpacity>
        </View>

        {/* Status selector */}
        <Text style={styles.sectionLabel}>Your Status</Text>
        <View style={styles.statusRow}>
          {statusOptions.map(opt => (
            <TouchableOpacity
              key={opt.value}
              style={[
                    styles.statusBtn,
                    status === opt.value && {
                  backgroundColor: opt.color + '20',
                  borderColor: opt.color,
                  borderWidth: 2,
                },
              ]}
              onPress={() => {
                if (status !== opt.value) {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                  onStatusChange(opt.value);
                }
              }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected: status === opt.value }}
              accessibilityLabel={opt.label}
            >
              <opt.Icon active={status === opt.value} color={opt.color} />
              <Text style={[styles.statusLabel, status === opt.value && { color: opt.color, fontFamily: fonts.bodyBold }]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Flights */}
        <Text style={[styles.sectionLabel, styles.flightsLabel]}>✈️ Search Flights</Text>

        <TouchableOpacity
          style={styles.flightCard}
          onPress={searchFlights}
          activeOpacity={0.7}
          accessibilityRole="link"
          accessibilityLabel={`Search flights to ${countryName} on Kiwi.com, opens in your browser`}
        >
          <View style={styles.kiwiLogo}>
            <Text style={styles.kiwiLogoText}>K</Text>
          </View>

          <View style={styles.flightText}>
            <Text style={styles.flightTitle} numberOfLines={1}>
              Search flights to {countryName}
            </Text>
            {homeCity ? (
              <Text style={styles.flightSubtitle} numberOfLines={1}>
                From {homeCity} on Kiwi.com
              </Text>
            ) : (
              <Text
                style={[styles.flightSubtitle, { color: colors.want }]}
                onPress={openHomeLocationSettings}
                accessibilityRole="link"
              >
                Set home location
              </Text>
            )}
          </View>

          <Text style={styles.flightExternal}>↗</Text>
        </TouchableOpacity>

        {upcomingTrip && (
          <TouchableOpacity
            style={[styles.flightCard, styles.tripFlightCard]}
            onPress={searchTripFlights}
            activeOpacity={0.7}
            accessibilityRole="link"
            accessibilityLabel={
              `Search flights for your ${upcomingTrip.trip.name || 'upcoming'} trip, opens in your browser`
            }
          >
            <View style={styles.flightText}>
              <Text style={styles.tripFlightTitle} numberOfLines={1}>
                Search for your {upcomingTrip.trip.name || 'upcoming'} trip
              </Text>
              <Text style={styles.tripFlightDates} numberOfLines={1}>
                {upcomingTrip.outbound} — {upcomingTrip.returnDate ?? 'one way'}
              </Text>
            </View>

            <Text style={styles.flightExternal}>↗</Text>
          </TouchableOpacity>
        )}

        {/* Only rendered for countries the FCDO actually publishes advice for —
            the rest would link to a gov.uk 404. */}
        {hasFCDOAdvice(countryName) && (
          <TouchableOpacity
            style={styles.adviceBtn}
            onPress={openTravelAdvice}
            activeOpacity={0.7}
            accessibilityRole="link"
            accessibilityLabel={`UK travel advice for ${countryName}, opens in your browser`}
          >
            <Text style={styles.adviceBtnText}>UK Travel Advice</Text>
            <Ionicons name="open-outline" size={14} color={colors.textSecondary} />
          </TouchableOpacity>
        )}

        {/* Average weather */}
        <Text style={[styles.sectionLabel, styles.climateLabel]}>Average Weather</Text>
        <ClimatePanel lat={centroid?.lat ?? null} lng={centroid?.lng ?? null} placeName={countryName} />

        {/* Cities */}
        {cities.length > 0 && (
          <>
            <View style={styles.citiesHeader}>
              <Text style={styles.sectionLabel}>Cities</Text>
              <Text style={styles.citiesCount}>
                {visitedCount} of {cities.length} visited
              </Text>
            </View>

            {cities.length > FILTER_THRESHOLD && (
              <BottomSheetTextInput
                style={styles.filterInput}
                value={filter}
                onChangeText={setFilter}
                placeholder={`Search ${cities.length} cities...`}
                placeholderTextColor={colors.textMuted}
                autoCorrect={false}
                autoCapitalize="none"
                selectionColor={colors.contacts}
              />
            )}
          </>
        )}
          </>
        }
      />
    </BottomSheet>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    sheet: {
      backgroundColor: colors.panelSecondary,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
    },
    handle: {
      backgroundColor: colors.textMuted + '66',
      width: 36,
      height: 4,
    },
    // A contentContainerStyle now, so no flex here — that would fight the
    // list's own content sizing.
    content: {
      paddingHorizontal: spacing.xl,
    },
    hero: {
      minHeight: 164,
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.md,
      paddingHorizontal: spacing.xl,
      paddingTop: 52,
      paddingBottom: spacing.lg,
      marginHorizontal: -spacing.xl,
      marginBottom: spacing.lg,
      overflow: 'hidden',
      backgroundColor: colors.panelSecondary,
    },
    heroImage: { ...StyleSheet.absoluteFillObject },
    heroOverlay: { ...StyleSheet.absoluteFillObject },
    flag: {
      width: 48,
      height: 48,
      borderRadius: 24,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      flexShrink: 0,
    },
    flagFallback: {
      backgroundColor: colors.glassLight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    flagFallbackText: { fontSize: 20 },
    heroText: { flex: 1, minWidth: 0 },
    countryName: {
      fontFamily: fonts.heading,
      fontSize: 19,
      color: darkColors.textPrimary,
    },
    countryCode: {
      fontFamily: fonts.bodyMedium,
      fontSize: 12,
      color: darkColors.textSecondary,
      marginTop: 2,
    },
    closeBtn: {
      width: 34,
      height: 34,
      borderRadius: radius.md,
      backgroundColor: darkColors.bg + '66',
      borderWidth: 0.5,
      borderColor: darkColors.textPrimary + '33',
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeBtnText: {
      color: darkColors.textPrimary,
      fontSize: 16,
    },
    sectionLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.sm,
    },
    statusRow: {
      flexDirection: 'row',
      gap: 8,
    },
    statusBtn: {
      flex: 1,
      flexDirection: 'column',
      alignItems: 'center',
      gap: 4,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.sm,
      backgroundColor: colors.glassLight,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.glassBorder,
    },
    statusLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    adviceBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      marginTop: spacing.md,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      backgroundColor: colors.glassLight,
      borderRadius: radius.md,
      paddingVertical: 10,
    },
    adviceBtnText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
    flightsLabel: { marginTop: spacing.xl },
    flightCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: 60,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
    },
    tripFlightCard: { minHeight: 52, marginTop: spacing.sm },
    kiwiLogo: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: KIWI_BRAND_COLOR,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    // Kiwi's green is fixed in both themes, so the letter on it is too.
    kiwiLogoText: { color: darkColors.textPrimary, fontSize: 12, fontWeight: '700', lineHeight: 16 },
    flightText: { flex: 1, minWidth: 0 },
    flightTitle: { fontSize: 14, color: colors.textPrimary },
    flightSubtitle: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
    tripFlightTitle: { fontSize: 13, color: colors.textPrimary },
    tripFlightDates: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
    flightExternal: { fontSize: 16, lineHeight: 20, color: colors.textMuted },
    climateLabel: { marginTop: spacing.xl },
    citiesHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: spacing.xl,
    },
    citiesCount: {
      fontSize: 11,
      color: colors.textMuted,
      marginBottom: spacing.sm,
    },
    filterInput: {
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 8,
      color: colors.textPrimary,
      fontSize: 14,
      marginBottom: spacing.sm,
    },
    // flex so the list takes the remaining sheet height and scrolls internally
    // rather than overflowing past the bottom.
    cityRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: 9,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    checkbox: {
      width: 24,
      height: 24,
      borderRadius: radius.sm,
      borderWidth: 1.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxMark: { fontSize: 13, color: colors.visited, fontWeight: '700' },
    cityText: { flex: 1, minWidth: 0 },
    cityName: { fontSize: 14, color: colors.textPrimary, fontWeight: '500' },
    cityMeta: { fontSize: 11, color: colors.textMuted, marginTop: 1 },
    citySource: { fontSize: 10, color: colors.textMuted, marginTop: 1 },
    cityEmpty: {
      fontSize: 13,
      color: colors.textMuted,
      textAlign: 'center',
      paddingTop: spacing.lg,
    },
    cityLoadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.md,
    },
    cityLoadingText: { fontSize: 12, color: colors.textMuted },
  });
}
