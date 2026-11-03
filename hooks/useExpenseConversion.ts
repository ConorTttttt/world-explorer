import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TripExpense } from '../shared/types';
import { convertAmount, getRatesForDate } from '../shared/utils/currency';
import { actualBankConversion, needsExpenseConversion } from '../shared/utils/expenseCurrency';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

interface ConversionState {
  /** Amounts still lacking a figure in this trip's reporting currency. */
  pendingCount: number;
  isConverting: boolean;
  hasTried: boolean;
  /** Reattempt failed lookups, e.g. after returning online. */
  retry: () => void;
}

interface Converted {
  amountHome: number;
  rate: number;
  original: TripExpense;
}

/**
 * Ensures every expense has a figure in the *trip's* reporting currency.
 *
 * Handles both never-converted bank imports and amounts previously converted
 * for another currency. Historic rates are used for the transaction's own day.
 * Pending values are never reported using an old currency.
 */
export function useExpenseConversion(
  expenses: TripExpense[],
  setExpenses: (updater: (prev: TripExpense[]) => TripExpense[]) => void,
  isLoaded: boolean,
  targetCurrency: string
): ConversionState {
  const target = targetCurrency.toUpperCase();
  const [isConverting, setIsConverting] = useState(false);
  const [hasTried, setHasTried] = useState(false);
  const [retryVersion, setRetryVersion] = useState(0);
  const attempted = useRef(new Set<string>());

  const retry = useCallback(() => {
    attempted.current.clear();
    setHasTried(false);
    setRetryVersion(v => v + 1);
  }, []);

  const pending = useMemo(
    () => expenses.filter(e => needsExpenseConversion(e, target)),
    [expenses, target]
  );

  useEffect(() => {
    if (!isLoaded || pending.length === 0) {
      setIsConverting(false);
      return;
    }

    const direct = new Map<string, Converted>();
    const groups = new Map<string, TripExpense[]>();
    const requested: string[] = [];

    pending.forEach(expense => {
      const attemptKey = [
        expense.id, target, expense.currency, expense.date, String(expense.amount),
      ].join('|');

      // A bank-provided charged amount is more accurate than an ECB reference
      // rate. Restore it when switching back to the bank's original currency.
      const actual = actualBankConversion(expense, target);
      if (actual) {
        direct.set(expense.id, {
          amountHome: actual.amountHome,
          rate: actual.exchangeRate,
          original: expense,
        });
        return;
      }

      if (expense.currency.toUpperCase() === target) {
        direct.set(expense.id, {
          amountHome: round2(expense.amount), rate: 1, original: expense,
        });
        return;
      }
      if (attempted.current.has(attemptKey)) return;
      attempted.current.add(attemptKey);
      requested.push(attemptKey);

      const group = groups.get(expense.date);
      if (group) group.push(expense);
      else groups.set(expense.date, [expense]);
    });

    if (direct.size === 0 && groups.size === 0) return;

    let cancelled = false;
    let completed = false;
    setIsConverting(groups.size > 0);

    const run = async () => {
      const converted = new Map(direct);

      // Match the importer: a small parallel pool for many dates, without
      // hammering the free exchange-rate API or blocking the review screen.
      const jobs = Array.from(groups);
      let jobIndex = 0;
      const worker = async () => {
        while (!cancelled && jobIndex < jobs.length) {
          const [date, group] = jobs[jobIndex++];
          try {
            const rates = await getRatesForDate(target, date);
            group.forEach(expense => {
              const rate = convertAmount(1, expense.currency, target, rates);
              if (Number.isFinite(rate) && rate > 0) {
                converted.set(expense.id, {
                  amountHome: round2(expense.amount * rate),
                  rate, original: expense,
                });
              }
            });
          } catch {
            // Offline or unsupported currency: keep amounts pending and make
            // the Retry control available once the first attempt finishes.
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, () => worker()));

      completed = true;
      if (!cancelled && converted.size) {
        setExpenses(prev => prev.map(expense => {
          const c = converted.get(expense.id);
          // Don't overwrite a row the user edited while conversion was running.
          if (!c || expense.amount !== c.original.amount ||
              expense.currency !== c.original.currency ||
              expense.date !== c.original.date) return expense;
          return {
            ...expense,
            amountHome: c.amountHome,
            homeCurrency: target,
            exchangeRate: c.rate,
          };
        }));
      }
      if (!cancelled) {
        setIsConverting(false);
        setHasTried(true);
      }
    };

    run().catch(() => {
      completed = true;
      if (!cancelled) {
        setIsConverting(false);
        setHasTried(true);
      }
    });

    return () => {
      cancelled = true;
      // If the reporting currency or expense list changed mid-request, retry
      // those rows in the new pass rather than treating a cancelled fetch as
      // a completed failure.
      if (!completed) requested.forEach(key => attempted.current.delete(key));
    };
  }, [isLoaded, pending, setExpenses, target, retryVersion]);

  return { pendingCount: pending.length, isConverting, hasTried, retry };
}
