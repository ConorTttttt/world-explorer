import { randomUUID } from 'expo-crypto';
import * as XLSX from 'xlsx';
import { ExpenseCategory, ParsedTransaction, TripExpense } from '../types';

/**
 * Reading a bank export into trip expenses.
 *
 * Everything here is pure parsing over text the user picked themselves — no
 * network, no upload. The files hold a complete record of someone's spending,
 * so the only copy that ever exists is the one in memory while the review
 * screen is open.
 */

/* -------------------------------------------------------------------------- */
/* Category mapping                                                            */
/* -------------------------------------------------------------------------- */

/** Monzo tags its own transactions, so its categories map straight across. */
export const MONZO_CATEGORY_MAP: Record<string, ExpenseCategory> = {
  eating_out: 'food',
  transport: 'transport',
  accommodation: 'accommodation',
  entertainment: 'activities',
  shopping: 'shopping',
  personal_care: 'other',
  holidays: 'activities',
  bills: 'other',
  general: 'other',
  groceries: 'food',
  health: 'health',
  education: 'other',
  cash: 'other',
  savings: 'other',
  finances: 'other',
};

/**
 * Revolut and Wise exports carry no category, so the merchant name is all there
 * is to go on. Order matters: the first rule whose keyword appears wins, so the
 * more specific lists sit above the vaguer ones ('market' would otherwise
 * swallow 'supermarket'-ish food merchants, and 'pharmacy' is listed under both
 * shopping and health — health is the one further down, so shopping wins, which
 * is right for a Boots run and wrong rarely enough to be worth the simplicity).
 */
export const MERCHANT_CATEGORY_HINTS: {
  keywords: string[];
  category: ExpenseCategory;
}[] = [
  {
    keywords: ['hotel', 'hostel', 'airbnb', 'booking', 'inn', 'lodge', 'resort', 'motel'],
    category: 'accommodation',
  },
  {
    keywords: [
      'restaurant', 'cafe', 'coffee', 'bar', 'pub', 'pizza', 'burger', 'sushi',
      'mcdonald', 'starbucks', 'subway', 'kfc', 'food', 'bistro', 'brasserie',
      'tavern', 'trattoria', 'ristorante',
    ],
    category: 'food',
  },
  {
    keywords: [
      'uber', 'bolt', 'taxi', 'train', 'bus', 'metro', 'tram', 'tube', 'flight',
      'ryanair', 'easyjet', 'wizz', 'ba.com', 'british airways', 'national rail',
      'eurostar', 'ferry', 'parking', 'fuel', 'petrol',
    ],
    category: 'transport',
  },
  {
    keywords: [
      'museum', 'gallery', 'theatre', 'cinema', 'tour', 'ticket', 'attraction',
      'zoo', 'aquarium', 'theme park', 'festival', 'concert', 'sport',
    ],
    category: 'activities',
  },
  {
    keywords: [
      'zara', 'h&m', 'primark', 'amazon', 'shop', 'store', 'market', 'mall',
      'ikea', 'boots', 'superdrug', 'pharmacy',
    ],
    category: 'shopping',
  },
  {
    keywords: ['pharmacy', 'doctor', 'hospital', 'clinic', 'medical', 'dentist', 'optician'],
    category: 'health',
  },
  {
    keywords: ['vodafone', 'sim', 'wifi', 'internet', 'data', 'three', 'o2', 'ee', 'giffgaff'],
    category: 'communication',
  },
];

/** Money moving between the user's own accounts, not spend. */
export const MONZO_EXCLUDED_TYPES = ['pot_transfer', 'faster_payment', 'bacs_payment'];
export const REVOLUT_EXCLUDED_TYPES = ['TOPUP', 'TRANSFER', 'EXCHANGE'];
/** Transactions that never actually took the money. */
export const REVOLUT_EXCLUDED_STATES = ['DECLINED', 'FAILED', 'REVERTED'];
/**
 * Wise has no type column worth filtering on, so the exclusions are read off the
 * description instead — moving money into the account or between its own
 * currency balances is not trip spend.
 */
export const WISE_EXCLUDED_DESCRIPTIONS = [
  'conversion',
  'balance conversion',
  'added money',
  'received money',
];

