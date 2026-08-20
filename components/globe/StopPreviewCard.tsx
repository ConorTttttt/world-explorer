import { useMemo } from 'react';
import {
  View, Text, StyleSheet, Image, PanResponder, ScrollView, TouchableOpacity,
} from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { Person } from '../../shared/types';
import { GlobeTripPlace, transportEmoji } from '../../shared/utils/tripPath';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

/** Enough of the journal to know which stop this is, without a wall of text. */
const EXCERPT_LINES = 2;

/** Horizontal travel that counts as a swipe rather than a stray drag. */
const SWIPE_THRESHOLD = 45;

interface StopPreviewCardProps {
  stop: GlobeTripPlace;
  /** Every photo on the stop, for the strip. */
  photos: string[];
  /** Contacts recorded as present, already resolved from storage. */
  people: Person[];
  /** Position in the route, one-based, for the heading. */
  position: number;
  total: number;
  onViewJournal: () => void;
  onClose: () => void;
  /** Swiping the card steps the whole map — globe, scrubber and card together. */
  onNext: () => void;
  onPrevious: () => void;
}

/**
 * The collapsed detail sheet that sits directly above the route scrubber.
 *
 * It follows the scrubber rather than being opened: stepping to a stop swings
 * the globe to it and refreshes this card in the same movement, so the map and
 * the detail never disagree about which stop is being looked at.
 */
export function StopPreviewCard({
  stop, photos, people, position, total, onViewJournal, onClose, onNext, onPrevious,
}: StopPreviewCardProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const subtitle = [stop.when, stop.countryName].filter(Boolean).join(' · ');

  /**
   * Claims the gesture only once it's clearly horizontal, and only without the
   * capture phase — so a drag that starts on the photo strip stays with that
   * strip, and the buttons keep their taps.
   */
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > 14 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.6,
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dx <= -SWIPE_THRESHOLD) onNext();
          else if (gesture.dx >= SWIPE_THRESHOLD) onPrevious();
        },
      }),
    [onNext, onPrevious]
  );

  return (
    <View
      style={styles.card}
      {...swipe.panHandlers}
      accessibilityHint="Swipe left or right to move between stops"
    >
      <View style={styles.header}>
        {stop.flagUrl ? (
          <Image
            source={{ uri: stop.flagUrl }}
            style={styles.flag}
            // Flags are 4:3; cropping fills the circle instead of squashing them.
            resizeMode="cover"
            accessibilityLabel={stop.countryName}
          />
        ) : (
          <Text style={styles.flagFallback}>{transportEmoji(stop.transportMode)}</Text>
        )}

        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title} numberOfLines={1}>{stop.label}</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle || `Stop ${position} of ${total}`}
          </Text>
        </View>

        {/* Says where you are in the route, which is also what makes the
            sideways swipe look like something worth trying. */}
        {total > 1 && (
          <View style={styles.counter}>
            <Text style={styles.counterText}>{position} / {total}</Text>
          </View>
        )}

        <TouchableOpacity
          style={styles.closeBtn}
          onPress={onClose}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Hide the stop preview"
        >
          <Text style={styles.closeText}>✕</Text>
        </TouchableOpacity>
      </View>

      {photos.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.photoRow}
        >
          {photos.map((uri, i) => (
            <Image
              key={`${uri}-${i}`}
              source={{ uri }}
              style={styles.photo}
              resizeMode="cover"
              accessibilityLabel={`Photo ${i + 1} from ${stop.label}`}
            />
          ))}
        </ScrollView>
      )}

      {!!stop.journalExcerpt && (
        <Text style={styles.excerpt} numberOfLines={EXCERPT_LINES}>
          {stop.journalExcerpt}
        </Text>
      )}

      {people.length > 0 && (
        <View style={styles.peopleRow}>
          {people.map(person => (
            <View key={person.id} style={styles.personChip}>
              {person.photoUri ? (
                <Image source={{ uri: person.photoUri }} style={styles.personAvatar} />
              ) : (
                <Text style={styles.personEmoji}>{person.emoji}</Text>
              )}
              <Text style={styles.personName} numberOfLines={1}>{person.name}</Text>
            </View>
          ))}
        </View>
      )}

      <TouchableOpacity
        style={styles.journalBtn}
        onPress={onViewJournal}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`Open the journal for ${stop.label}`}
      >
        <Text style={styles.journalBtnText}>View journal</Text>
      </TouchableOpacity>
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.glassDark,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.sm,
    },

    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    flag: { width: 26, height: 26, borderRadius: 13 },
    flagFallback: { fontSize: 18, width: 26, textAlign: 'center' },
    title: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    subtitle: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 1 },
    counter: {
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    counterText: { fontFamily: fonts.bodyMedium, fontSize: 10, color: colors.textMuted },
    closeBtn: {
      width: 26,
      height: 26,
      borderRadius: radius.sm,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeText: { color: colors.textSecondary, fontSize: 12 },

    // Padding on the content, not the strip, so the first and last thumbnails
    // can still scroll clear of the card's edges.
    photoRow: { gap: 6, paddingRight: 2 },
    photo: {
      width: 62,
      height: 62,
      borderRadius: radius.md,
      backgroundColor: colors.wash,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
    },

    excerpt: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textSecondary,
      lineHeight: 18,
    },

    peopleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    personChip: {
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
      maxWidth: 150,
    },
    personAvatar: { width: 18, height: 18, borderRadius: 9 },
    personEmoji: { fontSize: 13 },
    personName: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.contacts },

    journalBtn: {
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts + '66',
      borderRadius: radius.md,
      paddingVertical: 9,
      alignItems: 'center',
    },
    journalBtnText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.contacts },
  });
}
