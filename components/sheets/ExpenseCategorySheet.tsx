import { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { EXPENSE_CATEGORIES } from '../../hooks/useExpenses';
import { useTheme } from '../../hooks/useTheme';
import { ExpenseCategory } from '../../shared/types';
import { EXPENSE_CATEGORY_META } from '../../shared/utils/expenses';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { GorhomSheet, GorhomSheetHeader } from './GorhomSheet';

interface ExpenseCategorySheetProps {
  value: ExpenseCategory;
  onSelect: (category: ExpenseCategory) => void;
  onClose: () => void;
}

/** Changes one row's category. Small on purpose — it's a one-tap correction. */
export function ExpenseCategorySheet({ value, onSelect, onClose }: ExpenseCategorySheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <GorhomSheet snapPoints={['40%', '70%']} onClose={onClose} stackBehavior="push">
      <GorhomSheetHeader title="Category" onClose={onClose} />

      <BottomSheetScrollView contentContainerStyle={styles.content}>
        <View style={styles.chipRow}>
          {EXPENSE_CATEGORIES.map(category => {
            const meta = EXPENSE_CATEGORY_META[category];
            const active = category === value;
            return (
              <TouchableOpacity
                key={category}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => onSelect(category)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={meta.label}
              >
                <Text style={styles.chipEmoji}>{meta.emoji}</Text>
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {meta.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </BottomSheetScrollView>
    </GorhomSheet>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    content: { padding: spacing.xl, paddingBottom: 40 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.full,
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    chipActive: { backgroundColor: colors.contactsTint, borderColor: colors.contacts },
    chipEmoji: { fontSize: 14 },
    chipText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textSecondary },
    chipTextActive: { color: colors.contacts },
  });
}
