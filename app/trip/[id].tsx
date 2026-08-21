import { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Animated, TouchableOpacity, Alert, useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { ActionSheet } from '../../components/sheets/ActionSheet';
import type { ActionSheetOption } from '../../components/sheets/ActionSheet';
import { BookingImportSheet } from '../../components/sheets/BookingImportSheet';
import { ScanDocumentSheet } from '../../components/sheets/ScanDocumentSheet';
import { StopFormSheet, TripFormSheet } from '../../components/sheets/TripFormSheet';
import { StopJournalSheet } from '../../components/sheets/StopJournalSheet';
import { ImageCropSheet } from '../../components/ui/ImageCropSheet';
import { TripPackingTab } from '../../components/packing/TripPackingTab';
import { ExpensesTab } from '../../components/trip/ExpensesTab';
import { TimelineTab } from '../../components/trip/TimelineTab';
import { HERO_HEIGHT, TripHero } from '../../components/trip/TripHero';
import { TripStatsTab } from '../../components/trip/TripStatsTab';
import { useCollapsingHeader } from '../../hooks/useCollapsingHeader';
import { useStorage } from '../../hooks/useStorage';
import { useTripPackingLists } from '../../hooks/usePacking';
import { useTheme } from '../../hooks/useTheme';
import { CityMark, Person, Trip, TripPlace } from '../../shared/types';
import { daysUntil } from '../../shared/utils/dates';
import { findTripPackingList } from '../../shared/utils/packing';
import { unionStopCompanions } from '../../shared/utils/people';
import { discardCover, persistCover, pickRawCoverPhoto } from '../../shared/utils/tripCover';
import { getNextStopDefaultDate } from '../../shared/utils/tripSpine';
import { getTripStatus, todayString } from '../../shared/utils/tripStatus';
import { ColorTokens, fonts, gradientColors, radius, spacing } from '../../theme';

/**
 * The four sides of a trip: what happened, what to bring, what it cost, and
 * what it all added up to.
 */
type Tab = 'timeline' | 'packing' | 'expenses' | 'stats';

const TABS: { value: Tab; label: string }[] = [
  { value: 'timeline', label: '📅 Timeline' },
  { value: 'packing', label: '🎒 Packing' },
  { value: 'expenses', label: '💰 Expenses' },
  { value: 'stats', label: '📊 Stats' },
];

/** Deep links (from the trip card's packing shortcut) name the tab to open on. */
function initialTab(param: string | undefined): Tab {
  return TABS.some(t => t.value === param) ? (param as Tab) : 'timeline';
}

/**
 * Rough header height for the first frame, before it's measured: the picture
 * plus the name card and the tab row. Only has to be close — being out by a few
 * pixels for one frame is invisible, where starting at zero is a visible jump.
 */
const ESTIMATED_HEADER_HEIGHT = HERO_HEIGHT + 130;

export default function TripDetailScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const insets = useSafeAreaInsets();

  // `tab` lets other screens deep-link straight to one half of the trip.
  const { id, tab } = useLocalSearchParams<{ id?: string; tab?: string }>();
  const [trips, setTrips, tripsLoaded] = useStorage<Trip[]>('we_trips', []);
  const [people] = useStorage<Person[]>('we_people', []);
  const [cities] = useStorage<CityMark[]>('we_cities', []);
  const [packingLists] = useTripPackingLists();

  const [activeTab, setActiveTab] = useState<Tab>(() => initialTab(tab));
  const [isEditingTrip, setIsEditingTrip] = useState(false);
  const [journalIndex, setJournalIndex] = useState<number | null>(null);
  const [coverMenuOpen, setCoverMenuOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  /**
   * Which way a booking is being added, if either. Scanning and pasting are the
   * same job, so they share one button in the header and one piece of state —
   * the scan sheet offers pasting as its way out.
   */
  const [importMode, setImportMode] = useState<'scan' | 'paste' | null>(null);
  const [addingStop, setAddingStop] = useState(false);
  /** Index into trip.places of the stop being edited from a long-press, if any. */
  const [editingStopIndex, setEditingStopIndex] = useState<number | null>(null);
  // The just-picked, not-yet-cropped cover photo. Its presence is what puts
  // the crop sheet on screen.
  const [croppingCover, setCroppingCover] = useState<string | null>(null);
  const { width: screenWidth } = useWindowDimensions();

  // The picture slides away, but stops short of the status bar inset so the
  // pinned card never ends up underneath the clock. What stays behind the
  // status bar is the darkest end of the hero's scrim, which the light status
  // bar glyphs read against cleanly.
  const collapseDistance = Math.max(0, HERO_HEIGHT - insets.top);
  const header = useCollapsingHeader(collapseDistance, ESTIMATED_HEADER_HEIGHT);

  // What's left of the header once the picture has gone: the status bar strip,
  // the name card and the tab row. The timeline starts below this so its sticky
  // country dividers pin against it instead of disappearing behind it.
  const pinnedHeaderHeight = Math.max(0, header.headerHeight - collapseDistance);

  const trip = id ? trips.find(t => t.id === id) ?? null : null;

  /**
   * Each tab has its own scroll view, mounted fresh at the top, so the header
   * has to come back open with it — otherwise it stays collapsed over content
   * that is already scrolled to zero.
   */
  const switchTab = useCallback(
    (next: Tab) => {
      setActiveTab(next);
      header.reset();
    },
    [header]
  );

  const tripStatus = trip ? getTripStatus(trip) : null;

  // Finished trips can show what the weather actually did; anything still to
  // come only has seasonal averages to go on.
  const tripCompleted = tripStatus === 'completed';

  const packingItems = trip
    ? findTripPackingList(packingLists, trip.id)?.items ?? []
    : [];
  const daysToDeparture = trip?.startDate
    ? daysUntil(trip.startDate, todayString())
    : null;

  /** Writes a patch into one stop of this trip and persists it. */
  const updatePlace = (index: number, patch: Partial<TripPlace>) => {
    setTrips(prev =>
      prev.map(t =>
        t.id === id
          ? { ...t, places: t.places.map((p, i) => (i === index ? { ...p, ...patch } : p)) }
          : t
      )
    );
  };

  const patchTrip = (patch: Partial<Trip>) => {
    setTrips(prev => prev.map(t => (t.id === id ? { ...t, ...patch } : t)));
  };

  const handleUpdateTrip = (updated: Trip) => {
    setTrips(prev => prev.map(t => (t.id === updated.id ? updated : t)));
    setIsEditingTrip(false);
  };

  /**
   * Appends a stop from the quick-add button. Stops are stored in travel order,
   * so a new one goes on the end — reordering is the trip form's job.
   *
   * Anyone tagged at the stop joins the trip's own companion list, the same way
   * the trip form does it, so a contact tagged here doesn't get dropped the next
   * time the trip is saved.
   */
  const handleAddStop = (place: TripPlace) => {
    setTrips(prev =>
      prev.map(t =>
        t.id === id
          ? {
              ...t,
              places: [...t.places, place],
              personIds: unionStopCompanions(t.personIds, [place]),
            }
          : t
      )
    );
    setAddingStop(false);
  };

  /**
   * Replaces one stop in place, from the long-press editor. Same companion
   * union as adding a stop — tagging someone here should still keep them on
   * the trip's own list.
   */
  const handleEditStop = (place: TripPlace) => {
    if (editingStopIndex === null) return;
    const index = editingStopIndex;
    setTrips(prev =>
      prev.map(t =>
        t.id === id
          ? {
              ...t,
              places: t.places.map((p, i) => (i === index ? place : p)),
              personIds: unionStopCompanions(t.personIds, [place]),
            }
          : t
      )
    );
    setEditingStopIndex(null);
  };

  const applyCoverAction = async (key: string) => {
    const previous = trip?.coverPhotoUri;

    if (key === 'photo') {
      const uri = await pickRawCoverPhoto();
      // Cancelled or refused — leave the existing cover alone.
      if (!uri) return;
      // Cropping happens before this becomes the trip's actual cover —
      // handleCoverCropped finishes the job once the person confirms.
      setCroppingCover(uri);
      return;
    }

    if (key === 'map') {
      // Deliberately keeps coverPhotoUri, so switching back to the photo later
      // doesn't mean picking it again.
      patchTrip({ heroMode: 'map' });
      return;
    }

    if (key === 'remove') {
      discardCover(previous);
      patchTrip({ coverPhotoUri: null, heroMode: 'map' });
    }
  };

  const handleCoverCropped = (croppedUri: string) => {
    setCroppingCover(null);
    // Only ever deletes a file this screen copied in, so a journal photo
    // pinned as the cover survives being replaced here.
    discardCover(trip?.coverPhotoUri);
    patchTrip({ coverPhotoUri: persistCover(croppedUri), heroMode: 'photo' });
  };

  const handleCoverAction = (key: string) => {
    setCoverMenuOpen(false);
    applyCoverAction(key).catch(console.error);
  };

  const coverOptions: ActionSheetOption[] = [
    {
      key: 'photo',
      label: 'Use a Photo',
      icon: '🖼️',
      hint: 'Pick a cover from your photo library',
    },
    {
      key: 'map',
      label: 'Use Route Map',
      icon: '🗺️',
      hint: 'Show this trip’s stops on satellite',
    },
  ];
  if (trip?.coverPhotoUri) {
    coverOptions.push({
      key: 'remove',
      label: 'Remove Photo',
      icon: '🗑️',
      hint: 'Delete the cover and go back to the map',
      destructive: true,
    });
  }

  const confirmDelete = () => {
    if (!trip) return;
    Alert.alert(
      `Delete ${trip.name}?`,
      'This trip will be removed permanently. Contacts on it are not deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            discardCover(trip.coverPhotoUri);
            setTrips(prev => prev.filter(t => t.id !== id));
            router.back();
          },
        },
      ]
    );
  };

  const journalPlace = journalIndex !== null ? trip?.places[journalIndex] ?? null : null;

  return (
    // The packing sheets are @gorhom/bottom-sheet, which needs a provider above
    // whatever opens them.
    <BottomSheetModalProvider>
      {/* No top safe-area edge: the hero runs behind the status bar by design,
          and insets the controls floating on it instead. */}
      <View style={styles.container}>
        {/* Overrides the root bar for this screen only, and unwinds on the way
            out. Always light: the hero is a photo or satellite imagery under a
            dark scrim in both themes, so the light theme's dark glyphs would
            be lost on it. */}
        <StatusBar style="light" translucent backgroundColor="transparent" />

        {/* The content layer comes first so the header paints over it.
            Nothing is rendered as "missing" until storage has actually loaded,
            otherwise the first frame always claims the trip doesn't exist. */}
        {!tripsLoaded ? (
          <View style={styles.centered} />
        ) : !trip ? (
          <View style={[styles.centered, { paddingTop: insets.top + 80 }]}>
            <Text style={styles.emptyIcon}>🧳</Text>
            <Text style={styles.emptyTitle}>Trip not found</Text>
            <Text style={styles.emptyBody}>
              It may have been deleted. Head back to the Trips tab to pick another.
            </Text>
          </View>
        ) : activeTab === 'packing' ? (
          <TripPackingTab
            tripId={trip.id}
            onScroll={header.onScroll}
            contentPaddingTop={header.headerHeight}
          />
        ) : activeTab === 'expenses' ? (
          <ExpensesTab
            trip={trip}
            onScroll={header.onScroll}
            contentPaddingTop={header.headerHeight}
          />
        ) : activeTab === 'stats' ? (
          <TripStatsTab
            trip={trip}
            onScroll={header.onScroll}
            contentPaddingTop={header.headerHeight}
          />
        ) : (
          <TimelineTab
            trip={trip}
            people={people}
            tripStatus={tripStatus}
            packingItems={packingItems}
            daysToDeparture={daysToDeparture}
            isCompleted={tripCompleted}
            onOpenPacking={() => switchTab('packing')}
            onEditTrip={() => setIsEditingTrip(true)}
            onAddStop={() => setAddingStop(true)}
            onEditStop={setEditingStopIndex}
            onEditJournal={setJournalIndex}
            onSelectPerson={personId =>
              router.navigate({ pathname: '/contacts', params: { personId } })
            }
            onScroll={header.onScroll}
            stickyOffset={pinnedHeaderHeight}
            contentPaddingTop={collapseDistance}
          />
        )}

        {/* The header floats over the content and slides up with it, so the
            picture scrolls away while the name and the tabs stay reachable. */}
        {trip ? (
          <Animated.View
            style={[styles.header, { transform: [{ translateY: header.translateY }] }]}
            onLayout={header.onHeaderLayout}
          >
            <TripHero
              trip={trip}
              onBack={() => router.back()}
              onOpenCoverMenu={() => setCoverMenuOpen(true)}
              onOpenImport={() => setImportMode('scan')}
              onOpenDocuments={() =>
                router.push({ pathname: '/trip/[id]/documents', params: { id: trip.id } })
              }
              onOpenOptions={() => setOptionsOpen(true)}
            />

            <View style={styles.tabBar}>
              {TABS.map(({ value, label }) => {
                const active = activeTab === value;
                return (
                  <TouchableOpacity
                    key={value}
                    style={[styles.tab, active && styles.tabActive]}
                    onPress={() => switchTab(value)}
                    activeOpacity={0.7}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.tabText, active && styles.tabTextActive]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Animated.View>
        ) : (
          // No hero without a trip, but the way back still has to exist — the
          // stack header is hidden on this route.
          <View style={[styles.fallbackHeader, { paddingTop: insets.top + spacing.lg }]}>
            <TouchableOpacity
              style={styles.backBtn}
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={8}
            >
              <Text style={styles.backBtnText}>‹</Text>
            </TouchableOpacity>
            <Text style={styles.tripName}>Trip</Text>
          </View>
        )}

        {/* Only where the corner is free: Packing parks its add toolbar there
            and Expenses has a FAB of its own, so a second one would land on
            top of them. */}
        {!!trip && (activeTab === 'timeline' || activeTab === 'stats') && (
          <TouchableOpacity
            style={[styles.fab, { bottom: insets.bottom + spacing.xl }]}
            onPress={() => router.navigate({ pathname: '/', params: { tripId: trip.id } })}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={`View ${trip.name} on the map`}
          >
            <LinearGradient
              colors={gradientColors}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.fabGradient}
            >
              <Text style={styles.fabIcon}>🌍</Text>
            </LinearGradient>
          </TouchableOpacity>
        )}

        {coverMenuOpen && (
          <ActionSheet
            title="Trip Cover"
            options={coverOptions}
            onSelect={handleCoverAction}
            onClose={() => setCoverMenuOpen(false)}
          />
        )}

        {croppingCover && (
          <ImageCropSheet
            uri={croppingCover}
            // Matches the hero's own proportions, so what's framed here is
            // exactly what shows once the picture is saved as the cover.
            aspect={screenWidth / HERO_HEIGHT}
            onConfirm={handleCoverCropped}
            onCancel={() => setCroppingCover(null)}
          />
        )}

        {optionsOpen && (
          <ActionSheet
            title="Trip Options"
            options={[
              {
                key: 'jetlag',
                label: 'Jetlag Plan',
                icon: '✈️',
                hint: 'A light and sleep schedule for the timezone shift',
              },
              {
                key: 'delete',
                label: 'Delete Trip',
                icon: '🗑️',
                hint: 'Removes the trip permanently. Contacts on it are kept.',
                destructive: true,
              },
            ]}
            onSelect={key => {
              setOptionsOpen(false);

              if (key === 'jetlag' && id) {
                router.push({ pathname: '/trip/jetlag', params: { tripId: id } });
                return;
              }

              // Waits for the sheet to come down first: an alert raised while a
              // modal is still on screen can be swallowed outright.
              if (key === 'delete') requestAnimationFrame(confirmDelete);
            }}
            onClose={() => setOptionsOpen(false)}
          />
        )}

        {journalPlace && journalIndex !== null && (
          <StopJournalSheet
            place={journalPlace}
            onChange={patch => updatePlace(journalIndex, patch)}
            onClose={() => setJournalIndex(null)}
          />
        )}

        {isEditingTrip && !!trip && (
          <TripFormSheet
            trip={trip}
            people={people}
            cities={cities}
            onSave={handleUpdateTrip}
            onClose={() => setIsEditingTrip(false)}
          />
        )}

        {(addingStop || editingStopIndex !== null) && !!trip && (
          <StopFormSheet
            people={people}
            cities={cities}
            tripPersonIds={trip.personIds}
            // Only a brand-new stop needs a calendar default — an existing
            // one already has its own dates to show.
            previousStopEnd={
              editingStopIndex === null
                ? getNextStopDefaultDate(trip.places, trip.startDate)
                : undefined
            }
            place={editingStopIndex !== null ? trip.places[editingStopIndex] : undefined}
            onSave={editingStopIndex !== null ? handleEditStop : handleAddStop}
            onClose={() => {
              setAddingStop(false);
              setEditingStopIndex(null);
            }}
          />
        )}

        {/* Opened from a trip, so that trip is where the booking lands — the
            review screen shows it pinned rather than asking again. */}
        {importMode === 'scan' && !!trip && (
          <ScanDocumentSheet
            preSelectedTripId={trip.id}
            onPasteInstead={() => setImportMode('paste')}
            onClose={() => setImportMode(null)}
          />
        )}

        {importMode === 'paste' && !!trip && (
          <BookingImportSheet
            preSelectedTripId={trip.id}
            onClose={() => setImportMode(null)}
          />
        )}
      </View>
    </BottomSheetModalProvider>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },

    // Floats over the content so it can slide up out of the way. Opaque, or the
    // content passing underneath would show through the gap the picture leaves
    // behind the status bar once it has collapsed.
    header: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      backgroundColor: colors.bg,
    },

    fallbackHeader: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      backgroundColor: colors.bg,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing.lg,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    backBtn: {
      width: 34,
      height: 34,
      borderRadius: radius.md,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    backBtnText: {
      color: colors.textSecondary,
      fontSize: 22,
      lineHeight: 24,
      marginTop: -2,
    },
    tripName: { fontFamily: fonts.heading, fontSize: 20, color: colors.textPrimary },

    tabBar: {
      flexDirection: 'row',
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    tab: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: spacing.md,
      // Transparent rather than absent, so switching tabs doesn't shift the
      // row by the height of the underline.
      borderBottomWidth: 2,
      borderBottomColor: 'transparent',
    },
    tabActive: { borderBottomColor: colors.contacts },
    tabText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textMuted },
    tabTextActive: { fontFamily: fonts.headingMedium, color: colors.textPrimary },

    // Matches the Expenses tab's own button, so the two never read as two
    // different kinds of control depending on which tab you're on.
    fab: {
      position: 'absolute',
      right: spacing.xl,
      width: 56,
      height: 56,
      borderRadius: 28,
      // Elevation rather than the shadow* props: those need a colour, and the
      // only honest one is a raw black this palette has no token for.
      elevation: 6,
    },
    fabGradient: {
      width: '100%',
      height: '100%',
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    fabIcon: { fontSize: 24 },

    centered: { alignItems: 'center', paddingTop: 80, paddingHorizontal: spacing.xl },
    emptyIcon: { fontSize: 40, marginBottom: 12 },
    emptyTitle: {
      fontFamily: fonts.headingMedium,
      fontSize: 16,
      color: colors.textSecondary,
      marginBottom: 8,
    },
    emptyBody: {
      fontFamily: fonts.body,
      fontSize: 13,
      color: colors.textMuted,
      textAlign: 'center',
      lineHeight: 20,
    },
  });
}
