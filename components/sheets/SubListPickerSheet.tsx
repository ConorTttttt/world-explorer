import { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useTheme } from '../../hooks/useTheme';
import { PackingSubList, TripPackingItem } from '../../shared/types';
import { countNewFromSubList } from '../../shared/utils/packing';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { GorhomSheet, GorhomSheetHeader } from './GorhomSheet';

interface SubListPickerSheetProps {
  subLists: PackingSubList[];
  /** What the trip already holds, so a re-add only tops up what's missing. */
  existingItems: TripPackingItem[];
  onPick: (subList: PackingSubList) => void;
  onClose: () => void;
}

/** Tap one sub-list to copy it onto the trip. */
export function SubListPickerSheet({
  subLists, existingItems, onPick, onClose,
}: SubListPickerSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // How much each would actually contribute given what's already on the trip.
  const newCounts = useMemo(() => {
    const counts = new Map<string, number>();
    subLists.forEach(s => counts.set(s.id, countNewFromSubList(s, existingItems)));
    return counts;
  }, [existingItems, subLists]);

  return (
    <GorhomSheet snapPoints={['50%', '85%']} onClose={onClose}>
      <GorhomSheetHeader title="Add a Sub-list" onClose={onClose} />

      <BottomSheetScrollView contentContainerStyle={styles.content}>
        {subLists.length === 0 ? (
          <Text style={styles.empty}>
            No sub-lists yet. Build one under Settings → Manage Sub-lists and it'll
            show up here.
          </Text>
        ) : (
          subLists.map(subList => {
            const count = subList.items.length;
            const newCount = newCounts.get(subList.id) ?? 0;
            // An empty sub-list has nothing to add either, but calling that
            // "already added" would be a lie — it reads as its own count.
            const allAdded = newCount === 0 && count > 0;

            return (
              <TouchableOpacity
                key={subList.id}
                style={[styles.row, allAdded && styles.rowAdded]}
                onPress={() => onPick(subList)}
                disabled={allAdded}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ disabled: allAdded }}
                accessibilityLabel={
                  allAdded
                    ? `${subList.name}, already added`
                    : `${subList.name}, add ${newCount} item${newCount === 1 ? '' : 's'}`
                }
              >
                <Text style={styles.rowEmoji}>{subList.emoji}</Text>
                <View style={styles.rowText}>
                  <Text style={styles.rowName} numberOfLines={1}>{subList.name}</Text>
                  <Text style={styles.rowMeta}>{count} item{count === 1 ? '' : 's'}</Text>
                </View>
                {allAdded ? (
                  <Text style={styles.addedTag}>Already added</Text>
                ) : (
                  <Text style={styles.rowChevron}>›</Text>
                )}
              </TouchableOpacity>
            );
          })
        )}
      </BottomSheetScrollView>
    </GorhomSheet>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    content: { padding: spacing.xl, gap: spacing.sm, paddingBottom: 40 },
    empty: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    // Dimmed rather than hidden: knowing it's already on the trip is the point.
    rowAdded: { opacity: 0.45 },
    rowEmoji: { fontSize: 22, lineHeight: 28 },
    rowText: { flex: 1, minWidth: 0 },
    rowName: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    rowMeta: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 1 },
    rowChevron: { fontSize: 18, lineHeight: 20, color: colors.textMuted },
    addedTag: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textMuted },
  });
}
