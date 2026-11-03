import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { ExpenseCategorySheet } from '../../components/sheets/ExpenseCategorySheet';
import { ImportTransactionRow } from '../../components/trip/ImportTransactionRow';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { useExpenses, useUserSettings } from '../../hooks/useExpenses';
import { useTheme } from '../../hooks/useTheme';
import { useStorage } from '../../hooks/useStorage';
import { ExpenseCategory, ParsedTransaction, Trip, TripExpense } from '../../shared/types';
import { IMPORT_TEMP_KEY } from '../../shared/utils/bankImportFile';
import { reportingCurrencyForTrip } from '../../shared/utils/expenseCurrency';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

/**
 * Confirms what a bank export is about to add to a trip.
 *
 * Nothing here has been written yet: the rows arrive from the temporary key the
 * expenses tab left them in, live in component state while they're corrected,
 * and only become expenses when Import is tapped. Backing out writes nothing.
 */
export default function ImportReviewScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();

  const { tripId, source } = useLocalSearchParams<{ tripId?: string; source?: string }>();

  const [expenses, setExpenses] = useExpenses(tripId ?? '');
  const [settings] = useUserSettings();
  const [trips] = useStorage<Trip[]>('we_trips', []);
  const trip = trips.find(t => t.id === tripId);
  const targetCurrency = reportingCurrencyForTrip(trip ?? {}, settings.homeCurrency);
  const importingRef = useRef(false);

  const [transactions, setTransactions] = useState<ParsedTransaction[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  /** Which row's category is being changed, by transaction id. */
  const [categoryTarget, setCategoryTarget] = useState<string | null>(null);

  // The handover key. Cleared when the import finishes or is abandoned rather
  // than on arrival — clearing it here would lose the whole list if this screen
  // ever remounted.
  useEffect(() => {
    let active = true;

    AsyncStorage.getItem(IMPORT_TEMP_KEY)
      .then(raw => {
        if (!active) return;
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setTransactions(parsed as ParsedTransaction[]);
        }
      })
      .catch(console.error)
      .finally(() => {
        if (active) setIsLoaded(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const sorted = useMemo(
    () => [...transactions].sort((a, b) => b.date.localeCompare(a.date)),
    [transactions]
  );

  const counts = useMemo(() => {
    let expenseRows = 0;
    let excluded = 0;
    let duplicates = 0;
    let selected = 0;
    let converted = 0;
    let unconverted = 0;

    transactions.forEach(t => {
      if (t.isExcludedType) excluded++;
      else expenseRows++;
      if (t.isDuplicate) duplicates++;
      if (t.shouldImport) selected++;
      if (t.amountHome === null) unconverted++;
      else converted++;
    });

    return { expenseRows, excluded, duplicates, selected, converted, unconverted };
  }, [transactions]);

  const patch = useCallback((id: string, changes: Partial<ParsedTransaction>) => {
    setTransactions(prev => prev.map(t => (t.id === id ? { ...t, ...changes } : t)));
  }, []);

  const selectAllExpenses = useCallback(() => {
    setTransactions(prev =>
      prev.map(t => ({ ...t, shouldImport: !t.isExcludedType && !t.isDuplicate }))
    );
  }, []);

  const deselectAll = useCallback(() => {
    setTransactions(prev => prev.map(t => ({ ...t, shouldImport: false })));
  }, []);

  /** Explicitly skip previously imported, repeated and excluded rows. */
  const deselectFlagged = useCallback(() => {
    setTransactions(prev =>
      prev.map(t => (t.isExcludedType || t.isDuplicate ? { ...t, shouldImport: false } : t))
    );
  }, []);

  const clearTemp = useCallback(() => {
    AsyncStorage.removeItem(IMPORT_TEMP_KEY).catch(console.error);
  }, []);

  const handleBack = useCallback(() => {
    Alert.alert('Cancel import?', 'No expenses will be added.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Confirm',
        style: 'destructive',
        onPress: () => {
          clearTemp();
          router.back();
        },
      },
    ]);
  }, [clearTemp, router]);

  const handleImport = useCallback(() => {
    const selected = transactions.filter(t => t.shouldImport);
    if (selected.length === 0 || !tripId || importingRef.current) return;
    importingRef.current = true;

    const now = new Date().toISOString();
    const imported: TripExpense[] = selected.map(t => ({
      id: randomUUID(),
      tripId,
      amount: t.amount,
      currency: t.currency,
      // The review is based on transaction-date rates. If this trip's budget
      // currency changed since the file was selected, defer revaluation instead
      // of saving a value denominated in the wrong currency.
      amountHome: t.homeCurrency === targetCurrency ? t.amountHome : null,
      homeCurrency: targetCurrency,
      exchangeRate: t.homeCurrency === targetCurrency ? t.exchangeRate : null,
      // Keep Wise's actual charged amount separately so changing this trip's
      // reporting currency cannot erase the original bank-conversion figure.
      ...(t.rateSource === 'file' ? {
        bankAmountHome: t.amountHome,
        bankHomeCurrency: t.homeCurrency,
        bankExchangeRate: t.exchangeRate,
      } : {}),
      category: t.suggestedCategory,
      notes: t.description,
      date: t.date,
      stopLabel: null,
      personIds: [],
      payerId: null,
      createdAt: now,
    }));

    setExpenses(prev => [...prev, ...imported]);
    clearTemp();

    const pending = imported.filter(e => e.amountHome === null).length;

    const convertedCount = imported.length - pending;

    Alert.alert(
      'Import complete',
      `✅ Imported ${imported.length} ${imported.length === 1 ? 'expense' : 'expenses'}. ` +
        `${convertedCount} ${convertedCount === 1 ? 'amount' : 'amounts'} converted automatically.` +
        (pending > 0
          ? ` ${pending} ${pending === 1 ? 'rate' : 'rates'} pending — open the expenses tab to refresh.`
          : ''),
      [{ text: 'OK', onPress: () => router.back() }]
    );
  }, [clearTemp, router, setExpenses, targetCurrency, transactions, tripId]);

  const sourceLabel =
    source === 'monzo' ? 'Monzo' : source === 'wise' ? 'Wise' : 'Revolut';
  const target = categoryTarget ? transactions.find(t => t.id === categoryTarget) ?? null : null;

  return (
    // The category picker is a @gorhom/bottom-sheet, which needs a provider
    // above whatever opens it.
    <BottomSheetModalProvider>
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <ScreenHeader
          title={`${sourceLabel} Import`}
          onBack={handleBack}
          right={
            <TouchableOpacity
              onPress={handleImport}
              disabled={counts.selected === 0}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ disabled: counts.selected === 0 }}
              accessibilityLabel={`Import ${counts.selected} transactions`}
              hitSlop={8}
            >
              <Text
                style={[styles.importAction, counts.selected === 0 && styles.importActionOff]}
              >
                Import {counts.selected}
              </Text>
            </TouchableOpacity>
          }
        />

        <View style={styles.summary}>
          <View style={styles.chipRow}>
            <View style={styles.chip}>
              <Text style={[styles.chipText, { color: colors.visited }]}>
                {counts.expenseRows} {counts.expenseRows === 1 ? 'expense' : 'expenses'}
              </Text>
            </View>
            <View style={styles.chip}>
              <Text style={[styles.chipText, { color: colors.textMuted }]}>
                {counts.excluded} excluded
              </Text>
            </View>
            <View style={styles.chip}>
              <Text style={[styles.chipText, { color: colors.want }]}>
                {counts.duplicates} {counts.duplicates === 1 ? 'duplicate' : 'duplicates'}
              </Text>
            </View>
            <View style={styles.chip}>
              <Text style={[styles.chipText, { color: colors.contacts }]}>
                {counts.converted} converted
              </Text>
            </View>
          </View>

          {counts.unconverted > 0 && (
            <View style={styles.banner}>
              <Text style={styles.bannerText}>
                ⚠️ Exchange rates unavailable for {counts.unconverted}{' '}
                {counts.unconverted === 1 ? 'transaction' : 'transactions'}. These will show
                their original amounts only until rates are fetched.
              </Text>
            </View>
          )}

          {counts.duplicates > 0 && (
            <View style={styles.banner}>
              <Text style={styles.bannerText}>
                ⚠️ {counts.duplicates}{' '}
                {counts.duplicates === 1 ? 'transaction may already be' : 'transactions may already be'}{' '}
                logged. Potential duplicates are skipped unless you explicitly select them.
              </Text>
            </View>
          )}

          <View style={styles.bulkRow}>
            <TouchableOpacity
              onPress={selectAllExpenses}
              activeOpacity={0.7}
              accessibilityRole="button"
              hitSlop={6}
            >
              <Text style={styles.bulkText}>Select non-duplicates</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={deselectAll}
              activeOpacity={0.7}
              accessibilityRole="button"
              hitSlop={6}
            >
              <Text style={styles.bulkText}>Deselect all</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={deselectFlagged}
              activeOpacity={0.7}
              accessibilityRole="button"
              hitSlop={6}
            >
              <Text style={styles.bulkText}>Skip flagged</Text>
            </TouchableOpacity>
          </View>
        </View>

        <FlatList
          data={sorted}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <ImportTransactionRow
              transaction={item}
              duplicateOf={
                item.duplicateExpenseId
                  ? expenses.find(e => e.id === item.duplicateExpenseId) ?? null
                  : null
              }
              onToggle={() => patch(item.id, { shouldImport: !item.shouldImport })}
              onChangeCategory={() => setCategoryTarget(item.id)}
              onSetImport={shouldImport => patch(item.id, { shouldImport })}
            />
          )}
          ListEmptyComponent={
            // Nothing until the handover key has been read, or the empty state
            // flashes up before the rows arrive.
            isLoaded ? (
              <Text style={styles.empty}>
                Nothing left to review. Head back and start the import again.
              </Text>
            ) : null
          }
        />

        {!!target && (
          <ExpenseCategorySheet
            value={target.suggestedCategory}
            onSelect={(category: ExpenseCategory) => {
              patch(target.id, { suggestedCategory: category });
              setCategoryTarget(null);
            }}
            onClose={() => setCategoryTarget(null)}
          />
        )}
      </SafeAreaView>
    </BottomSheetModalProvider>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },

    importAction: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.contacts },
    importActionOff: { color: colors.textMuted },

    summary: {
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.md,
      gap: spacing.sm,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
      paddingBottom: spacing.md,
    },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    chip: {
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      paddingHorizontal: 12,
      paddingVertical: 5,
    },
    chipText: { fontFamily: fonts.bodyMedium, fontSize: 12 },

    banner: {
      backgroundColor: colors.wantTint,
      borderWidth: 0.5,
      borderColor: colors.want,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 9,
    },
    bannerText: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textPrimary,
    },

    bulkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
    bulkText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.textMuted },

    list: { padding: spacing.lg, paddingBottom: 40 },
    empty: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      textAlign: 'center',
      paddingTop: spacing.xxl,
    },
  });
}
