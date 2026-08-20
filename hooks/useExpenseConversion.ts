import { useEffect, useMemo, useRef, useState } from 'react';
import { TripExpense } from '../shared/types';
import { convertAmount, getRatesForDate } from '../shared/utils/currency';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

interface ConversionState {
  /** Expenses still carrying no home-currency figure. */
  pendingCount: number;
  /** True while rates are being fetched. */
  isConverting: boolean;
  /**
   * False until a pass has finished. Lets the UI say "converting" rather than
   * "not converted" on the first frame, before anything has been tried — the
   * difference between a wait and a failure.
   */
  hasTried: boolean;
}

/**
 * Fills in the home-currency figure for any expense that hasn't got one.
 *
 * Expenses logged through the sheet convert as they're saved, but imported ones
 * arrive with `amountHome: null` — there's no rate to hand for a transaction
 * from three weeks ago at the moment it's read out of a CSV. Every total in the
 * app sums `amountHome` and skips nulls, so until this runs an imported trip
 * reads as nothing spent.
 *
 * Rates are fetched per *transaction date*, not today's: a bank statement is a
 * record of what things actually cost on the day, and converting a month of
 * spending at one afternoon's rate would quietly misstate the lot.
 */
export function useExpenseConversion(
  expenses: TripExpense[],
  setExpenses: (updater: (prev: TripExpense[]) => TripExpense[]) => void,
  isLoaded: boolean,
  fallbackHomeCurrency: string
): ConversionState {
  const [isConverting, setIsConverting] = useState(false);
  const [hasTried, setHasTried] = useState(false);

  /**
   * Date/currency pairs already tried. A failed fetch marks its pair too, so
   * being offline costs one attempt rather than a request on every render. The
   * set lives with the component, so leaving the tab and coming back retries.
   */
  const attempted = useRef(new Set<string>());
  const running = useRef(false);

  const pending = useMemo(() => expenses.filter(e => e.amountHome === null), [expenses]);

  useEffect(() => {
    if (!isLoaded || pending.length === 0 || running.current) return;

    // Same-currency rows need no rate at all — the figure is the amount.
    // Anything else is grouped by the day it happened, so a week of spending
    // in one place costs one request per day rather than one per transaction.
    const direct = new Map<string, { amountHome: number; rate: number }>();
    const groups = new Map<string, TripExpense[]>();

    pending.forEach(expense => {
      const home = expense.homeCurrency || fallbackHomeCurrency;

      if (expense.currency === home) {
        direct.set(expense.id, { amountHome: round2(expense.amount), rate: 1 });
        return;
      }

      const key = `${home}|${expense.date}`;
      if (attempted.current.has(key)) return;

      const group = groups.get(key);
      if (group) group.push(expense);
      else groups.set(key, [expense]);
    });

    if (direct.size === 0 && groups.size === 0) return;

    running.current = true;
    let cancelled = false;
    if (groups.size > 0) setIsConverting(true);

    const run = async () => {
      const converted = new Map(direct);

      for (const [key, group] of groups) {
        attempted.current.add(key);
        const separator = key.indexOf('|');
        const home = key.slice(0, separator);
        const date = key.slice(separator + 1);

        try {
          const rates = await getRatesForDate(home, date);
          group.forEach(expense => {
            // One unit converted gives the rate, which is worth storing
            // alongside the figure so it can be explained later.
            const rate = convertAmount(1, expense.currency, home, rates);
            if (Number.isFinite(rate)) {
              converted.set(expense.id, { amountHome: round2(expense.amount * rate), rate });
            }
          });
        } catch {
          // Offline, or a currency the ECB doesn't publish. The rows stay
          // unconverted and the tab keeps saying so.
        }
      }

      if (!cancelled && converted.size > 0) {
        setExpenses(prev =>
          prev.map(expense => {
            const result = converted.get(expense.id);
            return result
              ? { ...expense, amountHome: result.amountHome, exchangeRate: result.rate }
              : expense;
          })
        );
      }

      running.current = false;
      if (!cancelled) {
        setIsConverting(false);
        setHasTried(true);
      }
    };

    run().catch(() => {
      running.current = false;
      if (!cancelled) {
        setIsConverting(false);
        setHasTried(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isLoaded, pending, setExpenses, fallbackHomeCurrency]);

  return { pendingCount: pending.length, isConverting, hasTried };
}
