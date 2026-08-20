import { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { getDailyBudgetRemaining } from '../../hooks/useExpenses';
import { formatAmount } from '../../shared/utils/currency';
import { budgetToneColor, getBudgetProgress } from '../../shared/utils/expenses';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

interface BudgetBannerProps {
  /** Null when the trip has no budget — the banner becomes the prompt to set one. */
  budget: number | null;
  currency: string;
  /** Spend so far, in the home currency. */
  spent: number;
  /** yyyy-mm-dd; drives the "per day remaining" line. May be empty. */
  tripEndDate: string;
  /** Opens the budget sheet. Both states are tappable — set one, or change it. */
  onEdit: () => void;
}

/**
 * The trip's spend against its budget: a proportion bar, the three figures
 * underneath, and either the daily allowance left or how far past the line the
 * trip has gone.
 */
export function BudgetBanner({ budget, currency, spent, tripEndDate, onEdit }: BudgetBannerProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (budget === null) {
    return (
      <TouchableOpacity
        style={styles.prompt}
        onPress={onEdit}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Set a budget for this trip"
      >
        <Text style={styles.promptText}>Set a trip budget →</Text>
      </TouchableOpacity>
    );
  }

  const progress = getBudgetProgress(budget, spent);
  const tone = budgetToneColor(progress.percent, colors);

  // Only meaningful while the trip still has days to come; null once it's over
  // or was never dated.
  const daily = getDailyBudgetRemaining(budget, spent, tripEndDate);

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onEdit}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={
        `${formatAmount(spent, currency)} spent of ${formatAmount(budget, currency)} budget, ` +
        `${Math.round(progress.percent)} percent`
      }
      accessibilityHint="Opens the budget settings"
    >
      {/* Spend leads, budget follows. The budget is a number set once and
          checked rarely; what's actually been spent is the thing being looked
          up, so it takes the headline slot. */}
      <View style={styles.topRow}>
        <Text style={styles.label}>Spent</Text>
        <Text style={styles.spentAmount}>{formatAmount(spent, currency)}</Text>
      </View>

      <View style={styles.track}>
        <View
          style={[styles.fill, { width: `${progress.fillPercent}%`, backgroundColor: tone }]}
        />
      </View>

      <View style={styles.figures}>
        <Text style={styles.figure} numberOfLines={1}>
          {formatAmount(budget, currency)} budget
        </Text>
        <Text style={[styles.percent, { color: tone }]} numberOfLines={1}>
          {Math.round(progress.percent)}%
        </Text>
        {/* Floored at zero: the overage gets its own line below, where it can be
            called out as a warning rather than buried as a negative figure. */}
        <Text style={[styles.figure, styles.figureRight]} numberOfLines={1}>
          {formatAmount(progress.remaining, currency)} left
        </Text>
      </View>

      {progress.isOver ? (
        <Text style={[styles.footNote, { color: colors.danger }]}>
          ⚠️ Over budget by {formatAmount(progress.overBy, currency)}
        </Text>
      ) : daily ? (
        <Text style={styles.footNote}>
          📅 {daily.daysLeft} {daily.daysLeft === 1 ? 'day' : 'days'} left ·{' '}
          {formatAmount(daily.dailyRemaining, currency)}/day remaining
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    // Same glass treatment as the trip and stats cards.
    card: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      padding: spacing.lg,
      marginBottom: spacing.lg,
    },

    topRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.md,
      marginBottom: 10,
    },
    label: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    spentAmount: { fontFamily: fonts.bodyBold, fontSize: 17, color: colors.textPrimary },

    track: {
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.hairline,
      overflow: 'hidden',
    },
    fill: { height: '100%', borderRadius: 4 },

    figures: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      marginTop: 8,
    },
    // Equal flex on all three keeps the percentage centred on the bar however
    // wide the two amounts happen to be.
    figure: { flex: 1, fontFamily: fonts.body, fontSize: 12, color: colors.textSecondary },
    figureRight: { textAlign: 'right' },
    percent: { flex: 1, fontFamily: fonts.bodyBold, fontSize: 12, textAlign: 'center' },

    footNote: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 10,
      paddingTop: 10,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
    },

    prompt: {
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingVertical: 14,
      alignItems: 'center',
      marginBottom: spacing.lg,
    },
    promptText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textMuted },
  });
}