export function categoriseMonzo(rawCategory: string): ExpenseCategory {
  return MONZO_CATEGORY_MAP[rawCategory.trim().toLowerCase()] ?? 'other';
}

/** First keyword hit in the merchant name, or 'other' when nothing matches. */
export function categoriseDescription(description: string): ExpenseCategory {
  const text = description.toLowerCase();
  for (const hint of MERCHANT_CATEGORY_HINTS) {
    if (hint.keywords.some(keyword => text.includes(keyword))) return hint.category;
  }
  return 'other';
}

/* -------------------------------------------------------------------------- */
/* CSV                                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Splits a CSV into rows and fields in one pass, honouring double-quote
 * wrapping — including the doubled `""` escape and, unlike a plain split on
 * newlines, a quoted field that contains one. Merchant names come through as
 * free text, so a line break inside one would otherwise shear every following
 * row by a column.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (quoted) {
      if (char === '"') {
        // A doubled quote inside a quoted field is one literal quote.
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }

  // Whatever is left when the text ends without a trailing newline.
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Exports often end with a blank line; a row of one empty field isn't data.
  return rows.filter(r => r.some(cell => cell.trim() !== ''));
}

/**
 * Index of the first header matching any of `names`, or -1. Looked up by name
 * rather than position so a column being added, moved or renamed in a later
 * export format doesn't silently shift every value one to the left.
 */
function columnIndex(headers: string[], ...names: string[]): number {
  const wanted = names.map(n => n.trim().toLowerCase());
  return headers.findIndex(header => wanted.includes(String(header).trim().toLowerCase()));
}

function cell(row: unknown[], index: number): string {
  if (index < 0 || index >= row.length) return '';
  const value = row[index];
  return value === null || value === undefined ? '' : String(value).trim();
}

/* -------------------------------------------------------------------------- */
/* Dates and amounts                                                           */
/* -------------------------------------------------------------------------- */

const MS_PER_DAY = 86_400_000;
/** Excel counts days from this epoch, including its phantom 1900 leap day. */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * A bank's date as yyyy-mm-dd, or '' when it isn't one.
 *
 * Covers what the three sources actually emit: Revolut's
 * "2024-06-03 14:32:10", Monzo's "03/06/2024", and the serial numbers an
 * .xlsx sheet stores dates as. Day-first for the slashed form — both of these
 * are UK banks, and reading 03/06 as March would silently move a transaction
 * three months and drop it out of the trip's date range.
 */
export function toIsoDate(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(EXCEL_EPOCH_MS + value * MS_PER_DAY);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  }

  const text = String(value ?? '').trim();
  if (!text) return '';

  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  // Day-first with any of the three separators. Hyphens are Wise's form
  // ("03-06-2024"); the four-digit year at the end is what keeps this from
  // colliding with the ISO branch above.
  const dayFirst = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(text);
  if (dayFirst) return `${dayFirst[3]}-${pad(Number(dayFirst[2]))}-${pad(Number(dayFirst[1]))}`;

  return '';
}

/**
 * Whether a date falls in the trip. An empty bound doesn't filter: a trip with
 * no dates set would otherwise match nothing at all and import zero rows, which
 * reads as a broken importer rather than an unbounded trip.
 */
function inRange(date: string, start: string, end: string): boolean {
  if (!date) return false;
  if (start && date < start) return false;
  if (end && date > end) return false;
  return true;
}

/** A bank's amount as a number, tolerating currency symbols and thousands commas. */
function toAmount(raw: string): number {
  const cleaned = raw.replace(/[^0-9.,\-+]/g, '').replace(/,/g, '');
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : NaN;
}

/* -------------------------------------------------------------------------- */
/* Duplicate detection                                                         */
/* -------------------------------------------------------------------------- */

/** Amounts this close are the same transaction, allowing for float noise. */
const AMOUNT_EPSILON = 0.01;

/**
 * An already-logged expense for the same amount, currency and day, or null.
 *
 * Deliberately doesn't compare descriptions: the whole point is to catch a
 * lunch someone typed in by hand as "Lunch" that the bank calls
 * "SumUp *Trattoria Da Enzo".
 */
