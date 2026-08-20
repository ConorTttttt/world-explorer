import { PackingPreset, PackingSubList, TripPackingList } from '../shared/types';
import { useStorage } from './useStorage';

/**
 * Storage keys for the packing feature. Exported so the backup/export code and
 * any future migration can refer to them by name rather than repeating the
 * strings.
 */
export const PACKING_SUBLISTS_KEY = 'we_packing_sublists';
export const PACKING_PRESETS_KEY = 'we_packing_presets';
export const PACKING_LISTS_KEY = 'we_packing_lists';

/**
 * Thin typed wrappers over useStorage. They exist so a screen can't accidentally
 * pair a key with the wrong type, and so the key strings live in one place.
 * Each returns the same `[value, setValue, isLoaded]` tuple useStorage does, and
 * inherits its cross-screen syncing — editing a sub-list on one screen updates
 * every other screen showing it.
 */
export function usePackingSubLists() {
  return useStorage<PackingSubList[]>(PACKING_SUBLISTS_KEY, []);
}

export function usePackingPresets() {
  return useStorage<PackingPreset[]>(PACKING_PRESETS_KEY, []);
}

/** Every trip's packing list; find the one you want by tripId. */
export function useTripPackingLists() {
  return useStorage<TripPackingList[]>(PACKING_LISTS_KEY, []);
}
