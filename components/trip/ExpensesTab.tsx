import { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Animated, TouchableOpacity, Alert, ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BudgetSheet } from '../sheets/BudgetSheet';
import type { BudgetResult } from '../sheets/BudgetSheet';
import { ExpenseSheet } from '../sheets/ExpenseSheet';
import { ImportSourceSheet } from '../sheets/ImportSourceSheet';
import { BudgetBanner } from './BudgetBanner';
import { CategoryBudgetList } from './CategoryBudgetList';
import { ExpenseRow } from './ExpenseRow';
import { useExpenseConversion } from '../../hooks/useExpenseConversion';
import { getTotalSpent, useExpenses, useUserSettings } from '../../hooks/useExpenses';
import { useStorage } from '../../hooks/useStorage';
import { useTheme } from '../../hooks/useTheme';
import { Person, Trip, TripExpense } from '../../shared/types';
import { IMPORT_TEMP_KEY, pickAndParseStatement } from '../../shared/utils/bankImportFile';
import type { ImportSource } from '../../shared/utils/bankImportFile';
import { formatAmount } from '../../shared/utils/currency';
import { expensesForCurrency, reportingCurrencyForTrip } from '../../shared/utils/expenseCurrency';
import { formatExpenseDay, groupExpensesByDay } from '../../shared/utils/expenses';
import { ColorTokens, darkColors, fonts, gradientColors, spacing } from '../../theme';

/** Which expense the sheet is on — a new one, or one already logged. */
type ExpenseTarget = { kind: 'new' } | { kind: 'edit'; expense: TripExpense };

interface ExpensesTabProps {
  trip: Trip;
  /** Reports scrolling to the trip screen's collapsing header. */
  onScroll?: (...args: unknown[]) => void;
  /** Clears the header, which floats over this tab rather than sitting above it. */
  contentPaddingTop?: number;
}

/**
 * What the trip cost: the budget it's running against, then everything logged
 * against it, newest day first.
 *
 * Expenses live under their own per-trip key (see useExpenses), while the
 * budget belongs to the trip itself — hence the two stores. Both go through
 * useStorage, so a change here reaches every other screen reading them.
 */
