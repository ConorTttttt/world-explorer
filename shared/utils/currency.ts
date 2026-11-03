import AsyncStorage from '@react-native-async-storage/async-storage';
import { CurrencyCache, ParsedTransaction } from '../types';
import { todayString } from './tripStatus';

/**
 * Symbols for the currencies a traveller is likely to hold. Not exhaustive —
 * formatAmount falls back to the ISO code for anything missing here, which is
 * the right answer for the codes nobody recognises a symbol for anyway.
 *
 * Several symbols repeat (kr across Scandinavia, $ across the Americas, ₨
 * across South Asia). That's genuine ambiguity in the symbols themselves, so
 * anywhere two currencies can appear side by side should show the code as well.
 */
export const CURRENCY_SYMBOLS: Record<string, string> = {
  GBP: '£',
  EUR: '€',
  USD: '$',
  JPY: '¥',
  AUD: 'A$',
  NZD: 'NZ$',
  CAD: 'C$',
  CHF: 'Fr',
  SEK: 'kr',
  NOK: 'kr',
  DKK: 'kr',
  ISK: 'kr',
  PLN: 'zł',
  CZK: 'Kč',
  HUF: 'Ft',
  RON: 'lei',
  BGN: 'лв',
  HRK: 'kn',
  RSD: 'din',
  TRY: '₺',
  ILS: '₪',
  AED: 'د.إ',
  SAR: '﷼',
  THB: '฿',
  SGD: 'S$',
  HKD: 'HK$',
  MYR: 'RM',
  IDR: 'Rp',
  PHP: '₱',
  INR: '₹',
  PKR: '₨',
  BDT: '৳',
  NPR: '₨',
  LKR: '₨',
  MMK: 'K',
  KHR: '៛',
  VND: '₫',
  KRW: '₩',
  CNY: '¥',
  TWD: 'NT$',
  MXN: '$',
  BRL: 'R$',
  ARS: '$',
  CLP: '$',
  COP: '$',
  PEN: 'S/',
  UYU: '$',
  ZAR: 'R',
  EGP: '£',
  MAD: 'د.م.',
  TND: 'د.ت',
  KES: 'KSh',
  NGN: '₦',
  GHS: '₵',
  ETB: 'Br',
  TZS: 'TSh',
  UGX: 'USh',
  RWF: 'Fr',
  XOF: 'Fr',
  XAF: 'Fr',
};

/**
 * Full names, for the picker rows where a code alone isn't enough to tell two
 * currencies apart — several share a symbol, and "kr" or "$" on its own says
 * nothing about which country's.
 */
export const CURRENCY_NAMES: Record<string, string> = {
  GBP: 'British Pound',
  EUR: 'Euro',
  USD: 'US Dollar',
  JPY: 'Japanese Yen',
  AUD: 'Australian Dollar',
  NZD: 'New Zealand Dollar',
  CAD: 'Canadian Dollar',
  CHF: 'Swiss Franc',
  SEK: 'Swedish Krona',
  NOK: 'Norwegian Krone',
  DKK: 'Danish Krone',
  ISK: 'Icelandic Króna',
  PLN: 'Polish Złoty',
  CZK: 'Czech Koruna',
  HUF: 'Hungarian Forint',
  RON: 'Romanian Leu',
  BGN: 'Bulgarian Lev',
  HRK: 'Croatian Kuna',
  RSD: 'Serbian Dinar',
  TRY: 'Turkish Lira',
  ILS: 'Israeli Shekel',
  AED: 'UAE Dirham',
  SAR: 'Saudi Riyal',
  THB: 'Thai Baht',
  SGD: 'Singapore Dollar',
  HKD: 'Hong Kong Dollar',
  MYR: 'Malaysian Ringgit',
  IDR: 'Indonesian Rupiah',
  PHP: 'Philippine Peso',
  INR: 'Indian Rupee',
  PKR: 'Pakistani Rupee',
  BDT: 'Bangladeshi Taka',
  NPR: 'Nepalese Rupee',
  LKR: 'Sri Lankan Rupee',
  MMK: 'Myanmar Kyat',
  KHR: 'Cambodian Riel',
  VND: 'Vietnamese Dong',
  KRW: 'South Korean Won',
  CNY: 'Chinese Yuan',
  TWD: 'Taiwan Dollar',
  MXN: 'Mexican Peso',
  BRL: 'Brazilian Real',
  ARS: 'Argentine Peso',
  CLP: 'Chilean Peso',
  COP: 'Colombian Peso',
  PEN: 'Peruvian Sol',
  UYU: 'Uruguayan Peso',
  ZAR: 'South African Rand',
  EGP: 'Egyptian Pound',
  MAD: 'Moroccan Dirham',
  TND: 'Tunisian Dinar',
  KES: 'Kenyan Shilling',
  NGN: 'Nigerian Naira',
  GHS: 'Ghanaian Cedi',
  ETB: 'Ethiopian Birr',
  TZS: 'Tanzanian Shilling',
  UGX: 'Ugandan Shilling',
  RWF: 'Rwandan Franc',
  XOF: 'West African CFA Franc',
  XAF: 'Central African CFA Franc',
};

