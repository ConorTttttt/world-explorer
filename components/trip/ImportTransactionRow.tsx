import { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { ParsedTransaction, TripExpense } from '../../shared/types';
import { formatAmount } from '../../shared/utils/currency';
import { formatExpenseDay, getCategoryMeta } from '../../shared/utils/expenses';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';

interface ImportTransactionRowProps {
  transaction: ParsedTransaction;
  /** The expense this may already be, for the "already logged" line. */
  duplicateOf: TripExpense | null;
  onToggle: () => void;
  onChangeCategory: () => void;
  /** Used by the duplicate row's two direct answers. */
  onSetImport: (shouldImport: boolean) => void;
}

/**
 * One row of a bank import, waiting to be confirmed.
 *
 * Excluded rows — transfers, top-ups, money in — are dimmed and unticked but
 * still shown and still tickable. The bank's idea of what counts as spend isn't
 * always the traveller's: a cash withdrawal is a transfer to Monzo and a week
 * of street food to the person who made it.
 */
export function ImportTransactionRow({
  transaction, duplicateOf, onToggle, onChangeCategory, onSetImport,
}: ImportTransactionRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const meta = getCategoryMeta(transaction.suggestedCategory);
  const excluded = transaction.isExcludedType;

  return (
    <View style={[styles.card, excluded && styles.cardExcluded]}>
      <View style={styles.main}>
        <TouchableOpacity
          onPress={onToggle}
          activeOpacity={0.7}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: transaction.shouldImport }}
          accessibilityLabel={`Import ${transaction.description}`}
          hitSlop={8}
        >
          <View style={[styles.checkbox, transaction.shouldImport && styles.checkboxOn]}>
            {transaction.shouldImport && <Text style={styles.checkboxMark}>✓</Text>}
          </View>
        </TouchableOpacity>

        <View style={styles.body}>
          <View style={styles.pillRow}>
            <TouchableOpacity
              style={styles.categoryPill}
              onPress={onChangeCategory}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Category: ${meta.label}. Change it.`}
            >
              <Text style={styles.pillEmoji}>{meta.emoji}</Text>
              <Text style={styles.pillText}>{meta.label}</Text>
            </TouchableOpacity>

            {/* What the bank called it, so a dimmed row explains itself. */}
            {excluded && !!transaction.originalCategory && (
              <View style={styles.typePill}>
                <Text style={styles.typePillText} numberOfLines={1}>
                  {transaction.originalCategory}
                </Text>
              </View>
            )}
          </View>

          <Text style={styles.description} numberOfLines={1}>
            {excluded ? '↷ ' : ''}{transaction.description}
          </Text>
          <Text style={styles.date}>{formatExpenseDay(transaction.date)}</Text>
        </View>

        <View style={styles.amounts}>
          <Text style={styles.amount} numberOfLines={1}>
            {formatAmount(transaction.amount, transaction.currency)}
          </Text>
          <Text style={styles.currency}>{transaction.currency}</Text>

          {/* Only worth a second line when it says something the first didn't —
              a row already in the home currency converts to itself. */}
          {transaction.currency !== transaction.homeCurrency &&
            (transaction.amountHome === null ? (
              <Text style={styles.noRate} numberOfLines={1}>
                Rate unavailable
              </Text>
            ) : (
              <>
                <Text style={styles.converted} numberOfLines={1}>
                  ≈ {formatAmount(transaction.amountHome, transaction.homeCurrency)}
                </Text>
                {/* Wise states the rate it actually charged, fees included, so
                    that row's figure is exact rather than a daily average. */}
                {transaction.rateSource === 'file' && (
                  <Text style={styles.rateBadge} numberOfLines={1}>
                    📄 Wise rate
                  </Text>
                )}
              </>
            ))}
        </View>
      </View>

      {transaction.isDuplicate && (
        <View style={styles.duplicate}>
          <Text style={styles.duplicateBadge}>⚠️ Possible duplicate</Text>

          {!!duplicateOf && (
            <Text style={styles.duplicateDetail} numberOfLines={1}>
              Already logged: {formatAmount(duplicateOf.amount, duplicateOf.currency)}{' '}
              {duplicateOf.currency} on {duplicateOf.date}
            </Text>
          )}

          <View style={styles.duplicateActions}>
            <TouchableOpacity
              style={styles.duplicateBtn}
              onPress={() => onSetImport(true)}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={[styles.duplicateBtnText, { color: colors.contacts }]}>
                Import anyway
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.duplicateBtn}
              onPress={() => onSetImport(false)}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.duplicateBtnText}>Skip</Text>
            </TouchableOpacity>
          </View>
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
      borderRadius: radius.md,
      padding: spacing.md,
      marginBottom: 8,
    },
    // Dimmed rather than hidden: the row still has to be readable enough to
    // decide it was worth including after all.
    cardExcluded: { opacity: 0.5 },

    main: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },

    checkbox: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1.5,
      borderColor: colors.hairline,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 2,
    },
    checkboxOn: { backgroundColor: colors.contacts, borderColor: colors.contacts },
    // Always the dark theme's near-white: this tick sits on the blue fill in
    // both themes, where the light theme's near-black would vanish.
    checkboxMark: { fontFamily: fonts.bodyBold, fontSize: 12, color: darkColors.textPrimary },

    body: { flex: 1, minWidth: 0 },
    pillRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 5 },
    categoryPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      alignSelf: 'flex-start',
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts + '55',
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    pillEmoji: { fontSize: 11 },
    pillText: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.contacts },

    typePill: {
      flexShrink: 1,
      backgroundColor: colors.wash,
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    typePillText: { fontFamily: fonts.bodyMedium, fontSize: 10, color: colors.textMuted },

    description: { fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    date: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 2 },

    amounts: { alignItems: 'flex-end', maxWidth: 116 },
    amount: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    currency: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 2 },
    converted: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 2 },
    noRate: {
      fontFamily: fonts.body,
      fontSize: 11,
      fontStyle: 'italic',
      color: colors.textMuted,
      marginTop: 2,
    },
    rateBadge: { fontFamily: fonts.bodyMedium, fontSize: 10, color: colors.visited, marginTop: 2 },

    duplicate: {
      marginTop: 10,
      paddingTop: 8,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
      gap: 3,
    },
    duplicateBadge: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.want },
    duplicateDetail: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted },
    duplicateActions: { flexDirection: 'row', gap: spacing.sm, marginTop: 4 },
    duplicateBtn: {
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.sm,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    duplicateBtnText: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textMuted },
  });
}
