import { useMemo } from 'react';
import { Text, StyleSheet, TouchableOpacity } from 'react-native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useTheme } from '../../hooks/useTheme';
import { TripPlace } from '../../shared/types';
import { formatExpenseDay } from '../../shared/utils/expenses';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { GorhomSheet, GorhomSheetHeader } from './GorhomSheet';

interface ExpenseStopSheetProps {
  places: TripPlace[];
  /** The label currently chosen, or null for "no stop". */
  value: string | null;
  onSelect: (stopLabel: string | null) => void;
  onClose: () => void;
}

/** Tags an expense to one of the trip's stops. */
export function ExpenseStopSheet({ places, value, onSelect, onClose }: ExpenseStopSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // Stops are listed by label, so a trip passing back through a city shows it
  // once — the first entry's date is the one that dates the row.
  const stops = useMemo(() => {
    const seen = new Map<string, TripPlace>();
    places.forEach(place => {
      if (place.label && !seen.has(place.label)) seen.set(place.label, place);
    });
    return Array.from(seen.values());
  }, [places]);

  return (
    <GorhomSheet snapPoints={['50%', '85%']} onClose={onClose} stackBehavior="push">
      <GorhomSheetHeader title="Where" onClose={onClose} />

      <BottomSheetScrollView contentContainerStyle={styles.content}>
        {stops.length === 0 ? (
          <Text style={styles.empty}>
            This trip has no stops yet. Add them on the Timeline tab and they'll show
            up here.
          </Text>
        ) : (
          <>
            <TouchableOpacity
              style={[styles.row, value === null && styles.rowSelected]}
              onPress={() => onSelect(null)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected: value === null }}
            >
              <Text style={styles.emoji}>·</Text>
              <Text style={[styles.label, value === null && styles.labelSelected]}>
                No stop
              </Text>
            </TouchableOpacity>

            {stops.map(place => {
              const selected = place.label === value;
              return (
                <TouchableOpacity
                  key={place.label}
                  style={[styles.row, selected && styles.rowSelected]}
                  onPress={() => onSelect(place.label)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={place.label}
                >
                  <Text style={styles.emoji}>{place.type === 'city' ? '📍' : '🌍'}</Text>
                  <Text
                    style={[styles.label, selected && styles.labelSelected]}
                    numberOfLines={1}
                  >
                    {place.label}
                  </Text>
                  {!!place.date && (
                    <Text style={styles.date}>{formatExpenseDay(place.date)}</Text>
                  )}
                </TouchableOpacity>
              );
            })}
          </>
        )}
      </BottomSheetScrollView>
    </GorhomSheet>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    content: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: 40 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
    },
    rowSelected: { backgroundColor: colors.contactsTint },
    emoji: { fontSize: 15, width: 20, textAlign: 'center' },
    label: { flex: 1, minWidth: 0, fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    labelSelected: { fontFamily: fonts.bodyMedium, color: colors.contacts },
    date: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted },
    empty: { fontFamily: fonts.body, fontSize: 13, lineHeight: 20, color: colors.textMuted },
  });
}
