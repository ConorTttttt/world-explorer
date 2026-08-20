import { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { TripPackingItem, TripStatus } from '../../shared/types';
import { getPackingProgress } from '../../shared/utils/packing';
import { tripStatusPalette } from '../../shared/utils/tripStatus';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

/** How many unpacked items the prominent card names before trailing off. */
const PREVIEW_COUNT = 3;

interface TripPackingCardProps {
  status: TripStatus;
  items: TripPackingItem[];
  /** Days until departure; null when the trip has no usable start date. */
  daysToGo: number | null;
  onOpen: () => void;
}

function countdownLabel(daysToGo: number | null): string | null {
  if (daysToGo === null || daysToGo < 0) return null;
  if (daysToGo === 0) return 'Leaves today';
  if (daysToGo === 1) return 'Leaves tomorrow';
  return `In ${daysToGo} days`;
}

/**
 * A trip's packing list, summarised on the trip detail screen.
 *
 * Weight follows the trip's status: a trip you still have to pack for gets a
 * full card with progress and a nudge, one that's over gets a single muted line
 * — and nothing at all if it was never packed, since there's no longer anything
 * to act on.
 */
export function TripPackingCard({ status, items, daysToGo, onOpen }: TripPackingCardProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const progress = useMemo(() => getPackingProgress(items), [items]);
  const isPast = status === 'completed';

  if (isPast && items.length === 0) return null;

  if (isPast) {
    return (
      <TouchableOpacity
        style={styles.compactRow}
        onPress={onOpen}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Packing list, ${progress.packed} of ${progress.total} packed`}
      >
        <Text style={styles.compactText} numberOfLines={1}>
          🎒 Packing · {progress.remaining === 0
            ? `all ${progress.total} packed`
            : `${progress.packed}/${progress.total} packed`}
        </Text>
        <Text style={styles.compactChevron}>›</Text>
      </TouchableOpacity>
    );
  }

  const accent = tripStatusPalette(status, colors).fg;
  const countdown = countdownLabel(daysToGo);

  if (items.length === 0) {
    return (
      <View style={[styles.card, { borderColor: accent + '55' }]}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>🎒 Packing</Text>
          {!!countdown && (
            <Text style={[styles.countdown, { color: accent }]}>{countdown}</Text>
          )}
        </View>

        <Text style={styles.emptyBody}>
          Nothing on the list yet. Pull in a sub-list you've already built, or add
          items as you think of them.
        </Text>

        <TouchableOpacity
          style={[styles.cta, { backgroundColor: colors.contactsTint }]}
          onPress={onOpen}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Start the packing list for this trip"
        >
          <Text style={styles.ctaText}>Start packing</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const nextUp = items.filter(i => !i.isChecked).slice(0, PREVIEW_COUNT);
  const overflow = progress.remaining - nextUp.length;

  return (
    <View style={[styles.card, { borderColor: accent + '55' }]}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>🎒 Packing</Text>
        {!!countdown && (
          <Text style={[styles.countdown, { color: accent }]}>{countdown}</Text>
        )}
      </View>

      <Text style={styles.progressText}>
        <Text style={[styles.progressCount, { color: accent }]}>
          {progress.packed}
        </Text>
        {` of ${progress.total} packed`}
      </Text>

      <View style={styles.track}>
        <View
          style={[styles.fill, { width: `${progress.ratio * 100}%`, backgroundColor: accent }]}
        />
      </View>

      {progress.remaining === 0 ? (
        <Text style={styles.allDone}>Everything's ticked off. Have a good trip.</Text>
      ) : (
        <Text style={styles.preview} numberOfLines={2}>
          Still to pack: {nextUp.map(i => i.label).join(' · ')}
          {overflow > 0 ? ` +${overflow} more` : ''}
        </Text>
      )}

      <TouchableOpacity
        style={styles.openRow}
        onPress={onOpen}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Open packing list, ${progress.packed} of ${progress.total} packed`}
      >
        <Text style={styles.openText}>Open packing list</Text>
        <Text style={styles.openChevron}>›</Text>
      </TouchableOpacity>
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.cardBg,
      borderWidth: 1,
      borderRadius: radius.lg,
      padding: spacing.lg,
      marginBottom: spacing.xl,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    title: { fontFamily: fonts.heading, fontSize: 15, color: colors.textPrimary },
    countdown: { fontFamily: fonts.bodyMedium, fontSize: 11 },

    progressText: {
      fontFamily: fonts.body,
      fontSize: 13,
      color: colors.textSecondary,
      marginTop: 10,
      marginBottom: 6,
    },
    progressCount: { fontFamily: fonts.bodyBold, fontSize: 15 },
    track: { height: 6, borderRadius: 3, backgroundColor: colors.wash, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 3 },

    preview: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textMuted,
      marginTop: 10,
    },
    allDone: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.visited,
      marginTop: 10,
    },
    emptyBody: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textMuted,
      marginTop: 6,
    },

    cta: {
      alignSelf: 'flex-start',
      borderRadius: radius.full,
      paddingHorizontal: spacing.lg,
      paddingVertical: 8,
      marginTop: spacing.md,
    },
    ctaText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.contacts },

    openRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
    },
    openText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.contacts },
    openChevron: { fontSize: 18, lineHeight: 20, color: colors.contacts },

    // The past-trip treatment: one quiet line, no progress, no nudge.
    compactRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      backgroundColor: colors.wash,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      marginBottom: spacing.lg,
    },
    compactText: { flex: 1, fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
    compactChevron: { fontSize: 16, lineHeight: 18, color: colors.textMuted },
  });
}
