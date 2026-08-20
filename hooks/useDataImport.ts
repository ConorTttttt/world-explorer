import AsyncStorage from '@react-native-async-storage/async-storage';
import { refreshStorage } from './useStorage';

/** Keys that make up a backup. Caches (weather, climate) are left out — they
 *  rebuild themselves and would only bloat the file. */
const DATA_KEYS = [
  'we_countries',
  'we_people',
  'we_trips',
  'we_cities',
  'we_packing_sublists',
  'we_packing_presets',
  'we_packing_lists',
] as const;

export interface ExportedData {
  we_countries?: Record<string, string>;
  we_people?: any[];
  we_trips?: any[];
  we_cities?: any[];
  we_packing_sublists?: any[];
  we_packing_presets?: any[];
  we_packing_lists?: any[];
  exportedAt?: string;
  /** Bumped only if the shape ever changes in a way an old import can't read. */
  version?: number;
  app?: string;
}

export const EXPORT_VERSION = 1;

export interface DataCounts {
  countries: number;
  people: number;
  trips: number;
  cities: number;
  packingSubLists: number;
  packingPresets: number;
  packingLists: number;
}

/** How much of each thing a payload holds — used to preview an import and to
 *  summarise an export. */
export function countData(data: ExportedData): DataCounts {
  return {
    countries: data.we_countries ? Object.keys(data.we_countries).length : 0,
    people: data.we_people?.length ?? 0,
    trips: data.we_trips?.length ?? 0,
    cities: data.we_cities?.length ?? 0,
    packingSubLists: data.we_packing_sublists?.length ?? 0,
    packingPresets: data.we_packing_presets?.length ?? 0,
    packingLists: data.we_packing_lists?.length ?? 0,
  };
}

export function describeCounts(counts: DataCounts): string {
  const parts = [
    counts.countries ? `${counts.countries} countries` : null,
    counts.trips ? `${counts.trips} trips` : null,
    counts.people ? `${counts.people} contacts` : null,
    counts.cities ? `${counts.cities} cities` : null,
    counts.packingSubLists
      ? `${counts.packingSubLists} packing list${counts.packingSubLists === 1 ? '' : 's'}`
      : null,
    counts.packingPresets
      ? `${counts.packingPresets} packing preset${counts.packingPresets === 1 ? '' : 's'}`
      : null,
    counts.packingLists
      ? `${counts.packingLists} packed trip${counts.packingLists === 1 ? '' : 's'}`
      : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'nothing';
}

/**
 * Checks a parsed file really is one of our backups before anything is written.
 * Import replaces whole keys, so a malformed file must be rejected outright
 * rather than half-applied.
 */
export function parseExportedData(raw: unknown): ExportedData | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as ExportedData;

  const shapeOk =
    (data.we_countries === undefined ||
      (typeof data.we_countries === 'object' && data.we_countries !== null &&
        !Array.isArray(data.we_countries))) &&
    (data.we_people === undefined || Array.isArray(data.we_people)) &&
    (data.we_trips === undefined || Array.isArray(data.we_trips)) &&
    (data.we_cities === undefined || Array.isArray(data.we_cities)) &&
    (data.we_packing_sublists === undefined || Array.isArray(data.we_packing_sublists)) &&
    (data.we_packing_presets === undefined || Array.isArray(data.we_packing_presets)) &&
    (data.we_packing_lists === undefined || Array.isArray(data.we_packing_lists));

  if (!shapeOk) return null;

  // A file with none of the four keys isn't a backup, whatever else is in it.
  const hasSomething = DATA_KEYS.some(key => data[key] !== undefined);
  return hasSomething ? data : null;
}

/**
 * Writes an exported payload into storage, replacing whatever is there for the
 * keys the file carries. Keys the file omits are left untouched.
 */
export async function importWebAppData(data: ExportedData): Promise<{
  success: boolean;
  message: string;
}> {
  try {
    const keys: [string, string][] = [];

    if (data.we_countries) keys.push(['we_countries', JSON.stringify(data.we_countries)]);
    if (data.we_people) keys.push(['we_people', JSON.stringify(data.we_people)]);
    if (data.we_trips) keys.push(['we_trips', JSON.stringify(data.we_trips)]);
    if (data.we_cities) keys.push(['we_cities', JSON.stringify(data.we_cities)]);
    if (data.we_packing_sublists) {
      keys.push(['we_packing_sublists', JSON.stringify(data.we_packing_sublists)]);
    }
    if (data.we_packing_presets) {
      keys.push(['we_packing_presets', JSON.stringify(data.we_packing_presets)]);
    }
    if (data.we_packing_lists) {
      keys.push(['we_packing_lists', JSON.stringify(data.we_packing_lists)]);
    }

    if (keys.length === 0) {
      return { success: false, message: 'No valid data found in file' };
    }

    await AsyncStorage.multiSet(keys);

    // Push the imported values into the shared cache so screens that are
    // already mounted re-render with them instead of the pre-import data.
    await refreshStorage(keys.map(([key]) => key));

    return { success: true, message: `Imported ${describeCounts(countData(data))}` };
  } catch (err) {
    return {
      success: false,
      message: `Import failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
    };
  }
}

/**
 * Exports all app data to a JSON object ready for sharing/saving.
 */
export async function exportAppData(): Promise<ExportedData> {
  const pairs = await AsyncStorage.multiGet([...DATA_KEYS]);

  const result: ExportedData = {
    app: 'world-explorer',
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
  };

  pairs.forEach(([key, value]) => {
    if (!value) return;
    try {
      (result as any)[key] = JSON.parse(value);
    } catch {
      // A corrupt key is skipped rather than failing the whole export.
    }
  });

  return result;
}

/** Filename for a backup, e.g. world-explorer-2026-08-07.json */
export function exportFilename(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `world-explorer-${year}-${month}-${day}.json`;
}
