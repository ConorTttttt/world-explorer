import { Trip, TripExpense } from '../types';

/**
 * Budgets belong to individual trips. Changing a trip's budget currency must
 * never silently change the account-wide default for other trips.
 */
export function reportingCurrencyForTrip(
  trip: Pick<Trip, 'budgetCurrency'>,
  defaultCurrency: string
): string {
  return (trip.budgetCurrency || defaultCurrency || 'GBP').toUpperCase();
}

/**
 * A real bank charge takes precedence when reporting in that bank's balance
 * currency. Unlike an ECB estimate, this amount includes any bank fees or
 * spread already reflected in the exported charge.
 */
export function actualBankConversion(
  expense: TripExpense,
  currency: string
): { amountHome: number; exchangeRate: number } | null {
  if (expense.bankHomeCurrency?.toUpperCase() !== currency.toUpperCase() ||
      typeof expense.bankAmountHome !== 'number' ||
      !Number.isFinite(expense.bankAmountHome) ||
      typeof expense.bankExchangeRate !== 'number' ||
      !Number.isFinite(expense.bankExchangeRate)) return null;
  return { amountHome: expense.bankAmountHome, exchangeRate: expense.bankExchangeRate };
}

export function needsExpenseConversion(expense: TripExpense, targetCurrency: string): boolean {
  return expense.amountHome === null ||
    expense.homeCurrency.toUpperCase() !== targetCurrency.toUpperCase();
}

/**
 * A stale converted figure must never be displayed under a new currency label.
 * This is a display-only projection; actual conversions happen through the
 * historical-rate hook and are saved atomically with their currency labels.
 */
export function expensesForCurrency(
  expenses: TripExpense[],
  targetCurrency: string
): TripExpense[] {
  const target = targetCurrency.toUpperCase();
  return expenses.map(expense =>
    expense.homeCurrency.toUpperCase() === target
      ? expense
      : { ...expense, amountHome: null, exchangeRate: null, homeCurrency: target }
  );
}