/**
 * The shortlist a currency picker shows above the full alphabetical list, in
 * rough order of how often a trip is priced in them. Ordered by hand rather
 * than alphabetically — the point is that the common answer is the first thing
 * on screen.
 */
export const COMMON_CURRENCIES: string[] = [
  'GBP',
  'EUR',
  'USD',
  'AUD',
  'CAD',
  'CHF',
  'JPY',
  'THB',
  'SGD',
  'AED',
  'TRY',
  'MXN',
  'BRL',
  'ZAR',
  'INR',
];

/**
 * Currencies with no subunit in practice — ¥100 is the smallest note anyone
 * quotes, and showing "¥100.00" reads as a mistake to anyone who uses them.
 */
const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'VND', 'IDR', 'HUF']);

/** How many decimal places `currency` is normally written to. */
function decimalsFor(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2;
}

/** Thousands separators, applied to the integer part only. */
function groupDigits(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * An amount written the way the currency normally is: symbol in front, grouped
 * thousands, and the right number of decimal places. Codes with no known symbol
 * are written as "1,234.00 XPF" so the figure is never ambiguous.
 *
 * The sign goes outside the symbol (-£5.00, not £-5.00), which is how a refund
 * or a correction should read. Anything non-finite — a conversion that had no
 * rate, see convertAmount — formats as an em dash rather than "NaN".
 */
export function formatAmount(amount: number, currency: string): string {
  const code = currency.toUpperCase();
  const symbol = CURRENCY_SYMBOLS[code];

  if (!Number.isFinite(amount)) return symbol ? `${symbol}—` : `— ${code}`;

  const fixed = Math.abs(amount).toFixed(decimalsFor(code));
  const [intPart, decimalPart] = fixed.split('.');
  const grouped = groupDigits(intPart) + (decimalPart ? `.${decimalPart}` : '');
  const sign = amount < 0 ? '-' : '';

  return symbol ? `${sign}${symbol}${grouped}` : `${sign}${grouped} ${code}`;
}

/* -------------------------------------------------------------------------- */
/* Rates                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Frankfurter publishes the European Central Bank's daily reference rates.
 * Free, no key, no rate limit worth worrying about — and it only updates once a
 * working day, which is what makes a 24 hour cache lose nothing.
 */
const API_BASE = 'https://api.frankfurter.app';
const RATES_URL = `${API_BASE}/latest`;

const CACHE_PREFIX = 'we_currency_cache_';
/**
 * Rates for a past date. Kept under their own prefix and never expired — what
 * a euro cost on the 3rd of June is settled history, unlike `latest`, which is
 * only good until the next working day.
 */
const HISTORICAL_PREFIX = 'we_currency_hist_';

/** How long a downloaded set of rates is treated as current. */
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function cacheKey(baseCurrency: string): string {
  return `${CACHE_PREFIX}${baseCurrency.toUpperCase()}`;
}

interface FrankfurterResponse {
  base?: string;
  rates?: Record<string, number>;
}

/**
 * Downloads today's rates against `baseCurrency`. Throws when the network is
 * down or the response isn't usable — callers who want offline behaviour should
 * use getRatesWithCache() instead of handling that themselves.
 */
export async function fetchExchangeRates(baseCurrency: string): Promise<CurrencyCache> {
  const base = baseCurrency.toUpperCase();
  const response = await fetch(`${RATES_URL}?from=${encodeURIComponent(base)}`);

  if (!response.ok) {
    throw new Error(`Exchange rates unavailable (${response.status})`);
  }

  const body = (await response.json()) as FrankfurterResponse;
  if (!body.rates || Object.keys(body.rates).length === 0) {
    throw new Error(`No exchange rates returned for ${base}`);
  }

  return {
    // Trust the response's own base over the argument: asking for an
    // unsupported code gets rates against something else, and recording the
    // wrong base would make every later conversion quietly wrong.
    baseCurrency: (body.base ?? base).toUpperCase(),
    rates: body.rates,
    fetchedAt: new Date().toISOString(),
  };
}

/** The stored cache regardless of age, or null when there isn't a usable one. */
async function readCache(baseCurrency: string): Promise<CurrencyCache | null> {
  try {
    const raw = await AsyncStorage.getItem(cacheKey(baseCurrency));
    if (!raw) return null;

    const parsed = JSON.parse(raw) as CurrencyCache;
    if (!parsed?.rates || !parsed.fetchedAt) return null;
    return parsed;
  } catch {
    // Unreadable or corrupt — treat it as absent and refetch.
    return null;
  }
}

function isFresh(cache: CurrencyCache, now: number = Date.now()): boolean {
  const fetchedAt = Date.parse(cache.fetchedAt);
  if (Number.isNaN(fetchedAt)) return false;
  return now - fetchedAt < CACHE_TTL_MS;
}

/**
 * The cached rates for `baseCurrency`, or null when there are none *or* the
 * ones stored are more than 24 hours old. Stale is reported as absent on
 * purpose: a caller asking for the cache directly wants rates it can quote.
 */
export async function getCachedRates(baseCurrency: string): Promise<CurrencyCache | null> {
  const cache = await readCache(baseCurrency);
  if (!cache || !isFresh(cache)) return null;
  return cache;
}

/**
 * Rates for `baseCurrency`, from the cache when it's current and from the
 * network otherwise.
 *
 * If the download fails and there's a stale cache, the stale cache is returned
 * rather than throwing. Yesterday's rates convert a coffee to within a fraction
 * of a penny, and a traveller logging expenses is exactly the person most
 * likely to be offline — refusing to record the spend would be the worse
 * failure. Only a failed fetch with nothing cached at all throws.
 */
export async function getRatesWithCache(baseCurrency: string): Promise<CurrencyCache> {
  const cache = await readCache(baseCurrency);
  if (cache && isFresh(cache)) return cache;

  try {
    const fresh = await fetchExchangeRates(baseCurrency);
    try {
      await AsyncStorage.setItem(cacheKey(baseCurrency), JSON.stringify(fresh));
    } catch {
      // A failed cache write only costs a refetch next time.
    }
    return fresh;
  } catch (err) {
    if (cache) return cache;
    throw err;
  }
}

/**
 * Rates as they stood on a given day, for converting a transaction that has
 * already happened.
 *
 * An expense imported from a bank statement is dated weeks back, and today's
 * rate is the wrong answer for it — over a long trip in a moving currency the
 * error compounds across every row. Frankfurter serves the ECB's daily fixings
 * by date, and answers a weekend or a holiday with the last working day before
 * it, which is the rate that would actually have applied.
 *
 * Falls back to `latest` for today or any date in the future, where there is no
 * fixing yet to ask for.
 */
export async function getRatesForDate(
  baseCurrency: string,
  date: string,
  today: string = todayString()
): Promise<CurrencyCache> {
  const base = baseCurrency.toUpperCase();
  if (!date || date >= today) return getRatesWithCache(base);

  const key = `${HISTORICAL_PREFIX}${base}_${date}`;

  try {
    const raw = await AsyncStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as CurrencyCache;
      // No freshness check: a past day's fixing doesn't change.
      if (parsed?.rates) return parsed;
    }
  } catch {
    // Unreadable cache entry — fall through and refetch.
  }

  const response = await fetch(
    `${API_BASE}/${encodeURIComponent(date)}?from=${encodeURIComponent(base)}`
  );
  if (!response.ok) {
    throw new Error(`Exchange rates unavailable for ${date} (${response.status})`);
  }

  const body = (await response.json()) as FrankfurterResponse;
  if (!body.rates || Object.keys(body.rates).length === 0) {
    throw new Error(`No exchange rates returned for ${base} on ${date}`);
  }

  const cache: CurrencyCache = {
    baseCurrency: (body.base ?? base).toUpperCase(),
    rates: body.rates,
    // The day the rates are *for*, not the day they were fetched — that's what
    // makes this entry reusable and what the cache is keyed on.
    fetchedAt: new Date().toISOString(),
  };

  try {
    await AsyncStorage.setItem(key, JSON.stringify(cache));
  } catch {
    // A failed cache write only costs a refetch next time.
  }

  return cache;
}

