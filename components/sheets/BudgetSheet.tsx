import { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, TouchableOpacity,
  KeyboardAvoidingView, Platform, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EXPENSE_CATEGORIES } from '../../hooks/useExpenses';
import { useTheme } from '../../hooks/useTheme';
import { ExpenseCategory } from '../../shared/types';
import { CURRENCY_SYMBOLS } from '../../shared/utils/currency';
import { EXPENSE_CATEGORY_META, parseAmountInput } from '../../shared/utils/expenses';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { CurrencyPicker } from '../ui/CurrencyPicker';
import { GradientButton } from '../ui/GradientButton';
import { FormScrollView, SheetHeader, useFormStyles } from './formControls';

export interface BudgetResult {
  /** Null clears the budget — the banner goes back to the "set one" prompt. */
  budget: number | null;
  currency: string;
  categoryBudgets: Partial<Record<ExpenseCategory, number>>;
}

interface BudgetSheetProps {
  budget: number | null;
  /** Falls back to the default currency when the trip has no budget yet. */
  currency: string;
  categoryBudgets: Partial<Record<ExpenseCategory, number>>;
  onSave: (result: BudgetResult) => void;
  onClose: () => void;
}

/** Category caps start collapsed: most trips only set the headline figure. */
export function BudgetSheet({
  budget, currency, categoryBudgets, onSave, onClose,
}: BudgetSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const [selectedCurrency, setSelectedCurrency] = useState(currency);
  const [amount, setAmount] = useState(budget !== null ? String(budget) : '');
  const [showCategories, setShowCategories] = useState(false);

  // Held as text so a half-typed figure doesn't get parsed and rewritten under
  // the cursor; parsed once on save.
  const [categoryText, setCategoryText] = useState<Partial<Record<ExpenseCategory, string>>>(
    () => {
      const initial: Partial<Record<ExpenseCategory, string>> = {};
      EXPENSE_CATEGORIES.forEach(category => {
        const value = categoryBudgets[category];
        if (value !== undefined) initial[category] = String(value);
      });
      return initial;
    }
  );

  const parsedAmount = parseAmountInput(amount);
  const symbol = CURRENCY_SYMBOLS[selectedCurrency] ?? selectedCurrency;

  // Clearing the field is a real choice — it removes the budget — so an empty
  // input saves as null rather than blocking the button.
  const canSave = amount.trim() === '' || parsedAmount !== null;

  const handleSave = () => {
    if (!canSave) return;

    const budgets: Partial<Record<ExpenseCategory, number>> = {};
    EXPENSE_CATEGORIES.forEach(category => {
      const parsed = parseAmountInput(categoryText[category] ?? '');
      // Zero is treated as "not tracking this category", same as blank — a cap
      // of nothing has no useful meaning.
      if (parsed !== null && parsed > 0) budgets[category] = parsed;
    });

    onSave({
      budget: parsedAmount !== null && parsedAmount > 0 ? parsedAmount : null,
      currency: selectedCurrency,
      categoryBudgets: budgets,
    });
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <KeyboardAvoidingView
        style={formStyles.sheetWrap}
        pointerEvents="box-none"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title="Trip Budget" onClose={onClose} />

          <FormScrollView
            style={formStyles.body}
            contentContainerStyle={formStyles.bodyContent}
          >
            {/* Sets the currency every total on this trip is reported in, not
                just the budget's — comparing a budget against spend converted
                into a different currency would be meaningless. */}
            <CurrencyPicker
              label="Trip currency"
              value={selectedCurrency}
              onChange={setSelectedCurrency}
            />

            <View style={formStyles.field}>
              <Text style={formStyles.fieldLabel}>Total budget</Text>
              <View style={styles.amountField}>
                <Text style={styles.amountSymbol}>{symbol}</Text>
                <TextInput
                  style={styles.amountInput}
                  value={amount}
                  onChangeText={setAmount}
                  placeholder="0.00"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                  accessibilityLabel="Total budget amount"
                />
              </View>
              <Text style={styles.hint}>Leave blank to track spend without a target</Text>
            </View>

            <TouchableOpacity
              style={styles.sectionToggle}
              onPress={() => setShowCategories(open => !open)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ expanded: showCategories }}
              accessibilityLabel="Category budgets"
            >
              <Text style={styles.sectionToggleText}>Category Budgets (optional)</Text>
              <Text style={styles.chevron}>{showCategories ? '⌄' : '›'}</Text>
            </TouchableOpacity>

            {showCategories &&
              EXPENSE_CATEGORIES.map(category => {
                const meta = EXPENSE_CATEGORY_META[category];
                return (
                  <View key={category} style={styles.categoryRow}>
                    <Text style={styles.categoryEmoji}>{meta.emoji}</Text>
                    <Text style={styles.categoryLabel} numberOfLines={1}>{meta.label}</Text>

                    <View style={styles.categoryField}>
                      <Text style={styles.categorySymbol}>{symbol}</Text>
                      <TextInput
                        style={styles.categoryInput}
                        value={categoryText[category] ?? ''}
                        onChangeText={text =>
                          setCategoryText(prev => ({ ...prev, [category]: text }))
                        }
                        placeholder="—"
                        placeholderTextColor={colors.textMuted}
                        keyboardType="decimal-pad"
                        accessibilityLabel={`${meta.label} budget`}
                      />
                    </View>
                  </View>
                );
              })}
          </FormScrollView>

          <View style={[formStyles.footer, styles.footerRow]}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onClose}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>

            <GradientButton
              title="Save"
              onPress={handleSave}
              disabled={!canSave}
              wrapperStyle={styles.saveBtnWrap}
              style={styles.saveBtn}
              textStyle={styles.saveBtnText}
            />
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    // Mirrors formControls' `input`, but as a row so the symbol sits inside the
    // border and the figure can be set larger than a normal field.
    amountField: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: 14,
    },
    amountSymbol: { fontFamily: fonts.bodyMedium, fontSize: 20, color: colors.textSecondary },
    amountInput: {
      flex: 1,
      paddingVertical: 12,
      fontFamily: fonts.bodyBold,
      fontSize: 24,
      color: colors.textPrimary,
    },
    hint: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 6 },

    sectionToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingVertical: spacing.md,
      marginTop: spacing.sm,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
    },
    sectionToggleText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    chevron: { color: colors.textMuted, fontSize: 16 },

    categoryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 5,
    },
    categoryEmoji: { fontSize: 15, width: 22, textAlign: 'center' },
    categoryLabel: { flex: 1, minWidth: 0, fontFamily: fonts.body, fontSize: 13, color: colors.textPrimary },
    categoryField: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      width: 104,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.sm,
      paddingHorizontal: 10,
    },
    categorySymbol: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
    categoryInput: {
      flex: 1,
      paddingVertical: 7,
      fontFamily: fonts.body,
      fontSize: 13,
      color: colors.textPrimary,
      textAlign: 'right',
    },

    footerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    cancelBtn: {
      paddingHorizontal: spacing.xl,
      paddingVertical: 13,
      borderRadius: radius.full,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
    },
    cancelBtnText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textSecondary },
    // GradientButton wraps its gradient in a plain TouchableOpacity, so the
    // stretch has to come from the gradient's own style, not a wrapper.
    saveBtnWrap: { flex: 1 },
    saveBtn: { paddingVertical: 13 },
    saveBtnText: { fontSize: 14 },
  });
}
