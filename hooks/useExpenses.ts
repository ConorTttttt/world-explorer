import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ExpenseCategory,
  JetlagUserProfile,
  Person,
  Settlement,
  TripExpense,
  UserSettings,
} from '../shared/types';
import { daysUntil } from '../shared/utils/dates';
import { todayString } from '../shared/utils/tripStatus';
import { useStorage } from './useStorage';

/**
 * Expenses are stored per trip rather than in one list, so opening a trip reads
 * only its own spend and a long-running traveller's history never turns into a
 * single ever-growing key. Exported so backup/export and any future migration
 * can name them rather than repeating the strings.
 */
export const EXPENSES_KEY_PREFIX = 'we_expenses_';
export const USER_SETTINGS_KEY = 'we_user_settings';

export function expensesKey(tripId: string): string {
  return `${EXPENSES_KEY_PREFIX}${tripId}`;
}

/**
 * Every category, in the order a picker should list them: roughly what costs
 * most first. getSpentByCategory relies on this being complete — it seeds a
 * zero for each so the returned record always has every key.
 */
export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'accommodation',
  'food',
  'transport',
  'activities',
  'shopping',
  'health',
  'communication',
  'other',
];

/**
 * The sleep schedule a jetlag plan starts from before anyone has told it
 * otherwise: a conventional 07:00–23:00 day, no strong chronotype either way,
 * and melatonin assumed available — it's the profile that produces the most
 * complete plan, and the settings screen is where it gets narrowed down.
 */
export const DEFAULT_JETLAG_PROFILE: JetlagUserProfile = {
  usualWakeTime: '07:00',
  usualSleepTime: '23:00',
  chronotype: 'neutral',
  melatoninAvailable: true,
  preTripDays: 3,
};

/** Module-level so the reference is stable across renders. */
export const DEFAULT_USER_SETTINGS: UserSettings = {
  homeCurrency: 'GBP',
  homeLocation: null,
  homeCity: 'London',
  homeCountry: 'United Kingdom',
  jetlagProfile: DEFAULT_JETLAG_PROFILE,
};

/**
 * The jetlag profile out of a settings record, defaulted field by field.
 *
 * Stored settings replace the defaults wholesale rather than merging into them,
 * so anyone whose settings were written before this existed reads back a record
 * with no profile at all — and one written by a later version could be missing
 * a single field. Both cases land here rather than as `undefined` halfway
 * through generating a plan.
 */
export function getJetlagProfile(settings: UserSettings): JetlagUserProfile {
  return { ...DEFAULT_JETLAG_PROFILE, ...(settings.jetlagProfile ?? {}) };
}

/* -------------------------------------------------------------------------- */
/* Hooks                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * One trip's expenses. Returns the same `[value, setValue, isLoaded]` tuple
 * useStorage does, and inherits its cross-screen syncing — adding an expense on
 * one screen updates every other screen showing the same trip.
 */
export function useExpenses(tripId: string) {
  return useStorage<TripExpense[]>(expensesKey(tripId), []);
}

export function useUserSettings() {
  return useStorage<UserSettings>(USER_SETTINGS_KEY, DEFAULT_USER_SETTINGS);
}

/**
 * Every expense across every trip, flattened — the basis for lifetime stats.
 *
 * Returns `[expenses, isLoaded, reload]`. Unlike the useStorage-backed hooks
 * this is a snapshot rather than a live view: it spans many keys, so a write to
 * any one of them can't notify it. Tab screens stay mounted, so a screen using
 * this should call `reload` when it regains focus, otherwise it keeps showing
 * the totals from whenever it first mounted.
 */