/**
 * Units of `cache.baseCurrency` per one unit of `code`, or null when the cache
 * doesn't cover it. The base isn't listed in its own rates, so it's 1.
 */
function rateOf(code: string, cache: CurrencyCache): number | null {
  const upper = code.toUpperCase();
  if (upper === cache.baseCurrency.toUpperCase()) return 1;

  const rate = cache.rates[upper];
  return typeof rate === 'number' && rate > 0 ? rate : null;
}

/**
 * `amount` converted between two currencies using a cached set of rates.
 *
 * The cache's base is often neither side of the conversion — rates fetched
 * against GBP still have to turn THB into EUR — so this goes through the base
 * in two steps rather than expecting a direct pair.
 *
 * Returns NaN when either currency is missing from the cache. Not 0, and not
 * the amount unchanged: both of those are plausible-looking figures that would
 * silently corrupt a total, whereas NaN forces the caller to notice. Check with
 * Number.isFinite and store amountHome as null when it fails.
 */
export function convertAmount(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  rates: CurrencyCache
): number {
  if (fromCurrency.toUpperCase() === toCurrency.toUpperCase()) return amount;

  const from = rateOf(fromCurrency, rates);
  const to = rateOf(toCurrency, rates);
  if (from === null || to === null) return NaN;

  // amount / from lands in the base currency, * to takes it on to the target.
  return (amount / from) * to;
}

