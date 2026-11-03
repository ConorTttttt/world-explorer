import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, Platform,
} from 'react-native';
import {
  BottomSheetFooter, BottomSheetScrollView, BottomSheetTextInput,
} from '@gorhom/bottom-sheet';
import type { BottomSheetFooterProps } from '@gorhom/bottom-sheet';
// BottomSheetTextInput forwards its ref to gesture-handler's TextInput, not
// React Native's — the two aren't interchangeable to the type checker.
import type { TextInput } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker from '@react-native-community/datetimepicker';
import { randomUUID } from 'expo-crypto';
import { EXPENSE_CATEGORIES, useExpenses, useUserSettings } from '../../hooks/useExpenses';
import { reportingCurrencyForTrip } from '../../shared/utils/expenseCurrency';
import { useTheme } from '../../hooks/useTheme';
import { ExpenseCategory, Person, Trip, TripExpense } from '../../shared/types';
import { formatISODate, parseISODate } from '../../shared/utils/calendar';
import {
  CURRENCY_SYMBOLS, convertAmount, formatAmount, getRatesForDate,
} from '../../shared/utils/currency';
import {
  EXPENSE_CATEGORY_META, formatExpenseDay, nearestStopLabel, parseAmountInput,
} from '../../shared/utils/expenses';
import { todayString } from '../../shared/utils/tripStatus';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';
import { CurrencyPickerSheet } from './CurrencyPickerSheet';
import { ExpenseSplitSheet } from './ExpenseSplitSheet';
import { ExpenseStopSheet } from './ExpenseStopSheet';
import { GorhomSheet, GorhomSheetHeader } from './GorhomSheet';

interface ExpenseSheetProps {
  /** The expense being edited, or null to log a new one. */
  expense: TripExpense | null;
  trip: Trip;
  /** Every contact; the split list narrows to the ones on this trip. */
  people: Person[];
  onClose: () => void;
}

/**
 * The category the last saved expense used, remembered for the next one.
 *
 * Module-level rather than component state because the sheet unmounts when it
 * closes — a run of expenses on the same day is usually a run of the same kind
 * of expense, and re-picking "Food" every time is the tax for forgetting.
 */
let lastCategory: ExpenseCategory = 'food';

/** Which nested picker is open over the sheet, if any. */
type Picker = 'currency' | 'stop' | 'split';

/** How long the sheet takes to settle before the amount field is focused. */
const FOCUS_DELAY_MS = 350;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** yyyy-mm-dd → a local Date for the picker, falling back to today. */
function toPickerDate(value: string): Date {
  const parsed = parseISODate(value);
  return parsed ? new Date(parsed.year, parsed.month - 1, parsed.day) : new Date();
}

/**
 * Log or edit one expense.
 *
 * The conversion to the home currency is resolved while the sheet is open
 * rather than on save, so the converted figure can be shown before committing
 * to it — and so an expense logged offline saves immediately with a null
 * `amountHome` instead of stalling on a fetch that was never going to land.
 *
 * Writes straight to the trip's own expense key. The list behind it reads the
 * same key through useStorage's shared cache, so it updates without this sheet
 * reporting back.
 */
