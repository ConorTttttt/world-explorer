import { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Image,
  Modal, Pressable, useWindowDimensions,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { BookingImportSheet } from '../../components/sheets/BookingImportSheet';
import { TripFormSheet } from '../../components/sheets/TripFormSheet';
import { CoverPickerSheet } from '../../components/sheets/CoverPickerSheet';
import { SheetHeader, useFormStyles } from '../../components/sheets/formControls';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { EmptyState } from '../../components/ui/EmptyState';
import { TabBarSpacer, useTabBarSpace } from '../../components/ui/TabBar';
import { useHideTabBarOnScroll } from '../../hooks/useTabBarVisibility';
import { useStorage } from '../../hooks/useStorage';
import { useTripPackingLists } from '../../hooks/usePacking';
import { useTheme } from '../../hooks/useTheme';
import { CityMark, Person, Trip, TripPackingItem, TripStatus } from '../../shared/types';
import { getFlagUrlForCountryCode } from '../../shared/utils/flags';
import { findTripPackingList, getPackingProgress } from '../../shared/utils/packing';
import { getTripPhotos, getTripStats, pickTripCover } from '../../shared/utils/tripStats';
import {
  TRIP_STATUS_LABELS, deriveTripStatus, getTripStatus, todayString, tripStatusPalette,
} from '../../shared/utils/tripStatus';
import { ColorTokens, darkColors, fonts, gradientColors, spacing, radius } from '../../theme';

/** Which half of the list is showing. */
type Segment = 'upcoming' | 'past';

const STATUS_OPTIONS: TripStatus[] = ['planned', 'active', 'completed'];

/** Cover heights vary so the two columns stagger instead of lining up. */
const COVER_ASPECTS = [0.78, 1.0, 1.24];

/**
 * Picks a cover aspect from the trip id so a card keeps the same height across
 * renders — a random pick would make the grid reshuffle on every keystroke.
 */
function coverAspect(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return COVER_ASPECTS[hash % COVER_ASPECTS.length];
}

function formatDayCount(days: number | null): string {
  if (days === null) return 'No dates set';
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/**
 * The packing line under a card's stats. Only trips that have actually started
 * a list get one — an absent list means there's nothing to report, not zero.
 */
function CardPackingRow({ items, styles }: {
  items: TripPackingItem[];
  styles: ReturnType<typeof createStyles>;
}) {
  const progress = useMemo(() => getPackingProgress(items), [items]);

  // A list that exists but holds nothing has no progress worth drawing.
  if (progress.total === 0) return null;

  if (progress.remaining === 0) {
    return (
      <View style={styles.packingRow}>
        <Text style={styles.packingDone}>✅ All packed</Text>
      </View>
    );
  }

  return (
    <View style={styles.packingRow}>
      <Text style={styles.packingText}>
        🎒 {progress.packed} / {progress.total} packed
      </Text>
      <View style={styles.packingTrack}>
        <View style={[styles.packingFill, { width: `${progress.ratio * 100}%` }]} />
      </View>
    </View>
  );
}

function TripCard({
  trip, width, coverSeed, packingItems, onPress, onLongPress, styles, colors,
}: {
  trip: Trip;
  width: number;
  coverSeed: number;
  /** The trip's packing lines, or null when it has no list at all. */
  packingItems: TripPackingItem[] | null;
  onPress: () => void;
  onLongPress: () => void;
  styles: ReturnType<typeof createStyles>;
  colors: ColorTokens;
}) {
  const stats = useMemo(() => getTripStats(trip), [trip]);

  /**
   * The counts worth showing — a zero is left out entirely.
   *
   * Built as a list rather than three hardcoded blocks so that dropping one is
   * a filter rather than three separate conditionals, and so the row can tell
   * whether it has anything left to draw.
   */
  const cardStats = useMemo(
    () =>
      [
        { label: 'Cities', count: stats.cityCount, display: String(stats.cityCount) },
        { label: 'People', count: stats.peopleCount, display: `👥 ${stats.peopleCount}` },
        { label: 'Photos', count: stats.photoCount, display: `📷 ${stats.photoCount}` },
      ].filter(stat => stat.count > 0),
    [stats.cityCount, stats.peopleCount, stats.photoCount]
  );

  const cover = pickTripCover(trip, coverSeed);
  // Cover first, then the rest in travel order. Reordering rather than scrolling
  // to it: ScrollView's contentOffset is iOS-only, so on Android the strip would
  // open on the wrong photo and disagree with the card's chosen cover.
  const photos = useMemo(() => {
    const all = getTripPhotos(trip);
    if (!cover) return all;
    return [cover, ...all.filter(uri => uri !== cover)];
  }, [trip, cover]);

  const [page, setPage] = useState(0);

  // One flag per country, in the order the trip first reaches each.
  const allFlags = useMemo(() => {
    const seen = new Set<string>();
    const out: { code: string; url: string | null }[] = [];
    trip.places.forEach(place => {
      if (!place.countryCode || seen.has(place.countryCode)) return;
      seen.add(place.countryCode);
      out.push({ code: place.countryCode, url: getFlagUrlForCountryCode(place.countryCode, 'w40') });
    });
    return out;
  }, [trip]);
  const flags = allFlags.slice(0, 3);
  // Beyond three, the rest collapse into a "+n" badge rather than crowding
  // the cover with a flag for every country the trip touches.
  const extraCountryCount = allFlags.length - flags.length;

  const coverHeight = Math.min(Math.round(width * 0.72), 300);
  const firstPlace = trip.places[0]?.label ?? '';
  const subtitle = [firstPlace, formatDayCount(stats.dayCount)]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={styles.card}>
      <View style={[styles.cover, { height: coverHeight }]}>
        {photos.length > 1 ? (
          // Swipe the cover to flick through the trip's photos in place. Each
          // page is pressable so tap-to-open and long-press still work over it.
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={e =>
              setPage(Math.round(e.nativeEvent.contentOffset.x / width))
            }
            style={StyleSheet.absoluteFill}
          >
            {photos.map((uri, i) => (
              <Pressable
                key={`${uri}-${i}`}
                onPress={onPress}
                onLongPress={onLongPress}
                delayLongPress={350}
                style={{ width, height: coverHeight }}
              >
                <Image
                  source={{ uri }}
                  style={styles.coverImage}
                  resizeMode="cover"
                />
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          <Pressable
            onPress={onPress}
            onLongPress={onLongPress}
            delayLongPress={350}
            style={StyleSheet.absoluteFill}
          >
            {cover ? (
              <Image
                source={{ uri: cover }}
                style={styles.coverImage}
                resizeMode="cover"
              />
            ) : (
              // Nothing photographed yet — the brand gradient stands in so the
              // grid still reads as a wall of covers.
              <LinearGradient
                colors={gradientColors}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.coverImage}
              />
            )}
          </Pressable>
        )}

        {flags.length > 0 && (
          <View style={styles.flagRow}>
            {flags.map(flag =>
              flag.url ? (
                <Image
                  key={flag.code}
                  source={{ uri: flag.url }}
                  style={styles.flagBadge}
                  resizeMode="cover"
                />
              ) : (
                <View key={flag.code} style={[styles.flagBadge, styles.flagFallback]}>
                  <Text style={styles.flagFallbackText}>🌐</Text>
                </View>
              )
            )}
            {extraCountryCount > 0 && (
              <View style={[styles.flagBadge, styles.flagExtra]}>
                <Text style={styles.flagExtraText}>+{extraCountryCount}</Text>
              </View>
            )}
          </View>
        )}

        {photos.length > 1 && (
          <View style={styles.dots}>
            {photos.slice(0, 6).map((_, i) => (
              <View
                key={i}
                style={[styles.dot, i === Math.min(page, 5) && styles.dotActive]}
              />
            ))}
          </View>
        )}
      </View>

      <Pressable
        style={styles.cardBody}
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={350}
        accessibilityRole="button"
        accessibilityLabel={`Open ${trip.name}. Long press to set a cover photo.`}
      >
        <Text style={styles.tripName} numberOfLines={2}>{trip.name}</Text>
        {!!subtitle && (
          <Text style={styles.tripSubtitle} numberOfLines={1}>{subtitle}</Text>
        )}

        {/* Only what the trip actually has. A row of zeroes says nothing about
            a trip and reads as a broken card; the row itself carries a top
            border, so it has to go entirely rather than render empty. The stats
            are flex:1, so the survivors simply share the width. */}
        {cardStats.length > 0 && (
          <View style={styles.statRow}>
            {cardStats.map(stat => (
              <View key={stat.label} style={styles.stat}>
                <Text style={styles.statValue}>{stat.display}</Text>
                <Text style={styles.statLabel}>{stat.label}</Text>
              </View>
            ))}
          </View>
        )}

        {!!packingItems && <CardPackingRow items={packingItems} styles={styles} />}
      </Pressable>
    </View>
  );
}

/**
 * Status override picker. A four-option Alert isn't usable here — Android's
 * dialog only has three button slots — so it's a small sheet in the same style
 * as the rest of the app. Passing null clears the override and hands the trip
 * back to its dates.
 */
function StatusPicker({ trip, today, onSelect, onClose }: {
  trip: Trip;
  today: string;
  onSelect: (status: TripStatus | null) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const derived = deriveTripStatus(trip.startDate, trip.endDate, today);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title="Trip Status" onClose={onClose} />

          <View style={styles.statusList}>
            {STATUS_OPTIONS.map(option => {
              const palette = tripStatusPalette(option, colors);
              const selected = trip.status === option;
              return (
                <TouchableOpacity
                  key={option}
                  style={[styles.statusRow, selected && { borderColor: palette.fg + '88' }]}
                  onPress={() => onSelect(option)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <View style={[styles.statusDot, { backgroundColor: palette.fg }]} />
                  <Text style={styles.statusRowText}>{TRIP_STATUS_LABELS[option]}</Text>
                  {selected && <Text style={[styles.statusCheck, { color: palette.fg }]}>✓</Text>}
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              style={[styles.statusRow, !trip.status && { borderColor: colors.contacts + '88' }]}
              onPress={() => onSelect(null)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Follow the dates, currently ${TRIP_STATUS_LABELS[derived]}`}
            >
              <View style={[styles.statusDot, { backgroundColor: colors.textMuted }]} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.statusRowText}>Follow the dates</Text>
                <Text style={styles.statusRowMeta}>
                  Currently {TRIP_STATUS_LABELS[derived].toLowerCase()}
                </Text>
              </View>
              {!trip.status && (
                <Text style={[styles.statusCheck, { color: colors.contacts }]}>✓</Text>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export default function TripsScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width: screenWidth } = useWindowDimensions();
  const tabBarScroll = useHideTabBarOnScroll();
  const tabBarSpace = useTabBarSpace();

  const router = useRouter();
  // Set when the Contacts tab links here to show a trip taken together.
  const { tripId } = useLocalSearchParams<{ tripId?: string }>();

  const [trips, setTrips] = useStorage<Trip[]>('we_trips', []);
  const [people] = useStorage<Person[]>('we_people', []);
  const [cities] = useStorage<CityMark[]>('we_cities', []);
  // Read once for the whole grid rather than a hook per card.
  const [packingLists] = useTripPackingLists();
  const [isAdding, setIsAdding] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [statusTripId, setStatusTripId] = useState<string | null>(null);
  const [coverTripId, setCoverTripId] = useState<string | null>(null);
  // Opens on Past: the tab is mostly used to look back over trips already
  // taken, so that's the more useful landing view.
  const [segment, setSegment] = useState<Segment>('past');
  const [search, setSearch] = useState('');

  // Fixed for the life of the screen so unpinned covers stay put while you
  // scroll and search, then rotate to a different favourite next time the app
  // loads. Bucketed by day as well, so a long-running session still refreshes.
  const [coverSeed] = useState(() => Math.floor(Date.now() / 86_400_000) + Math.floor(Math.random() * 1000));

  // Resolved once per render so every card on screen agrees on what "today" is,
  // rather than each one reading the clock separately.
  const today = todayString();

  const openTrip = (id: string) => {
    router.push({ pathname: '/trip/[id]', params: { id } });
  };

  // Arriving from a contact's "trips together" list, which links by id.
  useEffect(() => {
    if (!tripId) return;
    openTrip(tripId);
    // Clear the param afterwards so picking the same trip again later still
    // counts as a change and navigates a second time.
    router.setParams({ tripId: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId]);

  const handleCreate = (trip: Trip) => {
    setTrips(prev => [...prev, trip]);
    setIsAdding(false);
  };

  // null clears the override so the trip goes back to following its dates.
  const handleSetStatus = (id: string, status: TripStatus | null) => {
    setTrips(prev =>
      prev.map(t => {
        if (t.id !== id) return t;
        const { status: _dropped, ...rest } = t;
        return status ? { ...rest, status } : rest;
      })
    );
    setStatusTripId(null);
  };

  /** null unpins, handing the card back to a rotating favourite. */
  const handleSetCover = (id: string, uri: string | null) => {
    setTrips(prev =>
      prev.map(t => {
        if (t.id !== id) return t;
        const { coverPhotoUri: _dropped, ...rest } = t;
        return uri ? { ...rest, coverPhotoUri: uri } : rest;
      })
    );
    setCoverTripId(null);
  };

  const statusTrip = statusTripId
    ? trips.find(t => t.id === statusTripId) ?? null
    : null;
  const coverTrip = coverTripId
    ? trips.find(t => t.id === coverTripId) ?? null
    : null;

  // A trip that's finished is past; anything planned or under way is upcoming.
  const counts = useMemo(() => {
    let upcoming = 0;
    let past = 0;
    trips.forEach(t => {
      if (getTripStatus(t, today) === 'completed') past++;
      else upcoming++;
    });
    return { upcoming, past };
  }, [trips, today]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return trips
      .filter(t => {
        const isPast = getTripStatus(t, today) === 'completed';
        return segment === 'past' ? isPast : !isPast;
      })
      .filter(t => {
        if (!query) return true;
        return (
          t.name.toLowerCase().includes(query) ||
          t.places.some(p => p.label.toLowerCase().includes(query) ||
            p.countryName.toLowerCase().includes(query))
        );
      })
      .sort((a, b) => {
        const aDate = a.startDate || a.createdAt;
        const bDate = b.startDate || b.createdAt;
        return bDate.localeCompare(aDate);
      });
  }, [trips, segment, search, today]);

  const cardWidth = screenWidth - spacing.lg * 2;

  const renderCard = (trip: Trip) => (
    <TripCard
      key={trip.id}
      trip={trip}
      width={cardWidth}
      coverSeed={coverSeed}
      packingItems={findTripPackingList(packingLists, trip.id)?.items ?? null}
      onPress={() => openTrip(trip.id)}
      onLongPress={() => setCoverTripId(trip.id)}
      styles={styles}
      colors={colors}
    />
  );

  return (
    // The import sheet is a @gorhom/bottom-sheet, which needs a provider above
    // whatever opens it.
    <BottomSheetModalProvider>
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={1}>Trips</Text>
          <View style={styles.headerActions}>
            <TouchableOpacity
              onPress={() => setIsImporting(true)}
              activeOpacity={0.7}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Import a booking confirmation"
            >
              <Text style={styles.importBtnText}>📧 Import</Text>
            </TouchableOpacity>
            <ThemeToggle />
            <View style={styles.segment}>
              {(['upcoming', 'past'] as Segment[]).map(value => {
                const active = segment === value;
                const count = value === 'upcoming' ? counts.upcoming : counts.past;
                return (
                  <TouchableOpacity
                    key={value}
                    style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                    onPress={() => setSegment(value)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                      {value === 'upcoming' ? 'Upcoming' : 'Past'}
                    </Text>
                    {active && (
                      <Text style={styles.segmentCount}>
                        {count} {count === 1 ? 'trip' : 'trips'}
                      </Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        <View style={styles.searchRow}>
          <Ionicons name="search-outline" size={16} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search"
            placeholderTextColor={colors.textMuted}
            value={search}
            onChangeText={setSearch}
          />
          {!!search && (
            <TouchableOpacity onPress={() => setSearch('')} hitSlop={10}>
              <Text style={styles.searchClear}>✕</Text>
            </TouchableOpacity>
          )}
        </View>

        <Animated.ScrollView
          {...tabBarScroll}
          contentContainerStyle={styles.grid}
          showsVerticalScrollIndicator={false}
        >
          {visible.length === 0 ? (
            <View style={styles.emptyContainer}>
              <EmptyState
                emoji="🧳"
                title={
                  search
                    ? `No results for "${search}"`
                    : segment === 'past'
                      ? 'No past trips yet'
                      : 'No upcoming trips'
                }
                body={
                  search
                    ? 'Try a different name, city, or country'
                    : 'Tap + to plan a trip, or import your data from the web app'
                }
              />
            </View>
          ) : (
            <View style={styles.cardList}>
              {visible.map(renderCard)}
            </View>
          )}

          <TabBarSpacer />
        </Animated.ScrollView>

        <TouchableOpacity
          style={[styles.fab, { bottom: spacing.xl + tabBarSpace }]}
          onPress={() => setIsAdding(true)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Add a trip"
        >
          <LinearGradient
            colors={gradientColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.fabGradient}
          >
            <Ionicons name="add" size={32} color={darkColors.textPrimary} />
          </LinearGradient>
        </TouchableOpacity>

        {statusTrip && (
          <StatusPicker
            trip={statusTrip}
            today={today}
            onSelect={status => handleSetStatus(statusTrip.id, status)}
            onClose={() => setStatusTripId(null)}
          />
        )}

        {coverTrip && (
          <CoverPickerSheet
            trip={coverTrip}
            onSelect={uri => handleSetCover(coverTrip.id, uri)}
            onClose={() => setCoverTripId(null)}
          />
        )}

        {isAdding && (
          <TripFormSheet
            people={people}
            cities={cities}
            onSave={handleCreate}
            onClose={() => setIsAdding(false)}
          />
        )}

        {/* No trip passed: the review screen asks which one this booking belongs
            to, and "none" is a valid answer there. */}
        {isImporting && <BookingImportSheet onClose={() => setIsImporting(false)} />}
      </SafeAreaView>
    </BottomSheetModalProvider>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },

    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
    },
    // flexShrink so the title gives way rather than pushing the actions off the
    // right edge on a narrow screen.
    title: {
      flexShrink: 1,
      fontFamily: fonts.heading,
      fontSize: 24,
      color: colors.textPrimary,
      letterSpacing: -0.3,
    },
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    importBtnText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textMuted },

    segment: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      padding: 3,
    },
    segmentBtn: {
      paddingHorizontal: spacing.md,
      paddingVertical: 5,
      borderRadius: radius.full,
      alignItems: 'center',
    },
    segmentBtnActive: { backgroundColor: colors.cardBg },
    segmentText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 12,
      color: colors.textMuted,
    },
    segmentTextActive: { color: colors.textPrimary, fontWeight: '600' },
    segmentCount: { fontFamily: fonts.body, fontSize: 9, color: colors.textMuted, fontVariant: ['tabular-nums'] },

    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      marginHorizontal: spacing.lg,
      marginTop: spacing.xs,
      marginBottom: spacing.md,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.full,
      paddingHorizontal: spacing.md,
    },
    searchInput: {
      flex: 1,
      paddingVertical: 10,
      color: colors.textPrimary,
      fontFamily: fonts.body,
      fontSize: 14,
    },
    searchClear: { color: colors.textMuted, fontSize: 13 },

    grid: { paddingHorizontal: spacing.lg, paddingBottom: 96 },
    cardList: { gap: spacing.lg },

    card: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      overflow: 'hidden',
    },
    cover: { width: '100%', overflow: 'hidden' },
    coverImage: { width: '100%', height: '100%' },
    statusBadge: {
      position: 'absolute',
      top: spacing.sm,
      left: spacing.sm,
      borderWidth: 1,
      borderRadius: radius.full,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.2,
      shadowRadius: 4,
      elevation: 2,
    },
    statusBadgeText: { fontFamily: fonts.bodyBold, fontSize: 9, letterSpacing: 0.6, fontWeight: '700' },
    flagRow: {
      position: 'absolute',
      left: spacing.sm,
      bottom: spacing.sm,
      flexDirection: 'row',
      gap: 4,
    },
    dots: {
      position: 'absolute',
      right: spacing.sm,
      bottom: 10,
      flexDirection: 'row',
      gap: 4,
    },
    dot: {
      width: 5,
      height: 5,
      borderRadius: 2.5,
      backgroundColor: 'rgba(255,255,255,0.5)',
    },
    dotActive: { backgroundColor: '#fff' },
    flagBadge: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.7)',
    },
    flagFallback: {
      backgroundColor: colors.glassLight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    flagFallbackText: { fontSize: 10 },
    flagExtra: {
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    flagExtraText: { fontFamily: fonts.bodyBold, fontSize: 9, color: '#fff' },

    cardBody: { padding: spacing.sm, gap: 2 },
    tripName: { fontFamily: fonts.headingMedium, fontSize: 13, color: colors.textPrimary, letterSpacing: -0.2 },
    tripSubtitle: { fontFamily: fonts.body, fontSize: 10, color: colors.textMuted, fontVariant: ['tabular-nums'] },
    statRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 4,
      paddingTop: 4,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
    },
    stat: { alignItems: 'center', flex: 1 },
    statValue: { fontFamily: fonts.bodyBold, fontSize: 11, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    statLabel: { fontFamily: fonts.body, fontSize: 8, color: colors.textMuted, marginTop: 1 },

    packingRow: {
      marginTop: spacing.xs,
      paddingTop: spacing.xs,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
      gap: 4,
    },
    packingText: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, fontVariant: ['tabular-nums'] },
    packingDone: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.visited },
    packingTrack: {
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.wash,
      overflow: 'hidden',
    },
    packingFill: { height: '100%', borderRadius: 2, backgroundColor: colors.visited },

    // `bottom` is set at the call site: it has to clear the tab bar, whose
    // height depends on the safe-area inset.
    fab: {
      position: 'absolute',
      right: spacing.xl,
      width: 56,
      height: 56,
      borderRadius: 28,
      elevation: 6,
      shadowColor: '#000',
      shadowOpacity: 0.3,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
    },
    fabGradient: {
      width: '100%',
      height: '100%',
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },

    emptyContainer: { paddingTop: 40 },
    emptyIcon: { fontSize: 40, marginBottom: 12 },
    emptyTitle: {
      fontFamily: fonts.headingMedium,
      fontSize: 16,
      color: colors.textSecondary,
      marginBottom: 8,
      textAlign: 'center',
    },
    emptyBody: {
      fontFamily: fonts.body,
      fontSize: 13,
      color: colors.textMuted,
      textAlign: 'center',
      lineHeight: 20,
    },

    statusList: { padding: spacing.xl, gap: spacing.sm },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    statusDot: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
    statusRowText: {
      flex: 1,
      fontFamily: fonts.headingMedium,
      fontSize: 14,
      color: colors.textPrimary,
    },
    statusRowMeta: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 1 },
    statusCheck: { fontSize: 15, fontFamily: fonts.bodyBold },
  });
}
