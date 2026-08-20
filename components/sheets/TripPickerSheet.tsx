import { useMemo } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, TouchableOpacity, ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../hooks/useTheme';
import { Trip, TripStatus } from '../../shared/types';
import { formatDisplayDate } from '../../shared/utils/calendar';
import { TRIP_STATUS_LABELS, getTripStatus, tripStatusPalette } from '../../shared/utils/tripStatus';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { SheetHeader, useFormStyles } from './formControls';

interface TripPickerSheetProps {
  title: string;
  trips: Trip[];
  onSelect: (trip: Trip) => void;
  onClose: () => void;
}

/** Active trips first: whatever is happening now is what's being spent on. */
const STATUS_ORDER: Record<TripStatus, number> = { active: 0, planned: 1, completed: 2 };

/**
 * Picks which trip something belongs to. Used by quick-add, where an expense
 * has no trip around it to inherit one from.
 */
export function TripPickerSheet({ title, trips, onSelect, onClose }: TripPickerSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const ordered = useMemo(() => {
    return trips
      .map(trip => ({ trip, status: getTripStatus(trip) }))
      .sort((a, b) => {
        const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
        if (byStatus !== 0) return byStatus;
        // Most recent first inside a status band; undated trips sink to the
        // bottom of their band rather than jumping the queue.
        return (b.trip.startDate || '').localeCompare(a.trip.startDate || '');
      });
  }, [trips]);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title={title} onClose={onClose} />

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {ordered.map(({ trip, status }) => {
              const palette = tripStatusPalette(status, colors);
              const dates = [trip.startDate, trip.endDate]
                .filter(Boolean)
                .map(formatDisplayDate)
                .join(' → ');

              return (
                <TouchableOpacity
                  key={trip.id}
                  style={styles.row}
                  onPress={() => onSelect(trip)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`${trip.name}, ${TRIP_STATUS_LABELS[status].toLowerCase()}`}
                >
                  <View style={styles.rowText}>
                    <Text style={styles.rowName} numberOfLines={1}>{trip.name}</Text>
                    {!!dates && <Text style={styles.rowDates} numberOfLines={1}>{dates}</Text>}
                  </View>

                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: palette.bg, borderColor: palette.fg + '66' },
                    ]}
                  >
                    <Text style={[styles.badgeText, { color: palette.fg }]}>
                      {TRIP_STATUS_LABELS[status]}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    // flexShrink so a long list scrolls inside the sheet instead of pushing it
    // past the top of the screen.
    list: { flexShrink: 1 },
    listContent: { padding: spacing.xl, paddingTop: spacing.lg, gap: spacing.sm },

    row: {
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
    rowText: { flex: 1, minWidth: 0 },
    rowName: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    rowDates: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 1 },

    badge: {
      borderWidth: 0.5,
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 3,
    },
    badgeText: { fontFamily: fonts.bodyMedium, fontSize: 10 },
  });
}