function findDuplicate(
  transaction: { amount: number; currency: string; date: string },
  existing: TripExpense[]
): TripExpense | null {
  return (
    existing.find(
      expense =>
        Math.abs(expense.amount - transaction.amount) < AMOUNT_EPSILON &&
        expense.currency === transaction.currency &&
        expense.date === transaction.date
    ) ?? null
  );
}

/**
 * Shared tail end of every parser: duplicate check, id, and the import default.
 *
 * The rate fields default to unconverted, because for two of the three banks
 * they always are — only Wise states the rate it charged, and it passes its own
 * figures in. Everything else is filled in by convertTransactions() before the
 * review screen renders.
 */
function buildTransaction(
  fields: Omit<
    ParsedTransaction,
    | 'id' | 'shouldImport' | 'isDuplicate' | 'duplicateExpenseId'
    | 'amountHome' | 'exchangeRate' | 'rateSource' | 'homeCurrency'
  > &
    Partial<
      Pick<ParsedTransaction, 'amountHome' | 'exchangeRate' | 'rateSource' | 'homeCurrency'>
    >,
  existing: TripExpense[]
): ParsedTransaction {
  const duplicate = findDuplicate(fields, existing);

  return {
    amountHome: null,
    exchangeRate: null,
    rateSource: null,
    // Stamped by convertTransactions(), which is the step that knows which
    // currency the conversion is actually being done into.
    homeCurrency: '',
    ...fields,
    id: randomUUID(),
    // Excluded rows are off by default but still listed — the user may well
    // want the cash withdrawal that paid for a week of street food.
    shouldImport: !fields.isExcludedType && !duplicate,
    isDuplicate: !!duplicate,
    duplicateExpenseId: duplicate?.id ?? null,
  };
}

/**
 * Also catch repeated rows inside the selected file. Repeated imports are
 * checked against saved expenses by buildTransaction; this second pass catches
 * rows duplicated inside an export before any of them have been saved.
 *
 * The merchant description is included here to avoid treating two unrelated
 * same-priced purchases on the same day as an in-file duplicate. A flagged row
 * is deselected by default but can be explicitly imported in the review UI.
 */
export function flagRepeatedStatementRows(rows: ParsedTransaction[]): ParsedTransaction[] {
  const seen = new Set<string>();
  return rows.map(row => {
    const signature = [
      row.date,
      row.currency.toUpperCase(),
      row.amount.toFixed(2),
      row.description.trim().replace(/\\s+/g, ' ').toLowerCase(),
    ].join('|');
    if (seen.has(signature)) {
      return { ...row, isDuplicate: true, shouldImport: false };
    }
    seen.add(signature);
    return row;
  });
}

/* -------------------------------------------------------------------------- */
/* Monzo                                                                       */
/* -------------------------------------------------------------------------- */

export function parseMonzoCSV(
  csvString: string,
  tripStartDate: string,
  tripEndDate: string,
  existingExpenses: TripExpense[]
): ParsedTransaction[] {
  const rows = parseCsv(csvString);
  if (rows.length < 2) return [];

  const headers = rows[0];
  const col = {
    date: columnIndex(headers, 'Date'),
    type: columnIndex(headers, 'Type'),
    name: columnIndex(headers, 'Name'),
    description: columnIndex(headers, 'Description'),
    amount: columnIndex(headers, 'Amount'),
    currency: columnIndex(headers, 'Currency'),
    localAmount: columnIndex(headers, 'Local amount'),
    localCurrency: columnIndex(headers, 'Local currency'),
    category: columnIndex(headers, 'Category'),
  };

  const out: ParsedTransaction[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const date = toIsoDate(cell(row, col.date));
    if (!inRange(date, tripStartDate, tripEndDate)) continue;

    const amount = toAmount(cell(row, col.amount));
    if (!Number.isFinite(amount) || amount === 0) continue;

    const type = cell(row, col.type);
    const category = cell(row, col.category);

    // Money in is a refund or income, not trip spend; the transfer types are
    // the user shuffling their own money about.
    const isExcludedType =
      amount > 0 || MONZO_EXCLUDED_TYPES.includes(type.trim().toLowerCase());

    // The local columns hold what was actually spent abroad; Amount is that
    // converted to the account's own currency. The foreign figure is the one
    // worth keeping — the app does its own conversion from it.
    const currency = cell(row, col.currency);
    const localCurrency = cell(row, col.localCurrency);
    const localAmount = toAmount(cell(row, col.localAmount));
    const useLocal =
      !!localCurrency && localCurrency !== currency && Number.isFinite(localAmount) && localAmount !== 0;

    out.push(
      buildTransaction(
        {
          date,
          description: cell(row, col.name) || cell(row, col.description) || 'Unnamed transaction',
          amount: Math.abs(useLocal ? localAmount : amount),
          currency: (useLocal ? localCurrency : currency) || 'GBP',
          suggestedCategory: categoriseMonzo(category),
          originalCategory: category || type,
          isExcludedType,
          source: 'monzo',
        },
        existingExpenses
      )
    );
  }

  return out;
}