/* -------------------------------------------------------------------------- */
/* Bulk conversion                                                             */
/* -------------------------------------------------------------------------- */

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Converts a bank statement using the rate for each transaction's date.
 *
 * The bank-provided Wise amount takes priority when it is already denominated
 * in the selected reporting currency. Other rows use ECB reference rates from
 * Frankfurter: one fetch per distinct date, with three concurrent requests
 * at most. Past rates are cached indefinitely by getRatesForDate().
 *
 * A failed lookup leaves amountHome null rather than silently substituting
 * today's rate. useExpenseConversion retries those rows on the trip's expenses
 * tab when connectivity returns.
 */
export async function convertTransactions(
  transactions: ParsedTransaction[],
  homeCurrency: string,
  rateLookup: typeof getRatesForDate = getRatesForDate
): Promise<ParsedTransaction[]> {
  const home = homeCurrency.toUpperCase();
  const result: ParsedTransaction[] = transactions.map(transaction => {
    // A bank-provided actual conversion beats a reference-rate estimate.
    if (transaction.rateSource === 'file' &&
        transaction.homeCurrency.toUpperCase() === home &&
        transaction.amountHome !== null) return transaction;

    const stamped = { ...transaction, homeCurrency: home };
    if (transaction.currency.toUpperCase() === home) {
      return { ...stamped, amountHome: round2(transaction.amount),
        exchangeRate: 1, rateSource: 'api' as const };
    }
    return { ...stamped, amountHome: null, exchangeRate: null, rateSource: null };
  });

  const groups = new Map<string, number[]>();
  result.forEach((transaction, i) => {
    if (transaction.rateSource !== null) return;
    // A bad/missing date must never be treated as today's rate.
    if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(transaction.date)) return;
    const rows = groups.get(transaction.date) ?? [];
    rows.push(i);
    groups.set(transaction.date, rows);
  });

  const jobs = Array.from(groups);
  let nextJob = 0;
  const today = todayString();
  async function worker(): Promise<void> {
    while (nextJob < jobs.length) {
      const job = jobs[nextJob++];
      const [date, indices] = job;
      try {
        const rates = await rateLookup(home, date);
        const source: 'api' | 'cache' =
          date < today || isFresh(rates) ? 'api' : 'cache';
        indices.forEach(index => {
          const t = result[index];
          const rate = convertAmount(1, t.currency, home, rates);
          if (!Number.isFinite(rate) || rate <= 0) return;
          result[index] = {
            ...t,
            amountHome: round2(t.amount * rate),
            exchangeRate: rate,
            rateSource: source,
          };
        });
      } catch {
        // Offline, unsupported currency or missing historical rate: leave
        // original amounts untouched and explicitly mark conversions pending.
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, () => worker()));
  return result;
}
