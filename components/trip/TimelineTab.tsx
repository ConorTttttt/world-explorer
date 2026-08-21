import { Fragment, useMemo } from 'react';
import type { ReactNode } from 'react';
import {
  View, Text, StyleSheet, Animated, TouchableOpacity, Image, Linking,
} from 'react-native';
import { PhotoGallery } from '../ui/PhotoGallery';
import { StopWeather } from '../ui/StopWeather';
import { TripPackingCard } from '../ui/TripPackingCard';
import { useTheme } from '../../hooks/useTheme';
import {
  Person, TripPackingItem, TripPlace, TripStatus, Trip,
} from '../../shared/types';
import { getFlagUrlForCountryCode } from '../../shared/utils/flags';
import { transportEmoji } from '../../shared/utils/tripPath';
import { getTransportMeta } from '../../shared/utils/transport';
import {
  SpineSection, SpineStop, formatStopDates, formatStopDays, getTripSpine,
} from '../../shared/utils/tripSpine';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

/** How much of the journal shows before it's worth opening the editor. */
const JOURNAL_PREVIEW_LINES = 3;

interface TimelineTabProps {
  trip: Trip;
  people: Person[];
  tripStatus: TripStatus | null;
  packingItems: TripPackingItem[];
  daysToDeparture: number | null;
  /** Drives whether stops show measured weather or seasonal averages. */
  isCompleted: boolean;
  onOpenPacking: () => void;
  onEditTrip: () => void;
  onAddStop: () => void;
  /** Long-press on a stop opens its full editor — dates, transport, companions. */
  onEditStop: (index: number) => void;
  onEditJournal: (index: number) => void;
  onSelectPerson: (personId: string) => void;
  onScroll?: (...args: unknown[]) => void;
  /**
   * Height of the part of the screen header that stays pinned. The scroll view
   * starts below it so the sticky country dividers come to rest against it
   * rather than sliding underneath.
   */
  stickyOffset?: number;
  /** Clears the part of the header that collapses away. */
  contentPaddingTop?: number;
}

type Styles = ReturnType<typeof createStyles>;

/** The sticky country header a run of stops sits under. */
function CountryDivider({ section, styles }: { section: SpineSection; styles: Styles }) {
  return (
    <View style={styles.divider}>
      {section.flagUrl ? (
        <Image
          source={{ uri: section.flagUrl }}
          style={styles.dividerFlag}
          // Flags are 4:3; cropping fills the circle instead of squashing them.
          resizeMode="cover"
          accessibilityLabel={section.countryName}
        />
      ) : (
        <Text style={styles.dividerGlobe}>🌍</Text>
      )}
      <Text style={styles.dividerText} numberOfLines={1}>
        {section.countryName.toUpperCase()}
      </Text>
    </View>
  );
}

/** The transport badge that rides the line between one stop and the next. */
function TransportConnector({ place, styles }: { place: TripPlace; styles: Styles }) {
  const meta = getTransportMeta(place.transportMode);
  return (
    <View style={styles.connector}>
      <View style={styles.spineCol}>
        <View style={styles.spineLine} />
      </View>
      <View style={styles.transportPill}>
        <Text style={styles.transportIcon}>{transportEmoji(place.transportMode)}</Text>
        <Text style={styles.transportText}>
          Arrived by {meta.label.toLowerCase()}
        </Text>
      </View>
    </View>
  );
}