/* -------------------------------------------------------------------------- */
/* Revolut                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Both Revolut readers land here: the CSV and the .xlsx hold the same columns,
 * so only getting to the rows differs. `rows[0]` is the header.
 */
function parseRevolutRows(
  rows: unknown[][],
  tripStartDate: string,
  tripEndDate: string,
  existingExpenses: TripExpense[]
): ParsedTransaction[] {
  if (rows.length < 2) return [];

  const headers = rows[0].map(h => String(h ?? ''));
  const col = {
    type: columnIndex(headers, 'Type'),
    completed: columnIndex(headers, 'Completed Date'),
    started: columnIndex(headers, 'Started Date'),
    description: columnIndex(headers, 'Description'),
    amount: columnIndex(headers, 'Amount'),
    currency: columnIndex(headers, 'Currency'),
    state: columnIndex(headers, 'State'),
  };

  const out: ParsedTransaction[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;

    // Completed Date is when the money actually moved. It's blank on a
    // transaction that never completed, so fall back to Started Date rather
    // than dropping a row the exclusion rules should be the ones to judge.
    const rawDate =
      col.completed >= 0 && row[col.completed] !== undefined && row[col.completed] !== ''
        ? row[col.completed]
        : row[col.started];
    const date = toIsoDate(rawDate);
    if (!inRange(date, tripStartDate, tripEndDate)) continue;

    const amount = toAmount(cell(row, col.amount));
    if (!Number.isFinite(amount) || amount === 0) continue;

    const type = cell(row, col.type);
    const state = cell(row, col.state);

    const isExcludedType =
      amount > 0 ||
      REVOLUT_EXCLUDED_TYPES.includes(type.toUpperCase()) ||
      REVOLUT_EXCLUDED_STATES.includes(state.toUpperCase());

    const description = cell(row, col.description) || 'Unnamed transaction';

    out.push(
      buildTransaction(
        {
          date,
          description,
          amount: Math.abs(amount),
          currency: cell(row, col.currency) || 'GBP',
          // Revolut exports carry no category of their own, so this is a guess
          // from the merchant name — which is exactly why the review screen
          // lets every row's category be changed.
          suggestedCategory: categoriseDescription(description),
          originalCategory: type,
          isExcludedType,
          source: 'revolut',
        },
        existingExpenses
      )
    );
  }

  return out;
}

export function parseRevolutCSV(
  csvString: string,
  tripStartDate: string,
  tripEndDate: string,
  existingExpenses: TripExpense[]
): ParsedTransaction[] {
  return parseRevolutRows(parseCsv(csvString), tripStartDate, tripEndDate, existingExpenses);
}

/**
 * The .xlsx form of the same statement.
 *
 * Takes a Uint8Array as well as an ArrayBuffer because that's what
 * expo-file-system's `File.bytes()` hands back, and SheetJS reads either under
 * `type: 'array'` — converting between them first would only copy the file a
 * second time.
 */
export function parseRevolutExcel(
  data: ArrayBuffer | Uint8Array,
  tripStartDate: string,
  tripEndDate: string,
  existingExpenses: TripExpense[]
): ParsedTransaction[] {
  const workbook = XLSX.read(data, { type: 'array' });

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return [];

  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return [];

  // header: 1 gives raw rows rather than objects keyed by header, which keeps
  // this on the same column-index path as the CSV reader.
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false });

  return parseRevolutRows(rows, tripStartDate, tripEndDate, existingExpenses);
}