export function useAllExpenses() {
  const [expenses, setExpenses] = useState<TripExpense[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  const reload = useCallback(async () => {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const expenseKeys = keys.filter(key => key.startsWith(EXPENSES_KEY_PREFIX));

      const pairs = expenseKeys.length > 0 ? await AsyncStorage.multiGet(expenseKeys) : [];

      const all: TripExpense[] = [];
      pairs.forEach(([, value]) => {
        if (!value) return;
        try {
          const parsed = JSON.parse(value);
          if (Array.isArray(parsed)) all.push(...(parsed as TripExpense[]));
        } catch (err) {
          // One unreadable trip shouldn't cost the totals of all the others.
          console.error(err);
        }
      });

      setExpenses(all);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoaded(true);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return [expenses, isLoaded, reload] as const;
}

/* -------------------------------------------------------------------------- */
/* Totals                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Every total below adds up `amountHome`, never `amount`: only the home-currency
 * figure is comparable across a trip that spent euros, koruna and forint.
 * Expenses whose conversion failed carry a null there and are skipped rather
 * than counted as zero — a total that quietly drops a spend is worse than one
 * the UI can flag as incomplete.
 */
export function getTotalSpent(expenses: TripExpense[]): number {
  return expenses.reduce((total, expense) => total + (expense.amountHome ?? 0), 0);
}

export function getSpentByCategory(expenses: TripExpense[]): Record<ExpenseCategory, number> {
  const totals = {} as Record<ExpenseCategory, number>;
  // Seeded with every category so a chart can render a full axis without
  // having to know which categories happened to be used.
  EXPENSE_CATEGORIES.forEach(category => {
    totals[category] = 0;
  });

  expenses.forEach(expense => {
    if (expense.amountHome === null) return;
    // Guards against a category written by a later version of the app.
    if (!(expense.category in totals)) return;
    totals[expense.category] += expense.amountHome;
  });

  return totals;
}

/** Spend per yyyy-mm-dd. Only dates with spend appear. */
export function getSpentByDay(expenses: TripExpense[]): Record<string, number> {
  const totals: Record<string, number> = {};

  expenses.forEach(expense => {
    if (expense.amountHome === null || !expense.date) return;
    totals[expense.date] = (totals[expense.date] ?? 0) + expense.amountHome;
  });

  return totals;
}

/** Spend per stop. Expenses not tied to a stop are left out entirely. */
export function getSpentByStop(expenses: TripExpense[]): Record<string, number> {
  const totals: Record<string, number> = {};

  expenses.forEach(expense => {
    if (expense.amountHome === null || !expense.stopLabel) return;
    totals[expense.stopLabel] = (totals[expense.stopLabel] ?? 0) + expense.amountHome;
  });

  return totals;
}

/**
 * What's left to spend per day for the rest of the trip.
 *
 * Today counts as a day still to come, so a trip ending today has one day left
 * rather than zero — which also keeps the division safe. `dailyRemaining` goes
 * negative once the budget is blown, and the caller decides how to say so.
 *
 * Null when there's no end date or it has already passed: a finished trip has
 * no days to spread the remainder over, and "per day" stops meaning anything.
 */
export function getDailyBudgetRemaining(
  budget: number,
  spent: number,
  tripEndDate: string,
  today: string = todayString()
): { dailyRemaining: number; daysLeft: number } | null {
  if (!tripEndDate) return null;

  const remaining = daysUntil(tripEndDate, today);
  if (remaining === null || remaining < 0) return null;

  const daysLeft = remaining + 1;
  return { dailyRemaining: (budget - spent) / daysLeft, daysLeft };
}

/* -------------------------------------------------------------------------- */
/* Settlement                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * The user has no Person record, so they're represented by a null id
 * throughout. Map keys can't be null, so inside the aggregation they're the
 * empty string instead, converted back on the way out.
 */
const USER_KEY = '';
const PAIR_SEPARATOR = '|';

/** Debts below this round to nothing and aren't worth a line on screen. */
const SETTLEMENT_EPSILON = 0.01;

/**
 * Records `amount` owed from one person to another, netted against anything
 * already owed the other way.
 *
 * The pair is keyed in a fixed order with the sign carrying the direction,
 * which is what makes the netting fall out for free: A owing B £30 and B owing
 * A £10 land on the same key as +30 and -10.
 */
function addDebt(net: Map<string, number>, from: string, to: string, amount: number): void {
  if (from === to) return;

  const forward = from < to;
  const key = forward ? `${from}${PAIR_SEPARATOR}${to}` : `${to}${PAIR_SEPARATOR}${from}`;
  net.set(key, (net.get(key) ?? 0) + (forward ? amount : -amount));
}

/**
 * Who owes whom once a trip's shared expenses are netted off.
 *
 * Each expense with people on it splits equally between them and the user, and
 * whoever paid is owed everyone else's share back. Debts between the same two
 * people cancel: £30 one way and £10 the other comes out as £20 one way, so the
 * result is a short list of payments to actually make rather than a ledger.
 *
 * `people` is the contact list, used to drop ids that no longer resolve — a
 * deleted contact can't be shown or paid. Dropping a sharer re-splits that
 * expense between whoever is left; an expense whose *payer* was deleted is
 * skipped outright, since there's nobody left to owe.
 */
export function calculateSettlement(expenses: TripExpense[], people: Person[]): Settlement[] {
  const known = new Set(people.map(person => person.id));
  const net = new Map<string, number>();
  let currency = '';

  expenses.forEach(expense => {
    if (expense.amountHome === null) return;
    if (expense.payerId !== null && !known.has(expense.payerId)) return;

    const sharers = Array.from(new Set(expense.personIds.filter(id => known.has(id))));
    if (sharers.length === 0) return;

    // The user always shares too, hence the + 1.
    const share = expense.amountHome / (sharers.length + 1);
    const payer = expense.payerId ?? USER_KEY;

    // The payer's own share isn't a debt to themselves; addDebt drops it.
    [...sharers, USER_KEY].forEach(sharer => addDebt(net, sharer, payer, share));

    if (!currency) currency = expense.homeCurrency;
  });

  const settlements: Settlement[] = [];

  net.forEach((amount, key) => {
    const rounded = Math.round(Math.abs(amount) * 100) / 100;
    if (rounded < SETTLEMENT_EPSILON) return;

    const [first, second] = key.split(PAIR_SEPARATOR);
    // A positive net runs in the direction the key was built in.
    const [from, to] = amount > 0 ? [first, second] : [second, first];

    settlements.push({
      fromPersonId: from === USER_KEY ? null : from,
      toPersonId: to === USER_KEY ? null : to,
      amount: rounded,
      currency: currency || DEFAULT_USER_SETTINGS.homeCurrency,
    });
  });

  // Biggest debts first — those are the ones worth settling.
  return settlements.sort((a, b) => b.amount - a.amount);
}
