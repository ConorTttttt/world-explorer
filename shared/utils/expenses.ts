import { ExpenseCategory, TripExpense } from '../types';
import { todayString } from './tripStatus';

/**
 * How each category is shown. A Record rather than a list because the order
 * lives in EXPENSE_CATEGORIES (hooks/useExpenses) — one ordering, used by both
 * the pickers and the per-category totals.
 *
 * `short` is for the chip row in the expense sheet, where eight chips have to
 * fit a scrollable line; `label` is for anywhere with room to spell it out.
 */
export const EXPENSE_CATEGORY_META: Record<
  ExpenseCategory,
  { label: string; short: string; emoji: string }
> = {
  accommodation: { label: 'Accommodation', short: 'Stay', emoji: '🏨' },
  food: { label: 'Food & Drink', short: 'Food', emoji: '🍽️' },
  transport: { label: 'Transport', short: 'Transport', emoji: '🚗' },
  activities: { label: 'Activities', short: 'Activities', emoji: '🎭' },
  shopping: { label: 'Shopping', short: 'Shopping', emoji: '🛍️' },
  health: { label: 'Health', short: 'Health', emoji: '💊' },
  communication: { label: 'Communication', short: 'Comms', emoji: '📱' },
  other: { label: 'Other', short: 'Other', emoji: '🔧' },
};

/**
 * Falls back to "other" rather than returning undefined: an expense written by
 * a later version of the app with a category this one doesn't know should still
 * draw a row, not crash one.
 */
export function getCategoryMeta(category: ExpenseCategory) {
  return EXPENSE_CATEGORY_META[category] ?? EXPENSE_CATEGORY_META.other;
}

const MS_PER_DAY = 86_400_000;

/** yyyy-mm-dd `delta` days from `date`, in UTC so DST can't shift the result. */
function shiftDay(date: string, delta: number): string {
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms)) return date;
  return new Date(ms + delta * MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * A date group's heading: "Today" and "Yesterday" for the two dates people
 * actually think of by name, and a short weekday-and-date for everything else.
 *
 * The year is appended only when it isn't the current one — on a trip from two
 * years ago "Mon 3 Jun" alone is genuinely ambiguous, while repeating this
 * year on every heading is noise.
 */
export function formatExpenseDay(date: string, today: string = todayString()): string {
  if (!date) return 'Undated';
  if (date === today) return 'Today';
  if (date === shiftDay(today, -1)) return 'Yesterday';

  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;

  const sameYear = date.slice(0, 4) === today.slice(0, 4);
  return parsed.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/**
 * The stop an expense logged on `date` most likely belongs to: the one whose
 * own date sits closest to it, in either direction.
 *
 * Undated stops can't be ranked, so they only come into it when no stop has a
 * date at all — then the first is as good a guess as any, and being wrong costs
 * one tap. Null when the trip has no stops.
 */
export function nearestStopLabel(
  places: { label: string; date?: string }[],
  date: string
): string | null {
  if (places.length === 0) return null;

  const target = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(target)) return places[0].label;

  let bestLabel: string | null = null;
  let bestDistance = Infinity;

  places.forEach(place => {
    if (!place.date) return;
    const ms = Date.parse(`${place.date}T00:00:00Z`);
    if (Number.isNaN(ms)) return;

    const distance = Math.abs(ms - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestLabel = place.label;
    }
  });

  return bestLabel ?? places[0].label;
}

export interface ExpenseDayGroup {
  /** yyyy-mm-dd, or '' for expenses with no date on them. */
  date: string;
  expenses: TripExpense[];
  /** The day's spend in the home currency, skipping unconverted expenses. */
  total: number;
}

/**
 * Expenses bucketed by date, newest day first, and newest-logged first within
 * a day. Undated expenses sort last on their own — empty string is below every
 * real date in a descending string sort, which is exactly where they belong.
 */
export function groupExpensesByDay(expenses: TripExpense[]): ExpenseDayGroup[] {
  const groups = new Map<string, TripExpense[]>();

  expenses.forEach(expense => {
    const date = expense.date || '';
    const bucket = groups.get(date);
    if (bucket) bucket.push(expense);
    else groups.set(date, [expense]);
  });

  return Array.from(groups.entries())
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, group]) => ({
      date,
      expenses: [...group].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
      total: group.reduce((sum, expense) => sum + (expense.amountHome ?? 0), 0),
    }));
}

export interface BudgetProgress {
  /** Share of the budget spent, unclamped — reads past 100 once it's blown. */
  percent: number;
  /** The same figure clamped to 100, for the width of the filled track. */
  fillPercent: number;
  isOver: boolean;
  /** How far past the budget, or 0 while still inside it. */
  overBy: number;
  /** What's left, floored at 0 — the overage is reported by `overBy`. */
  remaining: number;
}

export function getBudgetProgress(budget: number, spent: number): BudgetProgress {
  // A zero or missing budget has no proportion to show; reporting 0% keeps the
  // bar empty rather than rendering NaN% wide.
  const percent = budget > 0 ? (spent / budget) * 100 : 0;
  const difference = budget - spent;

  return {
    percent,
    fillPercent: Math.min(100, Math.max(0, percent)),
    isOver: difference < 0,
    overBy: difference < 0 ? -difference : 0,
    remaining: Math.max(0, difference),
  };
}

/**
 * The subset of colour tokens the budget bar needs, declared structurally so
 * this folder stays free of app-level imports — ColorTokens satisfies it as-is.
 * Same approach as tripStatusPalette.
 */
export interface BudgetColorTokens {
  visited: string;
  want: string;
  danger: string;
}

/**
 * Green below 80% of the budget, amber from there to the line, red once it's
 * reached. Spending exactly the budget counts as red: there's nothing left, and
 * amber would imply otherwise.
 */
export function budgetToneColor(percent: number, colors: BudgetColorTokens): string {
  if (percent >= 100) return colors.danger;
  if (percent >= 80) return colors.want;
  return colors.visited;
}

/**
 * A typed amount as a number, or null when it isn't one.
 *
 * Accepts a comma as the decimal separator: Android shows a locale keypad, so
 * someone in France types "12,50" and means twelve fifty. Thousands separators
 * are stripped for the same reason — "1 200" and "1,200" both mean 1200 here,
 * which is safe because a lone comma has already been read as a decimal point.
 */
export function parseAmountInput(text: string): number | null {
  const cleaned = text.trim().replace(/\s/g, '');
  if (!cleaned) return null;

  // One comma and no dot means the comma is the decimal point.
  const normalised =
    !cleaned.includes('.') && (cleaned.match(/,/g) ?? []).length === 1
      ? cleaned.replace(',', '.')
      : cleaned.replace(/,/g, '');

  const value = Number(normalised);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}