/* -------------------------------------------------------------------------- */
/* Wise                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * A Wise statement.
 *
 * The one export of the three that states its own exchange rate, and the reason
 * `rateSource` exists at all: when Wise converted straight into the home
 * currency, the figure in the file is what was *actually* paid, fees and all.
 * No daily fixing we could look up would be more accurate than that, so those
 * rows are marked 'file' and convertTransactions() leaves them alone.
 *
 * Wise exports one currency balance at a time, so a trip spanning two balances
 * means two imports — the duplicate check is what keeps that safe.
 */
export function parseWiseCSV(
  csvString: string,
  tripStartDate: string,
  tripEndDate: string,
  existingExpenses: TripExpense[],
  homeCurrency: string
): ParsedTransaction[] {
  const rows = parseCsv(csvString);
  if (rows.length < 2) return [];

  const headers = rows[0];
  const col = {
    date: columnIndex(headers, 'Date'),
    amount: columnIndex(headers, 'Amount'),
    currency: columnIndex(headers, 'Currency'),
    description: columnIndex(headers, 'Description'),
    exchangeTo: columnIndex(headers, 'Exchange To'),
    exchangeRate: columnIndex(headers, 'Exchange Rate'),
    exchangeToAmount: columnIndex(headers, 'Exchange To Amount'),
    merchant: columnIndex(headers, 'Merchant'),
    note: columnIndex(headers, 'Note'),
  };

  const home = homeCurrency.toUpperCase();
  const out: ParsedTransaction[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const date = toIsoDate(cell(row, col.date));
    if (!inRange(date, tripStartDate, tripEndDate)) continue;

    const amount = toAmount(cell(row, col.amount));
    if (!Number.isFinite(amount) || amount === 0) continue;

    const merchant = cell(row, col.merchant);
    const rawDescription = cell(row, col.description);

    // Merchant first: on a card payment Wise puts the readable name there and
    // leaves Description as the raw processor string.
    const description = merchant || rawDescription || cell(row, col.note) || 'Unnamed transaction';

    const haystack = `${rawDescription} ${merchant}`.toLowerCase();
    const isExcludedType =
      amount > 0 || WISE_EXCLUDED_DESCRIPTIONS.some(term => haystack.includes(term));

    // Only trust the file's rate when it converted into the currency we're
    // reporting in. A EUR→USD leg on a GBP account says nothing about what the
    // spend cost in pounds.
    const exchangeTo = cell(row, col.exchangeTo).toUpperCase();
    const rate = toAmount(cell(row, col.exchangeRate));
    const toAmountValue = toAmount(cell(row, col.exchangeToAmount));
    const hasFileRate =
      exchangeTo === home && Number.isFinite(rate) && rate > 0 && Number.isFinite(toAmountValue);

    out.push(
      buildTransaction(
        {
          date,
          description,
          amount: Math.abs(amount),
          currency: cell(row, col.currency) || home,
          // The amount Wise actually took in the home currency, not amount ×
          // rate — the two differ by the fee, and the former is what left the
          // account.
          amountHome: hasFileRate ? Math.abs(toAmountValue) : null,
          homeCurrency: home,
          exchangeRate: hasFileRate ? rate : null,
          rateSource: hasFileRate ? 'file' : null,
          suggestedCategory: categoriseDescription(description),
          originalCategory: rawDescription,
          isExcludedType,
          source: 'wise',
        },
        existingExpenses
      )
    );
  }

  return out;
}

/* -------------------------------------------------------------------------- */
/* Detection                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Which bank a file came from, by filename first and header row second. The
 * filename is the stronger signal — all three banks name their exports — and
 * the header is the fallback for a file that's been renamed.
 */
export function detectFileSource(
  filename: string,
  firstLine: string
): 'monzo' | 'revolut' | 'wise' | 'unknown' {
  const name = filename.toLowerCase();
  if (name.includes('monzo')) return 'monzo';
  if (name.includes('revolut')) return 'revolut';
  if (name.includes('wise') || name.includes('transferwise')) return 'wise';

  if (firstLine.includes('Transaction ID')) return 'monzo';
  if (firstLine.includes('Started Date')) return 'revolut';
  if (firstLine.includes('TransferWise ID') || firstLine.includes('Exchange From')) return 'wise';

  return 'unknown';
}