function StopCard({
  stop, companions, isCompleted, onEdit, onEditJournal, onSelectPerson, styles, colors,
}: {
  stop: SpineStop;
  companions: Person[];
  isCompleted: boolean;
  /** Long-press on the stop's title opens the full stop editor. */
  onEdit: () => void;
  onEditJournal: () => void;
  onSelectPerson: (personId: string) => void;
  styles: Styles;
  colors: ColorTokens;
}) {
  const { place } = stop;
  const photos = place.photos ?? [];
  const hasJournal = !!place.journalTitle || !!place.journalEntry;

  // Only country-level stops carry a flag; a city is already under its
  // country's divider, so the pin reads as "a place within it".
  const flagUrl = place.type === 'country'
    ? getFlagUrlForCountryCode(place.countryCode, 'w40')
    : null;

  const openAlbum = () => {
    if (!place.photoAlbumUrl) return;
    // Rejects on a malformed or unhandleable URL; nothing useful to do beyond
    // not crashing, since the link is free text the user typed.
    Linking.openURL(place.photoAlbumUrl).catch(() => {});
  };

  const when = stop.dateFrom && stop.dateTo && stop.dayFrom && stop.dayTo
    ? `${formatStopDays(stop.dayFrom, stop.dayTo)} • ${formatStopDates(stop.dateFrom, stop.dateTo)}`
    : stop.ordinal !== null
      ? `Stop ${stop.ordinal}`
      : null;

  return (
    <View style={styles.stopRow}>
      <View style={styles.spineCol}>
        {/* Absolute, so the line runs the full height of the row whatever the
            card grows to, and the dot punches through it. */}
        <View style={[styles.spineLine, stop.isFirst && styles.spineLineFromDot]} />
        <View style={styles.dot} />
      </View>

      <View style={styles.card}>
        {!!when && <Text style={styles.when}>{when}</Text>}

        {/* Long-press opens the full stop editor — dates, transport, companions
            and photos all live there, and the title is the one part of the
            card with no tap behaviour of its own to conflict with. */}
        <TouchableOpacity
          style={styles.titleRow}
          onLongPress={onEdit}
          delayLongPress={400}
          activeOpacity={0.6}
          accessibilityRole="button"
          accessibilityLabel={`${place.label}, edit stop`}
          accessibilityHint="Long press to edit this stop's dates, transport and companions"
        >
          {flagUrl ? (
            <Image
              source={{ uri: flagUrl }}
              style={styles.titleFlag}
              resizeMode="cover"
              accessibilityLabel={place.countryName}
            />
          ) : (
            <Text style={styles.titleIcon}>📍</Text>
          )}
          <Text style={styles.title} numberOfLines={2}>{place.label}</Text>
        </TouchableOpacity>

        <StopWeather
          lat={place.lat}
          lng={place.lng}
          date={place.date ?? ''}
          useActual={isCompleted}
        />

        {!!place.notes && (
          <Text style={styles.notes} numberOfLines={2}>{place.notes}</Text>
        )}

        {/* The journal reads inline and opens the editor on tap, so there is no
            expanded state to get into first. */}
        <TouchableOpacity
          style={[styles.journal, !hasJournal && styles.journalEmpty]}
          onPress={onEditJournal}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={
            hasJournal
              ? `Edit the journal for ${place.label}`
              : `Write a journal entry for ${place.label}`
          }
        >
          {hasJournal ? (
            <>
              {!!place.journalTitle && (
                <Text style={styles.journalTitle} numberOfLines={1}>
                  {place.journalTitle}
                </Text>
              )}
              {!!place.journalEntry && (
                <Text style={styles.journalBody} numberOfLines={JOURNAL_PREVIEW_LINES}>
                  {place.journalEntry}
                </Text>
              )}
            </>
          ) : (
            <Text style={styles.journalPrompt}>✎ Write about {place.label}…</Text>
          )}
        </TouchableOpacity>

        {photos.length > 0 && (
          <View style={styles.photos}>
            {/* readOnly still opens the full-screen viewer on tap; only the add
                and remove controls are withheld, since editing is the sheet's. */}
            <PhotoGallery photos={photos} readOnly thumbSize={64} />
          </View>
        )}

        {(companions.length > 0 || !!place.photoAlbumUrl) && (
          <View style={styles.footer}>
            {companions.map(person => (
              <TouchableOpacity
                key={person.id}
                style={styles.companionChip}
                onPress={() => onSelectPerson(person.id)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`Open ${person.name}'s contact`}
              >
                {person.photoUri ? (
                  <Image source={{ uri: person.photoUri }} style={styles.companionAvatar} />
                ) : (
                  <Text style={styles.companionEmoji}>{person.emoji}</Text>
                )}
                <Text style={styles.companionName}>{person.name}</Text>
              </TouchableOpacity>
            ))}

            {!!place.photoAlbumUrl && (
              <TouchableOpacity
                style={styles.albumChip}
                onPress={openAlbum}
                activeOpacity={0.7}
                accessibilityRole="link"
                accessibilityLabel={`Open the photo album for ${place.label}`}
              >
                <Text style={[styles.albumText, { color: colors.contacts }]}>📷 Album</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

/**
 * A trip's stops as one continuous vertical story: a timeline spine down the
 * left margin, sticky country dividers grouping the runs of stops within each
 * nation, and each stop's journal and photos readable in place.
 */
export function TimelineTab({
  trip, people, tripStatus, packingItems, daysToDeparture, isCompleted,
  onOpenPacking, onEditTrip, onAddStop, onEditStop, onEditJournal, onSelectPerson,
  onScroll, stickyOffset = 0, contentPaddingTop = 0,
}: TimelineTabProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const sections = useMemo(() => getTripSpine(trip), [trip]);

  const companionsFor = (place: TripPlace): Person[] => {
    // A stop's own list wins when set, so someone who joined for one city only
    // shows against that city; otherwise everyone on the trip was there.
    const ids = place.personIds ?? trip.personIds ?? [];
    return people.filter(person => ids.includes(person.id));
  };

  // Sticky headers have to be direct children of the scroll view, and are named
  // by index — so the children are built as one flat list and the country
  // dividers record where they landed.
  const { nodes, stickyIndices } = useMemo(() => {
    const out: ReactNode[] = [];
    const sticky: number[] = [];

    out.push(
      <View key="actions" style={styles.block}>
        <TouchableOpacity
          style={styles.editBtn}
          onPress={onEditTrip}
          activeOpacity={0.7}
          accessibilityRole="button"
        >
          <Text style={styles.editBtnText}>✎ Edit trip</Text>
        </TouchableOpacity>
      </View>
    );

    if (tripStatus) {
      out.push(
        <View key="packing" style={styles.block}>
          <TripPackingCard
            status={tripStatus}
            items={packingItems}
            daysToGo={daysToDeparture}
            onOpen={onOpenPacking}
          />
        </View>
      );
    }

    sections.forEach(section => {
      if (section.startsUndated) {
        out.push(
          <View key={`overview-${section.key}`} style={styles.block}>
            <Text style={styles.overviewLabel}>Itinerary overview</Text>
            <Text style={styles.overviewHint}>
              Stops with no dates yet, in the order they're planned.
            </Text>
          </View>
        );
      }

      sticky.push(out.length);
      out.push(<CountryDivider key={`divider-${section.key}`} section={section} styles={styles} />);

      out.push(
        <View key={`stops-${section.key}`} style={styles.block}>
          {section.stops.map(stop => (
            <Fragment key={stop.index}>
              {!!stop.place.transportMode && !stop.isFirst && (
                <TransportConnector place={stop.place} styles={styles} />
              )}
              <StopCard
                stop={stop}
                companions={companionsFor(stop.place)}
                isCompleted={isCompleted}
                onEdit={() => onEditStop(stop.index)}
                onEditJournal={() => onEditJournal(stop.index)}
                onSelectPerson={onSelectPerson}
                styles={styles}
                colors={colors}
              />
            </Fragment>
          ))}
        </View>
      );
    });

    if (sections.length === 0) {
      out.push(
        <View key="empty" style={styles.empty}>
          <Text style={styles.emptyIcon}>🗺️</Text>
          <Text style={styles.emptyTitle}>No stops yet</Text>
          <Text style={styles.emptyBody}>
            Add stops to this trip to see them laid out as a timeline.
          </Text>
        </View>
      );
    }

    // The end of the route, so the way to extend it belongs here rather than
    // floating over the page. Centred and grey: it continues the itinerary
    // rather than competing with it.
    out.push(
      <View key="add-stop" style={styles.addStopRow}>
        <TouchableOpacity
          style={styles.addStopBtn}
          onPress={onAddStop}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Add a stop"
          accessibilityHint="Adds another stop to the end of this trip"
        >
          <Text style={styles.addStopIcon}>+</Text>
        </TouchableOpacity>
      </View>
    );

    return { nodes: out, stickyIndices: sticky };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    sections, styles, colors, tripStatus, packingItems, daysToDeparture, isCompleted,
    people, trip.personIds, onOpenPacking, onEditTrip, onAddStop, onEditJournal, onSelectPerson,
  ]);

  return (
    <Animated.ScrollView
      // Starting below the pinned header rather than behind it is what lets the
      // sticky dividers come to rest against its bottom edge.
      style={[styles.scroll, { marginTop: stickyOffset }]}
      contentContainerStyle={[styles.content, { paddingTop: contentPaddingTop }]}
      stickyHeaderIndices={stickyIndices}
      onScroll={onScroll}
      scrollEventThrottle={16}
    >
      {nodes}
    </Animated.ScrollView>
  );
}

/** Width of the spine gutter, and where the line sits inside it. */
const SPINE_WIDTH = 28;
const DOT_SIZE = 10;

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    scroll: { flex: 1 },
    // No horizontal padding: the sticky dividers have to reach both edges to
    // hide the cards passing under them. Each block insets itself instead.
    content: { paddingBottom: 96 },
    block: { paddingHorizontal: spacing.lg },

    editBtn: {
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      paddingVertical: 9,
      alignItems: 'center',
      marginBottom: spacing.md,
    },
    editBtnText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 12,
      color: colors.textSecondary,
    },

    // Opaque, or the stops would scroll visibly through the divider it stuck to.
    divider: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: 10,
      marginTop: spacing.sm,
      backgroundColor: colors.bg,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    dividerFlag: { width: 20, height: 20, borderRadius: 10 },
    dividerGlobe: { fontSize: 15 },
    dividerText: {
      flex: 1,
      minWidth: 0,
      fontFamily: fonts.bodyBold,
      fontSize: 12,
      color: colors.textSecondary,
      letterSpacing: 1,
    },

    overviewLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: 12,
      color: colors.textSecondary,
      letterSpacing: 1,
      textTransform: 'uppercase',
      marginTop: spacing.lg,
    },
    overviewHint: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 2,
    },

    stopRow: { flexDirection: 'row' },
    spineCol: { width: SPINE_WIDTH, alignItems: 'center' },
    spineLine: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: 2,
      borderRadius: 1,
      backgroundColor: colors.hairline,
    },
    // The very first stop has nothing above it, so its line starts at the dot
    // rather than running up off the top of the card.
    spineLineFromDot: { top: 18 },
    dot: {
      width: DOT_SIZE,
      height: DOT_SIZE,
      borderRadius: DOT_SIZE / 2,
      backgroundColor: colors.contacts,
      // Punches a hole in the line behind it, so the dot reads as a station on
      // the route rather than a bead sitting on top of it.
      borderWidth: 3,
      borderColor: colors.bg,
      marginTop: 13,
    },

    card: {
      flex: 1,
      minWidth: 0,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      padding: spacing.md,
      marginTop: spacing.sm,
      marginBottom: spacing.sm,
    },
    when: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.contacts,
      letterSpacing: 0.3,
      marginBottom: 3,
    },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    titleFlag: { width: 20, height: 20, borderRadius: 10 },
    titleIcon: { fontSize: 14 },
    title: {
      flex: 1,
      minWidth: 0,
      fontFamily: fonts.headingMedium,
      fontSize: 15,
      color: colors.textPrimary,
    },
    notes: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textMuted,
      lineHeight: 18,
      marginTop: 8,
    },

    journal: {
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      padding: spacing.md,
      marginTop: 10,
    },
    // Dashed, so an empty journal reads as a slot to fill rather than a card
    // that failed to load.
    journalEmpty: {
      backgroundColor: 'transparent',
      borderStyle: 'dashed',
      borderWidth: 1,
      borderColor: colors.glassBorder,
    },
    journalTitle: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.textPrimary },
    journalBody: {
      fontFamily: fonts.body,
      fontSize: 13,
      color: colors.textSecondary,
      lineHeight: 20,
      marginTop: 3,
    },
    journalPrompt: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },

    photos: { marginTop: 10, marginHorizontal: -2 },

    footer: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
    companionChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts + '44',
      borderRadius: radius.full,
      paddingLeft: 4,
      paddingRight: 10,
      paddingVertical: 3,
    },
    companionAvatar: { width: 18, height: 18, borderRadius: 9 },
    companionEmoji: { fontSize: 13 },
    companionName: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.contacts },
    albumChip: {
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts + '66',
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 3,
      justifyContent: 'center',
    },
    albumText: { fontFamily: fonts.bodyMedium, fontSize: 11 },

    connector: { flexDirection: 'row', alignItems: 'center', minHeight: 34 },
    transportPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      alignSelf: 'flex-start',
      // Pulled back over the spine so the badge sits on the line rather than
      // floating beside it.
      marginLeft: -SPINE_WIDTH / 2 + 2,
      backgroundColor: colors.routeTint,
      borderWidth: 0.5,
      borderColor: colors.route + '44',
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    transportIcon: { fontSize: 12 },
    transportText: { fontFamily: fonts.bodyMedium, color: colors.route, fontSize: 11 },

    // Centred on the page rather than on the spine: it belongs to the itinerary
    // as a whole, not to the last country's run of stops.
    addStopRow: { alignItems: 'center', paddingTop: spacing.lg },
    addStopBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      // The same glass fill and hairline border the Edit trip button uses, so
      // it reads as part of the timeline's own furniture.
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
    },
    // Line height pins the glyph's box on Android, which otherwise sits it low.
    addStopIcon: { fontSize: 22, lineHeight: 26, color: colors.textMuted },

    empty: { alignItems: 'center', paddingTop: 60, paddingHorizontal: spacing.xl },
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