export function ExpensesTab({ trip, onScroll, contentPaddingTop = 0 }: ExpensesTabProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  const [expenses, setExpenses, expensesLoaded] = useExpenses(trip.id);
  const [settings] = useUserSettings();
  const [people] = useStorage<Person[]>('we_people', []);
  // The trip arrives as a prop, but saving the budget writes back to the list
  // it came from — the same shared key the detail screen reads.
  const [, setTrips] = useStorage<Trip[]>('we_trips', []);

  const [expenseTarget, setExpenseTarget] = useState<ExpenseTarget | null>(null);
  const [editingBudget, setEditingBudget] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  /** True from the moment the picker opens until the parsed rows are ready. */
  const [importing, setImporting] = useState(false);
  const router = useRouter();

  // Budget currency belongs to this trip; don't overwrite the global default
  // when another trip is budgeted in a different currency.
  const homeCurrency = reportingCurrencyForTrip(trip, settings.homeCurrency);
  const budget = trip.budget ?? null;
  const budgetCurrency = homeCurrency;

  // While historic rates are loading, never add an old GBP amount into a
  // newly EUR-denominated total or display it under the wrong currency label.
  const displayExpenses = useMemo(
    () => expensesForCurrency(expenses, homeCurrency),
    [expenses, homeCurrency]
  );
  const spent = useMemo(() => getTotalSpent(displayExpenses), [displayExpenses]);
  const groups = useMemo(() => groupExpensesByDay(displayExpenses), [displayExpenses]);

  // Imported expenses arrive with no home-currency figure. This fills them in
  // at the rate of the day each one happened, which is what makes them count
  // towards the totals above.
  const conversion = useExpenseConversion(expenses, setExpenses, expensesLoaded, homeCurrency);

  const handleSaveBudget = useCallback(
    ({ budget: nextBudget, currency, categoryBudgets }: BudgetResult) => {
      setTrips(prev =>
        prev.map(t =>
          t.id === trip.id
            ? { ...t, budget: nextBudget, budgetCurrency: currency, categoryBudgets }
            : t
        )
      );

      // Revaluation is handled by useExpenseConversion whenever this trip's
      // reporting currency changes. Other trips remain untouched.
      setEditingBudget(false);
    },
    [setTrips, trip.id]
  );

  /**
   * Reads the picked statement and hands the rows to the review screen. Nothing
   * is written to the trip here — the user confirms every row first.
   */
  const handleImportSource = useCallback(
    async (source: ImportSource) => {
      setImportOpen(false);
      // Covers both halves of the wait: reading the file, then fetching
      // transaction-date rates for an accurate preview.
      setImporting(true);

      let result;
      try {
        result = await pickAndParseStatement(
          source,
          trip.startDate,
          trip.endDate,
          expenses,
          homeCurrency
        );
      } finally {
        setImporting(false);
      }

      if (result.status === 'cancelled') return;

      if (result.status === 'unknown-format') {
        Alert.alert(
          'Unrecognised file',
          'Unrecognised file. Please import a Monzo, Revolut, or Wise CSV export.'
        );
        return;
      }

      if (result.status === 'error') {
        Alert.alert(
          "Couldn't read that file",
          "Could not read this file. Please make sure it's a valid Monzo, Revolut or Wise export."
        );
        return;
      }

      if (result.transactions.length === 0) {
        // A trip with no dates set filters nothing, so naming a range it hasn't
        // got would only be confusing.
        const range =
          trip.startDate || trip.endDate
            ? ` in the trip date range (${trip.startDate || 'no start'} to ${trip.endDate || 'no end'})`
            : '';
        Alert.alert(
          'No transactions found',
          `No transactions found${range}. Make sure you exported the right period.`
        );
        return;
      }

      try {
        // Too much data for navigation params, which travel in the URL.
        await AsyncStorage.setItem(IMPORT_TEMP_KEY, JSON.stringify(result.transactions));
      } catch (err) {
        console.error(err);
        Alert.alert("Couldn't read that file", 'Something went wrong preparing the import.');
        return;
      }

      router.push({
        pathname: '/trip/import-review',
        params: { tripId: trip.id, source: result.source },
      });
    },
    [expenses, homeCurrency, router, trip.endDate, trip.id, trip.startDate]
  );

  const confirmDelete = useCallback(
    (expense: TripExpense) => {
      Alert.alert(
        'Delete this expense?',
        `${expense.notes || formatAmount(expense.amount, expense.currency)} will be removed from this trip.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => setExpenses(prev => prev.filter(e => e.id !== expense.id)),
          },
        ]
      );
    },
    [setExpenses]
  );

  return (
    <View style={styles.container}>
      <Animated.ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: contentPaddingTop + spacing.lg,
            // Clears the floating button, so the last row is never stuck under it.
            paddingBottom: insets.bottom + 96,
          },
        ]}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        <View style={styles.tabHeader}>
          {/* Says why a figure is missing while it's still missing, rather than
              leaving a row of dashes with no explanation. */}
          {conversion.pendingCount > 0 && (
            <TouchableOpacity
              style={{ flex: 1 }}
              disabled={conversion.isConverting || !conversion.hasTried}
              onPress={conversion.retry}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`${conversion.pendingCount} expenses pending conversion. Retry exchange rates.`}
            >
              <Text style={styles.converting} numberOfLines={1}>
                {conversion.isConverting || !conversion.hasTried
                  ? `Converting ${conversion.pendingCount}…`
                  : `${conversion.pendingCount} not converted · Retry rates`}
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={() => setImportOpen(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Import a bank statement"
            hitSlop={8}
          >
            <Text style={styles.headerAction}>⬇️ Import</Text>
          </TouchableOpacity>
        </View>

        <BudgetBanner
          budget={budget}
          currency={budgetCurrency}
          spent={spent}
          tripEndDate={trip.endDate}
          onEdit={() => setEditingBudget(true)}
        />

        <CategoryBudgetList
          expenses={displayExpenses}
          currency={budgetCurrency}
          categoryBudgets={trip.categoryBudgets ?? {}}
        />

        {/* Nothing until the first read lands, or the empty state flashes up on
            every visit before the saved expenses arrive. */}
        {!expensesLoaded ? null : groups.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyEmoji}>💰</Text>
            <Text style={styles.emptyTitle}>No expenses yet</Text>
            <Text style={styles.emptyBody}>Tap + to log your first expense</Text>
          </View>
        ) : (
          groups.map(group => (
            <View key={group.date || 'undated'} style={styles.daySection}>
              <View style={styles.dayHeader}>
                <Text style={styles.dayHeading}>{formatExpenseDay(group.date)}</Text>
                <Text style={styles.dayTotal}>{formatAmount(group.total, budgetCurrency)}</Text>
              </View>

              {group.expenses.map(expense => (
                <ExpenseRow
                  key={expense.id}
                  expense={expense}
                  people={people}
                  onPress={() => setExpenseTarget({ kind: 'edit', expense })}
                  onEdit={() => setExpenseTarget({ kind: 'edit', expense })}
                  onDelete={() => confirmDelete(expense)}
                />
              ))}
            </View>
          ))
        )}
      </Animated.ScrollView>

      <TouchableOpacity
        style={[styles.fab, { bottom: insets.bottom + spacing.xl }]}
        onPress={() => setExpenseTarget({ kind: 'new' })}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Log an expense"
      >
        <LinearGradient
          colors={gradientColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.fabGradient}
        >
          <Ionicons name="add" size={32} color={darkColors.textPrimary} />
        </LinearGradient>
      </TouchableOpacity>

      {editingBudget && (
        <BudgetSheet
          budget={budget}
          currency={budgetCurrency}
          categoryBudgets={trip.categoryBudgets ?? {}}
          onSave={handleSaveBudget}
          onClose={() => setEditingBudget(false)}
        />
      )}

      {/* Sits over everything, including the FAB: the picker and the rate
          fetch are both waits the user can't do anything useful during. */}
      {importing && (
        <View style={styles.importOverlay} pointerEvents="auto">
          <ActivityIndicator size="large" color={colors.contacts} />
          <Text style={styles.importOverlayText}>Reading statement…</Text>
          <Text style={styles.importOverlayHint}>Fetching exchange rates…</Text>
        </View>
      )}

      {importOpen && (
        <ImportSourceSheet
          onSelect={source => {
            handleImportSource(source).catch(console.error);
          }}
          onClose={() => setImportOpen(false)}
        />
      )}

      {/* The sheet writes to the trip's expense key itself; this list reads the
          same key through useStorage, so it updates without a callback. */}
      {!!expenseTarget && (
        <ExpenseSheet
          expense={expenseTarget.kind === 'edit' ? expenseTarget.expense : null}
          trip={trip}
          people={people}
          onClose={() => setExpenseTarget(null)}
        />
      )}
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1 },
    scroll: { flex: 1 },

    importOverlay: {
      ...StyleSheet.absoluteFillObject,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      backgroundColor: colors.scrim,
    },
    importOverlayText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 14,
      color: colors.textPrimary,
      marginTop: spacing.xs,
    },
    importOverlayHint: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },

    content: { paddingHorizontal: spacing.lg },

    // Actions for the tab as a whole, above the budget. Rides in the scroll
    // rather than pinned: the collapsing header already owns the top of the
    // screen, and a second fixed row would eat the room it gives back.
    tabHeader: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      alignItems: 'center',
      gap: spacing.lg,
      marginBottom: spacing.md,
    },
    headerAction: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textMuted },
    // Takes the slack so it truncates rather than pushing Import off the row.
    converting: {
      flex: 1,
      minWidth: 0,
      fontFamily: fonts.body,
      fontSize: 11,
      color: colors.textMuted,
    },

    daySection: { marginBottom: spacing.lg },
    dayHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.md,
      marginBottom: spacing.sm,
    },
    dayHeading: {
      fontFamily: fonts.bodyBold,
      fontSize: 12,
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    dayTotal: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.textMuted },

    empty: { alignItems: 'center', paddingTop: 60, paddingHorizontal: spacing.xl },
    // Android clips tall glyphs without an explicit lineHeight.
    emptyEmoji: { fontSize: 44, lineHeight: 52, marginBottom: spacing.md },
    emptyTitle: {
      fontFamily: fonts.heading,
      fontSize: 17,
      color: colors.textPrimary,
      marginBottom: 6,
    },
    emptyBody: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      textAlign: 'center',
    },

    fab: {
      position: 'absolute',
      right: spacing.xl,
      width: 56,
      height: 56,
      borderRadius: 28,
      // Elevation on Android, shadow on iOS — without it the button melts into
      // whatever card happens to be behind it.
      elevation: 6,
      shadowColor: '#000',
      shadowOpacity: 0.3,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
    },
    fabGradient: {
      width: '100%',
      height: '100%',
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
}
