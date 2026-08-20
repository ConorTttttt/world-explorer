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
 * Revolut exports carry no category, so the merchant name is all there is to go
 * on. Order matters: the first rule whose keyword appears wins, so the more
 * specific lists sit above the vaguer ones ('market' would otherwise swallow
 * 'supermarket'-ish food merchants).
 */
export const REVOLUT_MERCHANT_CATEGORY_HINTS: {
  keywords: string[];
  category: ExpenseCategory;
}[] = [
  {
    keywords: ['hotel', 'hostel', 'airbnb', 'booking', 'inn', 'lodge'],
    category: 'accommodation',
  },
  {
    keywords: [
      'restaurant', 'cafe', 'coffee', 'bar', 'pizza', 'burger', 'sushi', 'food',
      'eat', 'mcdonald', 'starbucks', 'subway',
    ],
    category: 'food',
  },
  {
    keywords: [
      'uber', 'bolt', 'taxi', 'train', 'bus', 'metro', 'tram', 'flight',
      'ryanair', 'easyjet', 'wizz',
    ],
    category: 'transport',
  },
  {
    keywords: ['museum', 'gallery', 'theatre', 'cinema', 'tour', 'ticket', 'attraction'],
    category: 'activities',
  },
  { keywords: ['zara', 'h&m', 'primark', 'amazon', 'shop', 'store', 'market'], category: 'shopping' },
  { keywords: ['pharmacy', 'doctor', 'hospital', 'clinic', 'medical'], category: 'health' },
  { keywords: ['vodafone', 'sim', 'wifi', 'internet', 'data'], category: 'communication' },
];

/** Money moving between the user's own accounts, not spend. */
export const MONZO_EXCLUDED_TYPES = ['pot_transfer', 'faster_payment', 'bacs_payment'];
export const REVOLUT_EXCLUDED_TYPES = ['TOPUP', 'TRANSFER', 'EXCHANGE'];
/** Transactions that never actually took the money. */
export const REVOLUT_EXCLUDED_STATES = ['DECLINED', 'FAILED', 'REVERTED'];

export function categoriseMonzo(rawCategory: string): ExpenseCategory {
  return MONZO_CATEGORY_MAP[rawCategory.trim().toLowerCase()] ?? 'other';
}

/** First keyword hit in the merchant name, or 'other' when nothing matches. */
export function categoriseDescription(description: string): ExpenseCategory {
  const text = description.toLowerCase();
  for (const hint of REVOLUT_MERCHANT_CATEGORY_HINTS) {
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

  const slashed = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(text);
  if (slashed) return `${slashed[3]}-${pad(Number(slashed[2]))}-${pad(Number(slashed[1]))}`;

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

/** Shared tail end of every parser: duplicate check, id, and the import default. */
function buildTransaction(
  fields: Omit<
    ParsedTransaction,
    'id' | 'shouldImport' | 'isDuplicate' | 'duplicateExpenseId'
  >,
  existing: TripExpense[]
): ParsedTransaction {
  const duplicate = findDuplicate(fields, existing);

  return {
    ...fields,
    id: randomUUID(),
    // Excluded rows are off by default but still listed — the user may well
    // want the cash withdrawal that paid for a week of street food.
    shouldImport: !fields.isExcludedType,
    isDuplicate: !!duplicate,
    duplicateExpenseId: duplicate?.id ?? null,
  };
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
/* Detection                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Which bank a file came from, by filename first and header row second. The
 * filename is the stronger signal — both banks name their exports — and the
 * header is the fallback for a file that's been renamed.
 */
export function detectFileSource(
  filename: string,
  firstLine: string
): 'monzo' | 'revolut' | 'unknown' {
  const name = filename.toLowerCase();
  if (name.includes('monzo')) return 'monzo';
  if (name.includes('revolut')) return 'revolut';

  if (firstLine.includes('Transaction ID')) return 'monzo';
  if (firstLine.includes('Started Date')) return 'revolut';

  return 'unknown';
}
