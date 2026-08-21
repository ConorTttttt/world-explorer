import { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { EXPENSE_CATEGORIES, getSpentByCategory } from '../../hooks/useExpenses';
import { useTheme } from '../../hooks/useTheme';
import { ExpenseCategory, TripExpense } from '../../shared/types';
import { formatAmount } from '../../shared/utils/currency';
import { EXPENSE_CATEGORY_META, budgetToneColor, getBudgetProgress } from '../../shared/utils/expenses';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

interface CategoryBudgetListProps {
  expenses: TripExpense[];
  currency: string;
  /** Only categories with a cap set here are shown — this is the "where do I
   *  stand" list, not a breakdown of every category spent in. */
  categoryBudgets: Partial<Record<ExpenseCategory, number>>;
}

/**
 * Per-category caps against what's actually been spent, so "which categories
 * am I over budget in" has a single place to look rather than adding up rows
 * in the expense list by eye. Only categories with a cap set in the budget
 * sheet appear — the overall spend already covers everything else.
 */
export function CategoryBudgetList({ expenses, currency, categoryBudgets }: CategoryBudgetListProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // Collapsed by default: the over-budget count in the header already answers
  // "am I fine" at a glance, and a trip with several caps set would otherwise
  // push the expense list itself below the fold every time the tab opens.
  const [expanded, setExpanded] = useState(false);

  const spentByCategory = useMemo(() => getSpentByCategory(expenses), [expenses]);

  // Trip order (EXPENSE_CATEGORIES), not insertion order into categoryBudgets,
  // so the list reads the same way the budget sheet's own rows do.
  const rows = EXPENSE_CATEGORIES
    .filter(category => (categoryBudgets[category] ?? 0) > 0)
    .map(category => {
      const budget = categoryBudgets[category] as number;
      const spent = spentByCategory[category] ?? 0;
      return { category, budget, spent, progress: getBudgetProgress(budget, spent) };
    });

  if (rows.length === 0) return null;

  const overCount = rows.filter(r => r.progress.isOver).length;

  return (
    <View style={styles.card}>
      <TouchableOpacity
        style={styles.header}
        onPress={() => setExpanded(e => !e)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={
          `Category budgets. ${overCount > 0 ? `${overCount} over budget. ` : ''}` +
          (expanded ? 'Collapse.' : 'Expand.')
        }
      >
        <Text style={styles.title}>Category Budgets</Text>
        <View style={styles.headerRight}>
          {overCount > 0 && (
            <Text style={styles.overCount}>
              {overCount} over budget
            </Text>
          )}
          <Text style={styles.chevron}>{expanded ? '⌄' : '›'}</Text>
        </View>
      </TouchableOpacity>

      {expanded && (
        <View style={styles.rows}>
          {rows.map(({ category, budget, spent, progress }) => {
            const meta = EXPENSE_CATEGORY_META[category];
            const tone = budgetToneColor(progress.percent, colors);
            return (
              <View key={category} style={styles.row}>
                <View style={styles.rowTop}>
                  <Text style={styles.rowLabel} numberOfLines={1}>
                    {meta.emoji} {meta.label}
                  </Text>
                  <Text style={[styles.rowAmount, progress.isOver && { color: colors.danger }]}>
                    {formatAmount(spent, currency)}
                    <Text style={styles.rowAmountMuted}> / {formatAmount(budget, currency)}</Text>
                  </Text>
                </View>

                <View style={styles.track}>
                  <View
                    style={[styles.fill, { width: `${progress.fillPercent}%`, backgroundColor: tone }]}
                  />
                </View>

                {progress.isOver && (
                  <Text style={styles.overText}>
                    ⚠️ Over by {formatAmount(progress.overBy, currency)}
                  </Text>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      padding: spacing.lg,
      marginBottom: spacing.lg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    title: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    overCount: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.danger },
    chevron: { fontSize: 14, color: colors.textMuted },

    rows: { marginTop: spacing.md },
    row: { marginBottom: spacing.md },
    rowTop: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
      marginBottom: 6,
    },
    rowLabel: { flex: 1, fontFamily: fonts.body, fontSize: 13, color: colors.textPrimary },
    rowAmount: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.textPrimary },
    rowAmountMuted: { fontFamily: fonts.body, fontWeight: '400', color: colors.textMuted },

    track: {
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.hairline,
      overflow: 'hidden',
    },
    fill: { height: '100%', borderRadius: 3 },

    overText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.danger,
      marginTop: 4,
    },
  });
}
