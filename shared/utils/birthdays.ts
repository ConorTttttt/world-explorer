import { Person } from '../types';
import { daysInMonth } from './calendar';
import { todayString } from './tripStatus';

/**
 * Birthdays, stored on a contact as `--mm-dd` — ISO 8601's own form for a
 * recurring date, with no year.
 *
 * The year is deliberately absent. You meet someone on the road and learn the
 * day they were born long before you learn the year, and what the app does with
 * a birthday — tell you it's coming up — needs only the day and the month.
 * Contacts saved before the year was dropped still hold `yyyy-mm-dd`, so that
 * form is still parsed; the year is discarded rather than shown.
 *
 * Everything here works in whole calendar days rather than timestamps: a
 * birthday is a date on a calendar, not an instant, and comparing it against a
 * clock would put it a day out either side of the date line.
 */

const FULL_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NO_YEAR_RE = /^--(\d{2})-(\d{2})$/;

export interface ParsedBirthday {
  /** 1-12. */
  month: number;
  day: number;
}

export function parseBirthday(value: string | null | undefined): ParsedBirthday | null {
  const raw = value?.trim();
  if (!raw) return null;

  const full = FULL_RE.exec(raw);
  const partial = full ? null : NO_YEAR_RE.exec(raw);
  if (!full && !partial) return null;

  // A legacy value's year is matched only so the rest of it lines up — it is
  // read past here and never stored again.
  const month = Number(full ? full[2] : partial![1]);
  const day = Number(full ? full[3] : partial![2]);

  if (month < 1 || month > 12) return null;
  // Checked against a leap year, so 29 February is accepted without a year of
  // its own to prove it.
  if (day < 1 || day > daysInMonth(2000, month)) return null;

  return { month, day };
}

export function formatBirthdayValue(month: number, day: number): string {
  return `--${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "14 March". */
export function formatBirthday(value: string | null | undefined): string {
  const parsed = parseBirthday(value);
  if (!parsed) return '';

  // A fixed stand-in year, only ever there to get a month name out — the
  // formatter is never asked for it.
  const date = new Date(Date.UTC(2000, parsed.month - 1, parsed.day));
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

interface Today {
  year: number;
  month: number;
  day: number;
}

function parseToday(today: string): Today | null {
  const match = FULL_RE.exec(today);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/**
 * The day their birthday falls on in a given year.
 *
 * Someone born on 29 February has no birthday at all in three years out of
 * four, so those years it lands on the 28th — the last day of the month they
 * were actually born in, rather than spilling into March.
 */
function birthdayInYear(
  birthday: ParsedBirthday,
  year: number
): { month: number; day: number } {
  return {
    month: birthday.month,
    day: Math.min(birthday.day, daysInMonth(year, birthday.month)),
  };
}

/** Whole days from `today` to their next birthday. 0 means it's today. */
export function daysUntilBirthday(
  value: string | null | undefined,
  today: string = todayString()
): number | null {
  const birthday = parseBirthday(value);
  const now = parseToday(today);
  if (!birthday || !now) return null;

  const nowMs = Date.UTC(now.year, now.month - 1, now.day);

  // This year's, unless it has already gone — then next year's.
  for (const year of [now.year, now.year + 1]) {
    const occurrence = birthdayInYear(birthday, year);
    const ms = Date.UTC(year, occurrence.month - 1, occurrence.day);
    if (ms >= nowMs) return Math.round((ms - nowMs) / 86_400_000);
  }

  return null;
}

/** How far off it is, in words: "Today", "Tomorrow", "In 12 days". */
export function formatBirthdayCountdown(days: number): string {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 7) return `In ${days} days`;
  if (days < 14) return 'Next week';
  return `In ${Math.round(days / 7)} weeks`;
}

/** How far ahead a birthday is worth flagging on a contact's card. */
export const BIRTHDAY_SOON_DAYS = 30;

export interface UpcomingBirthday {
  person: Person;
  /** Whole days away; 0 is today. */
  days: number;
}

/** Contacts with a birthday inside `withinDays`, soonest first. */
export function getUpcomingBirthdays(
  people: Person[],
  today: string = todayString(),
  withinDays: number = BIRTHDAY_SOON_DAYS
): UpcomingBirthday[] {
  const out: UpcomingBirthday[] = [];

  people.forEach(person => {
    const days = daysUntilBirthday(person.birthday, today);
    if (days === null || days > withinDays) return;
    out.push({ person, days });
  });

  return out.sort((a, b) => a.days - b.days || a.person.name.localeCompare(b.person.name));
}
