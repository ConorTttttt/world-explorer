import { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useTheme } from '../../hooks/useTheme';
import { Person, TripExpense } from '../../shared/types';
import { formatAmount } from '../../shared/utils/currency';
import { getCategoryMeta } from '../../shared/utils/expenses';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';

interface ExpenseRowProps {
  expense: TripExpense;
  /** Contacts, for turning the split's person ids into names. */
  people: Person[];
  onPress: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/** Width of each revealed action; two of them make the full swipe distance. */
const ACTION_WIDTH = 72;

/**
 * One logged expense. Swiping left reveals edit and delete; tapping opens the
 * same edit sheet the swipe action does, since that's the gesture most people
 * reach for first.
 */
export function ExpenseRow({ expense, people, onPress, onEdit, onDelete }: ExpenseRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const meta = getCategoryMeta(expense.category);

  // Ids whose contact has since been deleted are skipped rather than shown as
  // a gap in the list of names.
  const sharedWith = useMemo(
    () =>
      expense.personIds
        .map(id => people.find(person => person.id === id)?.name)
        .filter((name): name is string => !!name),
    [expense.personIds, people]
  );

  const showsConversion = expense.homeCurrency !== expense.currency;

  const renderActions = (
    _progress: unknown,
    _translation: unknown,
    swipeable: SwipeableMethods
  ) => (
    <View style={styles.actions}>
      <TouchableOpacity
        style={[styles.action, { backgroundColor: colors.contacts }]}
        onPress={() => {
          // Closing first means coming back from the sheet doesn't land on a
          // row still hanging open.
          swipeable.close();
          onEdit();
        }}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Edit this expense"
      >
        <Text style={styles.actionText}>Edit</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.action, { backgroundColor: colors.danger }]}
        onPress={() => {
          swipeable.close();
          onDelete();
        }}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Delete this expense"
      >
        <Text style={styles.actionText}>Delete</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <ReanimatedSwipeable
      containerStyle={styles.swipeContainer}
      renderRightActions={renderActions}
      rightThreshold={ACTION_WIDTH / 2}
      // Without this the panel rubber-bands past the two buttons and shows the
      // background behind them.
      overshootRight={false}
      friction={2}
    >
      <TouchableOpacity
        style={styles.row}
        onPress={onPress}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={
          `${expense.notes || meta.label}, ${formatAmount(expense.amount, expense.currency)}`
        }
        accessibilityHint="Swipe left for edit and delete"
      >
        <View style={styles.icon}>
          <Text style={styles.iconEmoji}>{meta.emoji}</Text>
        </View>

        <View style={styles.body}>
          <Text
            style={[styles.title, !expense.notes && styles.titleFallback]}
            numberOfLines={1}
          >
            {expense.notes || meta.label}
          </Text>
          {sharedWith.length > 0 && (
            <Text style={styles.split} numberOfLines={1}>
              Split with {sharedWith.join(', ')}
            </Text>
          )}
        </View>

        <View style={styles.amounts}>
          <Text style={styles.amount} numberOfLines={1}>
            {formatAmount(expense.amount, expense.currency)}
          </Text>
          {showsConversion && (
            // amountHome is null when no rate was available; formatAmount draws
            // that as a dash, so a failed conversion reads as unknown rather
            // than as zero.
            <Text style={styles.converted} numberOfLines={1}>
              {formatAmount(expense.amountHome ?? NaN, expense.homeCurrency)}
            </Text>
          )}
        </View>
      </TouchableOpacity>
    </ReanimatedSwipeable>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    // The radius lives here so the revealed actions are clipped to the same
    // rounded shape as the row sliding over them.
    swipeContainer: {
      borderRadius: radius.md,
      marginBottom: 6,
      overflow: 'hidden',
    },

    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
    },

    icon: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.wash,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconEmoji: { fontSize: 15, lineHeight: 20 },

    // minWidth 0 lets the title truncate instead of squeezing the amount.
    body: { flex: 1, minWidth: 0 },
    title: { fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    titleFallback: { color: colors.textMuted },
    split: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 2 },

    amounts: { alignItems: 'flex-end' },
    amount: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    converted: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 2 },

    actions: { flexDirection: 'row' },
    action: {
      width: ACTION_WIDTH,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // Always the dark theme's near-white: these labels sit on solid blue and
    // red fills in both themes.
    actionText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: darkColors.textPrimary },
  });
}
