import { useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import {
  GlobeTripPlace, StopState, transportColor, transportEmoji,
} from '../../shared/utils/tripPath';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

/** Above this many stops the row scrolls instead of squeezing. */
const SCROLL_THRESHOLD = 5;
/** Column width once scrolling — wide enough for a truncated label and a date. */
const STOP_WIDTH = 64;
/** Labels are just captions under a dot; anything longer is noise. */
const LABEL_CHARS = 8;

interface TripScrubberProps {
  places: GlobeTripPlace[];
  /** Each stop's state from the calendar, before any scrubbing. */
  states: StopState[];
  /** The stop the user has scrubbed to, or null while the whole route shows. */
  selectedIndex: number | null;
  onSelectStop: (index: number) => void;
  /** Replays the route from the start. Omitted when there's nothing to replay. */
  onReplay?: () => void;
  /** Stops viewing the trip altogether. */
  onClose?: () => void;
}

function truncate(label: string): string {
  if (label.length <= LABEL_CHARS) return label;
  return label.slice(0, LABEL_CHARS) + '…';
}

/** Strips the year — there's no room for it, and the month/day is the useful bit. */
function shortDate(date: string | null): string {
  if (!date) return '';
  const parsed = new Date(date + 'T00:00:00');
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * The route as a timeline strip: one dot per stop, joined by lines in the
 * colour of the transport that ran between them. Tapping a dot winds the globe
 * back to that point in the trip.
 */
export function TripScrubber({
  places, states, selectedIndex, onSelectStop, onReplay, onClose,
}: TripScrubberProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const scrollable = places.length > SCROLL_THRESHOLD;

  return (
    <View style={styles.panel}>
      {!!onReplay && (
        <TouchableOpacity
          style={styles.action}
          onPress={onReplay}
          activeOpacity={0.7}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Replay the route from the start"
        >
          <Text style={styles.replayIcon}>▶</Text>
        </TouchableOpacity>
      )}

      <ScrollView
        horizontal
        scrollEnabled={scrollable}
        showsHorizontalScrollIndicator={false}
        style={styles.trackScroll}
        contentContainerStyle={[styles.track, !scrollable && styles.trackFill]}
      >
        {places.map((place, i) => {
          // Scrubbing overrides the calendar: the stop you picked is where the
          // route now ends, so it reads as the current one.
          const state: StopState =
            selectedIndex === null
              ? states[i]
              : i === selectedIndex ? 'current' : i < selectedIndex ? 'completed' : 'future';

          // The line on each side belongs to the leg arriving at that stop.
          const arriveColor = transportColor(place.transportMode);
          const nextColor = transportColor(places[i + 1]?.transportMode);
          const date = shortDate(place.date);

          return (
            <TouchableOpacity
              key={i}
              style={[styles.stop, scrollable ? styles.stopFixed : styles.stopFlex]}
              onPress={() => onSelectStop(i)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected: i === selectedIndex }}
              accessibilityLabel={
                `Stop ${i + 1}, ${place.label}${date ? `, ${date}` : ''}. Wind the route to here.`
              }
            >
              <View style={styles.dotRow}>
                <View
                  style={[
                    styles.line,
                    { backgroundColor: i === 0 ? 'transparent' : arriveColor },
                  ]}
                />
                <View
                  style={[
                    styles.dot,
                    state === 'completed' && { backgroundColor: arriveColor },
                    state === 'current' && styles.dotCurrent,
                    state === 'future' && styles.dotFuture,
                  ]}
                />
                <View
                  style={[
                    styles.line,
                    { backgroundColor: i === places.length - 1 ? 'transparent' : nextColor },
                  ]}
                />

                {/* The centre of a leg is the boundary between two columns, so
                    this straddles it — hence the negative offset and the
                    visible overflow on everything above it. */}
                {i < places.length - 1 && (
                  <View style={styles.legIcon} pointerEvents="none">
                    <Text style={styles.legIconText}>
                      {transportEmoji(places[i + 1]?.transportMode)}
                    </Text>
                  </View>
                )}
              </View>

              <Text style={styles.label} numberOfLines={1}>{truncate(place.label)}</Text>
              {!!date && <Text style={styles.date} numberOfLines={1}>{date}</Text>}
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {!!onClose && (
        <TouchableOpacity
          style={styles.action}
          onPress={onClose}
          activeOpacity={0.7}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Stop viewing this trip"
        >
          <Text style={styles.closeIcon}>✕</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    // A row now: the replay and close controls flank the track, so the strip
    // carries the whole trip's chrome and nothing floats over the globe.
    panel: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.glassDark,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      paddingVertical: spacing.md,
      paddingHorizontal: 6,
    },
    action: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // Optically centred: the glyph's own bearing sits it left of centre.
    replayIcon: { color: colors.textSecondary, fontSize: 11, marginLeft: 2 },
    closeIcon: { color: colors.textSecondary, fontSize: 12 },

    trackScroll: { flex: 1 },
    track: { alignItems: 'flex-start' },
    // With few enough stops there's nothing to scroll — spread them instead.
    trackFill: { flexGrow: 1 },
    // overflow visible so the leg emoji can hang over the column edge; Android
    // clips absolutely-positioned children without it.
    stop: { alignItems: 'center', overflow: 'visible' },
    stopFixed: { width: STOP_WIDTH },
    stopFlex: { flex: 1 },

    // Full width so the connecting lines meet across the gap between columns.
    dotRow: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'stretch',
      overflow: 'visible',
    },
    line: { flex: 1, height: 2 },
    legIcon: {
      position: 'absolute',
      // Half its own width past the edge, which lands it on the middle of the
      // leg rather than the end of it.
      right: -9,
      width: 18,
      alignItems: 'center',
      justifyContent: 'center',
      // Sits on the panel's own fill so the connecting line doesn't run
      // straight through the glyph.
      backgroundColor: colors.glassDark,
      borderRadius: 9,
    },
    legIconText: { fontSize: 10, lineHeight: 13 },
    dot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: colors.textMuted,
    },
    dotCurrent: {
      width: 14,
      height: 14,
      borderRadius: 7,
      backgroundColor: colors.textPrimary,
      borderWidth: 2,
      borderColor: colors.contacts,
    },
    dotFuture: {
      backgroundColor: 'transparent',
      borderWidth: 1.5,
      borderColor: colors.textMuted,
    },

    label: {
      fontFamily: fonts.body,
      fontSize: 9,
      color: colors.textMuted,
      marginTop: 6,
      paddingHorizontal: 2,
    },
    date: { fontFamily: fonts.body, fontSize: 8, color: colors.textMuted, marginTop: 1 },
  });
}
