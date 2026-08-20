import { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, ScrollView, TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PackingSubList, TripPackingItem } from '../../shared/types';
import { countNewFromSubList } from '../../shared/utils/packing';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';
import { GradientButton } from '../ui/GradientButton';
import { SheetHeader, useFormStyles } from './formControls';

interface AddFromSubListSheetProps {
  subLists: PackingSubList[];
  /** What the trip already holds, so a re-add only tops up what's missing. */
  existingItems: TripPackingItem[];
  onAdd: (subLists: PackingSubList[]) => void;
  onClose: () => void;
}

/** Pick one or more sub-lists to copy onto the trip. */
export function AddFromSubListSheet({
  subLists, existingItems, onAdd, onClose,
}: AddFromSubListSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // How much each sub-list would actually contribute, given what's already
  // on the trip. Recomputed per render of the sheet, which is cheap and can't
  // go stale while it's open.
  const newCounts = useMemo(() => {
    const counts = new Map<string, number>();
    subLists.forEach(s => counts.set(s.id, countNewFromSubList(s, existingItems)));
    return counts;
  }, [subLists, existingItems]);

  const totalToAdd = selectedIds.reduce((sum, id) => sum + (newCounts.get(id) ?? 0), 0);

  const toggle = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(s => s !== id) : [...prev, id]
    );
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title="Add from Sub-list" onClose={onClose} />

          {subLists.length === 0 ? (
            <Text style={styles.empty}>
              No sub-lists yet. Build one under Settings → Manage Sub-lists and it'll
              show up here.
            </Text>
          ) : (
            <>
              <ScrollView
                style={formStyles.body}
                contentContainerStyle={styles.content}
              >
                {subLists.map(subList => {
                  const selected = selectedIds.includes(subList.id);
                  const newCount = newCounts.get(subList.id) ?? 0;
                  const allAdded = newCount === 0 && subList.items.length > 0;

                  return (
                    <TouchableOpacity
                      key={subList.id}
                      style={[styles.row, selected && styles.rowSelected]}
                      onPress={() => toggle(subList.id)}
                      activeOpacity={0.7}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      accessibilityLabel={`${subList.name}, ${newCount} new item${newCount === 1 ? '' : 's'}`}
                    >
                      <Text style={styles.rowEmoji}>{subList.emoji}</Text>
                      <View style={styles.rowText}>
                        <Text style={styles.rowName} numberOfLines={1}>{subList.name}</Text>
                        <Text style={styles.rowMeta}>
                          {allAdded
                            ? 'Already on this trip'
                            : `${newCount} item${newCount === 1 ? '' : 's'} to add`}
                        </Text>
                      </View>
                      <View style={[styles.check, selected && styles.checkOn]}>
                        {selected && <Text style={styles.checkMark}>✓</Text>}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View style={formStyles.footer}>
                <GradientButton
                  title={totalToAdd === 0 ? 'Add items' : `Add ${totalToAdd} item${totalToAdd === 1 ? '' : 's'}`}
                  onPress={() => onAdd(subLists.filter(s => selectedIds.includes(s.id)))}
                  disabled={totalToAdd === 0}
                  style={styles.addBtn}
                />
              </View>
            </>
          )}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    empty: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      padding: spacing.xl,
    },
    content: { padding: spacing.xl, paddingTop: spacing.lg, gap: spacing.sm },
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
    rowSelected: { borderColor: colors.contacts, backgroundColor: colors.contactsTint },
    rowEmoji: { fontSize: 22, lineHeight: 28 },
    rowText: { flex: 1, minWidth: 0 },
    rowName: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    rowMeta: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 1 },
    check: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkOn: { backgroundColor: colors.contacts, borderColor: colors.contacts },
    // Sits on the blue fill in both themes, so it takes the dark theme's
    // near-white rather than a token that flips to near-black.
    checkMark: { fontFamily: fonts.bodyBold, fontSize: 12, color: darkColors.textPrimary },
    addBtn: { paddingVertical: 14 },
  });
}