export function ExpenseSheet({ expense, trip, people, onClose }: ExpenseSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  const [, setExpenses] = useExpenses(trip.id);
  const [settings] = useUserSettings();
  const homeCurrency = reportingCurrencyForTrip(trip, settings.homeCurrency);

  // `undefined` rather than null, to match the ref type the input declares.
  const amountRef = useRef<TextInput | undefined>(undefined);

  const [amount, setAmount] = useState(expense ? String(expense.amount) : '');
  const [currency, setCurrency] = useState(expense?.currency ?? homeCurrency);
  const [category, setCategory] = useState<ExpenseCategory>(expense?.category ?? lastCategory);
  const [date, setDate] = useState(expense?.date || todayString());
  const [notes, setNotes] = useState(expense?.notes ?? '');
  const [personIds, setPersonIds] = useState<string[]>(expense?.personIds ?? []);
  const [payerId, setPayerId] = useState<string | null>(expense?.payerId ?? null);
  const [stopLabel, setStopLabel] = useState<string | null>(
    // A new expense lands on whichever stop the date puts it nearest to, which
    // is right often enough to be worth guessing.
    () => expense?.stopLabel ?? nearestStopLabel(trip.places, expense?.date || todayString())
  );

  const [picker, setPicker] = useState<Picker | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);

  /**
   * Units of the home currency per one unit of `currency`, or null when no rate
   * could be found. 1 when the two match, which never touches the network.
   */
  const [rate, setRate] = useState<number | null>(currency === homeCurrency ? 1 : null);
  const [rateFailed, setRateFailed] = useState(false);

  // Focused once the sheet has settled rather than on mount: focusing mid-
  // animation on Android brings the keyboard up over a sheet that is still
  // moving, and the field lands behind it.
  useEffect(() => {
    const timer = setTimeout(() => amountRef.current?.focus(), FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (currency === homeCurrency) {
      setRate(1);
      setRateFailed(false);
      return;
    }

    let cancelled = false;
    setRate(null);
    setRateFailed(false);

    getRatesForDate(homeCurrency, date)
      .then(rates => {
        if (cancelled) return;
        const converted = convertAmount(1, currency, homeCurrency, rates);
        if (Number.isFinite(converted)) setRate(converted);
        else setRateFailed(true);
      })
      .catch(() => {
        // Offline with nothing cached. The expense still saves; it just has no
        // home-currency figure against it.
        if (!cancelled) setRateFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [currency, homeCurrency, date]);

  // Only contacts tagged on this trip: they're the ones who could have been
  // there to share the bill.
  const tripPeople = useMemo(
    () => people.filter(person => trip.personIds.includes(person.id)),
    [people, trip.personIds]
  );

  const sharers = tripPeople.filter(person => personIds.includes(person.id));
  const parsedAmount = parseAmountInput(amount);
  const canSave = parsedAmount !== null && parsedAmount > 0;
  const symbol = CURRENCY_SYMBOLS[currency] ?? currency;

  const togglePerson = useCallback((id: string) => {
    setPersonIds(prev => (prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id]));
    // Only a sharer can be the payer, so matching here means this tap is
    // removing them — and an expense owed to someone no longer on it makes no
    // sense. The payer falls back to the user.
    setPayerId(current => (current === id ? null : current));
  }, []);

  const handleDateChange = useCallback((event: { type: string }, selected?: Date) => {
    // Android's dialog closes itself; leaving this to the caller keeps both
    // platforms on one code path.
    setShowDatePicker(Platform.OS === 'ios');
    if (event.type !== 'set' || !selected) return;

    setDate(formatISODate(selected.getFullYear(), selected.getMonth() + 1, selected.getDate()));
  }, []);

  const handleSave = useCallback(() => {
    const parsed = parseAmountInput(amount);
    if (parsed === null || parsed <= 0) return;

    // Editing notes, categories or bill splits must not discard a bank's
    // exact charge. Changing the amount, date or payment currency invalidates
    // the saved bank figure and falls back to a fresh historical conversion.
    const sameBankPayment = !!expense &&
      expense.amount === parsed && expense.currency === currency &&
      expense.date === date;
    const hasBankRate = sameBankPayment &&
      expense?.bankHomeCurrency?.toUpperCase() === homeCurrency &&
      expense?.bankAmountHome !== null &&
      expense?.bankAmountHome !== undefined;

    const fields = {
      amount: parsed,
      currency,
      amountHome: hasBankRate ? (expense?.bankAmountHome ?? null) :
        rate !== null ? round2(parsed * rate) : null,
      homeCurrency,
      exchangeRate: hasBankRate ? (expense?.bankExchangeRate ?? rate) : rate,
      bankAmountHome: sameBankPayment ? expense?.bankAmountHome : undefined,
      bankHomeCurrency: sameBankPayment ? expense?.bankHomeCurrency : undefined,
      bankExchangeRate: sameBankPayment ? expense?.bankExchangeRate : undefined,
      category,
      notes: notes.trim(),
      date,
      stopLabel,
      personIds,
      payerId,
    };

    setExpenses(prev =>
      expense
        ? prev.map(e => (e.id === expense.id ? { ...e, ...fields } : e))
        : [
            ...prev,
            { ...fields, id: randomUUID(), tripId: trip.id, createdAt: new Date().toISOString() },
          ]
    );

    lastCategory = category;

    onClose();
  }, [
    amount, category, currency, date, expense, homeCurrency, notes, onClose, payerId,
    personIds, rate, setExpenses, stopLabel, trip.id,
  ]);

  const splitLabel =
    sharers.length === 0
      ? 'Just me'
      : `Split with ${sharers.length} ${sharers.length === 1 ? 'person' : 'people'}`;

  const renderFooter = useCallback(
    (props: BottomSheetFooterProps) => (
      <BottomSheetFooter {...props} bottomInset={insets.bottom}>
        <View style={styles.footer}>
          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={onClose}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.cancelBtnText}>Cancel</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.saveBtn, !canSave && styles.saveBtnDisabled]}
            onPress={handleSave}
            disabled={!canSave}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSave }}
          >
            <Text style={styles.saveBtnText}>Save</Text>
          </TouchableOpacity>
        </View>
      </BottomSheetFooter>
    ),
    [canSave, handleSave, insets.bottom, onClose, styles]
  );

  return (
    <>
      <GorhomSheet
        snapPoints={['75%', '95%']}
        onClose={onClose}
        footerComponent={renderFooter}
        keyboardBlurBehavior="restore"
      >
        <GorhomSheetHeader title={expense ? 'Edit Expense' : 'Add Expense'} onClose={onClose} />

        <BottomSheetScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.amountRow}>
            <Text style={styles.amountSymbol}>{symbol}</Text>

            {/* The sheet's own input: a plain TextInput inside a bottom sheet
                doesn't tell it the keyboard is coming, so the field ends up
                underneath it. */}
            <BottomSheetTextInput
              ref={amountRef}
              style={styles.amountInput}
              value={amount}
              onChangeText={setAmount}
              placeholder="0.00"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              accessibilityLabel="Amount"
            />

            <TouchableOpacity
              style={styles.currencyPill}
              onPress={() => setPicker('currency')}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Currency: ${currency}. Change it.`}
            >
              <Text style={styles.currencyPillText}>{currency}</Text>
            </TouchableOpacity>
          </View>

          {currency !== homeCurrency && (
            <Text style={styles.conversion}>
              {rateFailed
                ? 'Rate unavailable'
                : rate === null
                  ? 'Loading rate...'
                  : `≈ ${formatAmount((parsedAmount ?? 0) * rate, homeCurrency)} ${homeCurrency}`}
            </Text>
          )}

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.categoryRow}
          >
            {EXPENSE_CATEGORIES.map(value => {
              const meta = EXPENSE_CATEGORY_META[value];
              const active = value === category;
              return (
                <TouchableOpacity
                  key={value}
                  style={[styles.categoryChip, active && styles.categoryChipActive]}
                  onPress={() => setCategory(value)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={meta.label}
                >
                  <Text style={styles.categoryEmoji}>{meta.emoji}</Text>
                  <Text style={[styles.categoryText, active && styles.categoryTextActive]}>
                    {meta.short}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <TouchableOpacity
            style={styles.pickerRow}
            onPress={() => setShowDatePicker(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Date: ${formatExpenseDay(date)}. Change it.`}
          >
            <Text style={styles.pickerIcon}>📅</Text>
            <Text style={styles.pickerValue} numberOfLines={1}>{formatExpenseDay(date)}</Text>
            <Text style={styles.pickerChevron}>▼</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.pickerRow}
            onPress={() => setPicker('stop')}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Stop: ${stopLabel ?? 'none selected'}. Change it.`}
          >
            <Text style={styles.pickerIcon}>📍</Text>
            <Text
              style={[styles.pickerValue, !stopLabel && styles.pickerPlaceholder]}
              numberOfLines={1}
            >
              {stopLabel ?? (trip.places.length === 0 ? 'No stops on this trip' : 'No stop selected')}
            </Text>
            <Text style={styles.pickerChevron}>▼</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.pickerRow}
            onPress={() => setPicker('split')}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${splitLabel}. Change it.`}
          >
            <Text style={styles.pickerIcon}>👥</Text>
            <Text style={styles.pickerValue} numberOfLines={1}>{splitLabel}</Text>

            {sharers.length > 0 && (
              <View style={styles.avatarChips}>
                {sharers.slice(0, 4).map(person => (
                  <Text key={person.id} style={styles.avatarChip}>{person.emoji}</Text>
                ))}
                {sharers.length > 4 && (
                  <Text style={styles.avatarOverflow}>+{sharers.length - 4}</Text>
                )}
              </View>
            )}

            <Text style={styles.pickerChevron}>▼</Text>
          </TouchableOpacity>

          <BottomSheetTextInput
            style={styles.notesInput}
            value={notes}
            onChangeText={setNotes}
            placeholder="What was this for? (optional)"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="sentences"
            accessibilityLabel="Notes"
          />
        </BottomSheetScrollView>
      </GorhomSheet>

      {picker === 'currency' && (
        <CurrencyPickerSheet
          value={currency}
          onSelect={next => {
            setCurrency(next);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}

      {picker === 'stop' && (
        <ExpenseStopSheet
          places={trip.places}
          value={stopLabel}
          onSelect={next => {
            setStopLabel(next);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}

      {picker === 'split' && (
        <ExpenseSplitSheet
          people={tripPeople}
          personIds={personIds}
          payerId={payerId}
          onTogglePerson={togglePerson}
          onSelectPayer={setPayerId}
          onClose={() => setPicker(null)}
        />
      )}

      {/* Native dialog on Android, inline spinner on iOS — outside the sheet
          either way, so it isn't clipped by it. */}
      {showDatePicker && (
        <DateTimePicker
          value={toPickerDate(date)}
          mode="date"
          display="default"
          onChange={handleDateChange}
        />
      )}
    </>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    // Bottom padding clears the pinned footer, so the notes field can still be
    // scrolled above it.
    content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: 120 },

    amountRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    amountSymbol: { fontFamily: fonts.body, fontSize: 28, color: colors.textMuted, fontVariant: ['tabular-nums'] },
    amountInput: {
      flex: 1,
      minWidth: 0,
      paddingVertical: spacing.xs,
      fontFamily: fonts.bodyBold,
      fontSize: 36,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    currencyPill: {
      backgroundColor: colors.glassLight,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      paddingHorizontal: 16,
      minHeight: 44,
      justifyContent: 'center',
      alignItems: 'center',
    },
    currencyPillText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textSecondary },

    conversion: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: spacing.xs, fontVariant: ['tabular-nums'] },

    // Padding on the content rather than the row, so the last chip scrolls
    // clear of the edge.
    categoryRow: { flexDirection: 'row', gap: spacing.xs, paddingRight: spacing.xl, paddingVertical: spacing.md },
    categoryChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 44,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.full,
      paddingHorizontal: spacing.md,
    },
    categoryChipActive: { backgroundColor: colors.contactsTint, borderColor: colors.contacts },
    categoryEmoji: { fontSize: 14 },
    categoryText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.textSecondary },
    categoryTextActive: { color: colors.contacts, fontWeight: '600' },

    pickerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: 48,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      marginBottom: spacing.sm,
    },
    pickerIcon: { fontSize: 16 },
    pickerValue: { flex: 1, minWidth: 0, fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    pickerPlaceholder: { color: colors.textMuted },
    pickerChevron: { fontSize: 10, color: colors.textMuted },
    avatarChips: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    avatarChip: { fontSize: 14 },
    avatarOverflow: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textMuted, marginLeft: 2 },

    notesInput: {
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      fontFamily: fonts.body,
      fontSize: 14,
      color: colors.textPrimary,
      marginTop: spacing.xs,
    },

    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.md,
      paddingBottom: spacing.md,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
      backgroundColor: colors.modalBg,
    },
    cancelBtn: {
      minHeight: 44,
      paddingHorizontal: spacing.lg,
      justifyContent: 'center',
      alignItems: 'center',
    },
    cancelBtnText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textSecondary },
    saveBtn: {
      minHeight: 44,
      backgroundColor: colors.contacts,
      borderRadius: radius.full,
      paddingHorizontal: 40,
      justifyContent: 'center',
      alignItems: 'center',
    },
    saveBtnDisabled: { opacity: 0.4 },
    // Always the dark theme's near-white: this label sits on the solid blue
    // fill in both themes, where the light theme's near-black would be lost.
    saveBtnText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: darkColors.textPrimary, fontWeight: '600' },
  });
}
