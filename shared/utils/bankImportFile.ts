import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { ParsedTransaction, TripExpense } from '../types';
import {
  detectFileSource, flagRepeatedStatementRows, parseMonzoCSV, parseRevolutCSV, parseRevolutExcel, parseWiseCSV,
} from './bankImport';
import { convertTransactions } from './currency';

/** Which of the four offered exports the user is bringing in. */
export type ImportSource = 'monzo-csv' | 'revolut-csv' | 'revolut-xlsx' | 'wise-csv';

/**
 * Where parsed rows wait between the tab and the review screen. Navigation
 * params go through the URL, which a few hundred transactions would blow well
 * past — so the list is handed over in storage and cleared on arrival.
 */
export const IMPORT_TEMP_KEY = 'we_import_temp';

export type ImportFileResult =
  | { status: 'cancelled' }
  /** A CSV that looks like neither bank's export. */
  | { status: 'unknown-format' }
  /** Unreadable file, or the parser threw. */
  | { status: 'error' }
  | {
      status: 'parsed';
      transactions: ParsedTransaction[];
      source: 'monzo' | 'revolut' | 'wise';
    };

/**
 * MIME types to offer in the picker.
 *
 * Deliberately more than one per format: Android's file picker greys out
 * anything not matching, and a .csv saved from a banking app arrives labelled
 * as text/csv, text/plain or an Excel type depending on which app wrote it.
 * Listing only the canonical type makes the file the user is looking straight
 * at unselectable.
 */
const CSV_TYPES = [
  'text/csv',
  'text/comma-separated-values',
  'text/plain',
  'application/vnd.ms-excel',
];

const XLSX_TYPES = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
];

/**
 * Picks a bank export and reads it into transactions, entirely on device.
 *
 * Returns a result rather than raising alerts or navigating, so the caller owns
 * what the user is told. Nothing is written to storage here either — the whole
 * point of the review screen is that the user sees the rows before any of them
 * become expenses.
 *
 * The one thing that does leave the device is a request for the day's exchange
 * rates, which carries no transaction data — just the home currency code.
 */
export async function pickAndParseStatement(
  source: ImportSource,
  tripStartDate: string,
  tripEndDate: string,
  existingExpenses: TripExpense[],
  homeCurrency: string
): Promise<ImportFileResult> {
  try {
    const picked = await DocumentPicker.getDocumentAsync({
      type: source === 'revolut-xlsx' ? XLSX_TYPES : CSV_TYPES,
      // The picker hands back a content:// URI the app can't necessarily read
      // twice; the cache copy is stable for as long as it takes to parse.
      copyToCacheDirectory: true,
      multiple: false,
    });

    if (picked.canceled) return { status: 'cancelled' };

    const asset = picked.assets?.[0];
    if (!asset) return { status: 'error' };

    const file = new File(asset.uri);

    if (source === 'revolut-xlsx') {
      // bytes() rather than a base64 round trip: SheetJS reads the array
      // directly, and decoding base64 by hand would copy the file twice for
      // nothing.
      const bytes = await file.bytes();
      return {
        status: 'parsed',
        source: 'revolut',
        transactions: await convertTransactions(
          flagRepeatedStatementRows(parseRevolutExcel(bytes, tripStartDate, tripEndDate, existingExpenses)),
          homeCurrency
        ),
      };
    }

    const text = await file.text();
    const firstLine = text.slice(0, text.indexOf('\n') === -1 ? undefined : text.indexOf('\n'));

    // What the file actually is beats which button was tapped — someone who
    // picks Monzo and hands over a Revolut export should still get their
    // transactions, not a wall of empty rows.
    const detected = detectFileSource(asset.name ?? '', firstLine);
    // Falling back to whichever button was tapped: a file with no telltale name
    // or header is most likely the format the user just asked for.
    const fallback: 'monzo' | 'revolut' | 'wise' =
      source === 'monzo-csv' ? 'monzo' : source === 'wise-csv' ? 'wise' : 'revolut';
    const bank = detected === 'unknown' ? fallback : detected;

    // Only refuse when neither the name nor the header says anything *and* the
    // file doesn't parse — an unrecognised header with no usable rows is the
    // wrong file, not a stricter format.
    const parsed =
      bank === 'monzo'
        ? parseMonzoCSV(text, tripStartDate, tripEndDate, existingExpenses)
        : bank === 'wise'
          ? parseWiseCSV(text, tripStartDate, tripEndDate, existingExpenses, homeCurrency)
          : parseRevolutCSV(text, tripStartDate, tripEndDate, existingExpenses);

    if (detected === 'unknown' && parsed.length === 0) {
      return { status: 'unknown-format' };
    }

    return {
      status: 'parsed',
      source: bank,
      transactions: await convertTransactions(flagRepeatedStatementRows(parsed), homeCurrency),
    };
  } catch {
    // Unreadable file, a picker that returned something unusable, or a
    // malformed spreadsheet. The caller says so in one message either way.
    return { status: 'error' };
  }
}
