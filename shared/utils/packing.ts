import {
  PackingHeading, PackingPreset, PackingSubList, PackingSubListItem, TripPackingItem,
  TripPackingList,
} from '../types';

/**
 * Pure helpers behind a trip's packing list. Nothing here reads storage or
 * generates ids — callers pass an id factory in — so the rules stay testable
 * and this folder keeps its no-app-imports property.
 */

export interface PackingProgress {
  total: number;
  packed: number;
  remaining: number;
  /** 0–1, and 0 rather than NaN for an empty list. */
  ratio: number;
}

export function getPackingProgress(items: TripPackingItem[]): PackingProgress {
  const total = items.length;
  const packed = items.filter(i => i.isChecked).length;
  return {
    total,
    packed,
    remaining: total - packed,
    ratio: total === 0 ? 0 : packed / total,
  };
}

/** The trip's list, or null before anything has been added to it. */
export function findTripPackingList(
  lists: TripPackingList[],
  tripId: string
): TripPackingList | null {
  return lists.find(l => l.tripId === tripId) ?? null;
}

/**
 * Applies `update` to one trip's items, creating the list on first write so no
 * caller has to special-case "this trip has never been packed".
 */
export function withTripPackingItems(
  lists: TripPackingList[],
  tripId: string,
  update: (items: TripPackingItem[]) => TripPackingItem[],
  now: string
): TripPackingList[] {
  const existing = lists.find(l => l.tripId === tripId);
  if (existing) {
    return lists.map(l => (l.tripId === tripId ? { ...l, items: update(l.items) } : l));
  }
  return [...lists, { tripId, items: update([]), createdAt: now }];
}

/** Flips an item's tick, stamping when it happened (and clearing it on untick). */
export function toggleItemChecked(item: TripPackingItem, now: string): TripPackingItem {
  const isChecked = !item.isChecked;
  return { ...item, isChecked, checkedAt: isChecked ? now : null };
}

/** A line typed straight onto the trip, belonging to no sub-list. */
export function looseTripItem(
  id: string,
  label: string,
  notes: string,
  quantity: number,
  headingId: string | null = null
): TripPackingItem {
  return {
    id,
    label,
    quantity,
    notes: notes || undefined,
    isChecked: false,
    checkedAt: null,
    sourceSubListId: null,
    sourceItemId: null,
    // Nothing to drift from, so there's no version to record.
    snapshotVersion: '',
    headingId,
  };
}

function copyFromSubList(
  id: string,
  subList: PackingSubList,
  item: PackingSubListItem,
  headingId: string | null
): TripPackingItem {
  return {
    id,
    label: item.label,
    // Sub-lists deliberately carry no quantity; how many you take is per trip.
    quantity: 1,
    notes: item.notes,
    isChecked: false,
    checkedAt: null,
    sourceSubListId: subList.id,
    sourceItemId: item.id,
    // Pinning the sub-list's updatedAt is what later makes an edit detectable.
    snapshotVersion: subList.updatedAt,
    headingId,
  };
}

/**
 * The lines a sub-list would contribute to a trip that already holds `existing`.
 *
 * Anything already copied across from the same sub-list is skipped, so adding a
 * sub-list twice tops it up with whatever is new rather than duplicating the lot.
 */
export function newItemsFromSubList(
  subList: PackingSubList,
  existing: TripPackingItem[],
  makeId: () => string,
  headingId: string | null = null
): TripPackingItem[] {
  return missingFromTrip(subList, existing).map(item =>
    copyFromSubList(makeId(), subList, item, headingId)
  );
}

/** What `newItemsFromSubList` would add, without building the lines to find out. */
export function countNewFromSubList(
  subList: PackingSubList,
  existing: TripPackingItem[]
): number {
  return missingFromTrip(subList, existing).length;
}

function missingFromTrip(
  subList: PackingSubList,
  existing: TripPackingItem[]
): PackingSubListItem[] {
  const alreadyCopied = new Set(
    existing.filter(i => i.sourceSubListId === subList.id).map(i => i.sourceItemId)
  );
  return subList.items.filter(item => !alreadyCopied.has(item.id));
}

/**
 * The lines a preset would contribute to a trip that already holds `existing`:
 * every sub-list it names, then its own one-off extras.
 *
 * Each sub-list is measured against what the earlier ones already contributed,
 * so two sub-lists sharing an item add it once. Sub-lists the preset names but
 * that have since been deleted are skipped.
 */
export function newItemsFromPreset(
  preset: PackingPreset,
  subLists: PackingSubList[],
  existing: TripPackingItem[],
  makeId: () => string
): TripPackingItem[] {
  const added: TripPackingItem[] = [];

  preset.subListIds.forEach(id => {
    const subList = subLists.find(s => s.id === id);
    if (!subList) return;
    added.push(...newItemsFromSubList(subList, [...existing, ...added], makeId));
  });

  // Extras belong to the preset rather than any sub-list, so they land on the
  // trip as loose lines with nothing to drift from.
  preset.extraItems.forEach(item => {
    added.push(looseTripItem(makeId(), item.label, item.notes ?? '', 1));
  });

  return added;
}

/** Every label a preset would put on a trip, for previewing it before tapping. */
export function previewPresetLabels(
  preset: PackingPreset,
  subLists: PackingSubList[]
): string[] {
  const labels: string[] = [];
  preset.subListIds.forEach(id => {
    const subList = subLists.find(s => s.id === id);
    if (subList) labels.push(...subList.items.map(i => i.label));
  });
  return [...labels, ...preset.extraItems.map(i => i.label)];
}

/**
 * Display order for the flat list: still to pack first in the order they were
 * added, then everything packed with the most recent tick at the top of that
 * block — so an item you just ticked settles directly under the divider.
 */
export function sortPackingItems(items: TripPackingItem[]): TripPackingItem[] {
  const unchecked = items.filter(i => !i.isChecked);
  const checked = items
    .filter(i => i.isChecked)
    .sort((a, b) => (b.checkedAt ?? '').localeCompare(a.checkedAt ?? ''));
  return [...unchecked, ...checked];
}

/** A sub-list that has moved on since the trip copied from it. */
export interface SubListUpdate {
  subList: PackingSubList;
  /** On the sub-list now, never copied to the trip. */
  added: PackingSubListItem[];
  /** Copied from this sub-list, but no longer on it. */
  removed: TripPackingItem[];
}

/**
 * Which contributing sub-lists have been edited since the trip took its copy.
 *
 * Drift is a disagreement between the version pinned on a line and the
 * sub-list's current `updatedAt` — not elapsed time — so a trip that has kept
 * up shows nothing. A sub-list deleted outright isn't drift: the trip's copy
 * simply stands on its own from then on.
 */
export function getSubListUpdates(
  items: TripPackingItem[],
  subLists: PackingSubList[]
): SubListUpdate[] {
  const updates: SubListUpdate[] = [];
  const seen = new Set<string>();

  items.forEach(item => {
    const id = item.sourceSubListId;
    if (!id || seen.has(id)) return;
    seen.add(id);

    const subList = subLists.find(s => s.id === id);
    if (!subList) return;

    const fromThis = items.filter(i => i.sourceSubListId === id);
    if (fromThis.every(i => i.snapshotVersion === subList.updatedAt)) return;

    const onTrip = new Set(fromThis.map(i => i.sourceItemId));
    const onSubList = new Set(subList.items.map(i => i.id));

    updates.push({
      subList,
      added: subList.items.filter(i => !onTrip.has(i.id)),
      removed: fromThis.filter(i => !onSubList.has(i.sourceItemId)),
    });
  });

  return updates;
}

/** What to do about a drifted sub-list. */
export type SubListUpdateMode = 'add' | 'addAndRemove' | 'ignore';

/**
 * Reconciles a trip against an edited sub-list.
 *
 * Whichever mode is chosen, every line from that sub-list is re-pinned to its
 * current version, which is what settles the banner — 'ignore' is exactly that
 * and nothing else. Quantities and ticks on lines that survive are never
 * touched; the trip's own edits outrank the sub-list.
 */
export function applySubListUpdate(
  items: TripPackingItem[],
  subList: PackingSubList,
  mode: SubListUpdateMode,
  makeId: () => string
): TripPackingItem[] {
  const onSubList = new Set(subList.items.map(i => i.id));

  let next = items;

  if (mode === 'addAndRemove') {
    next = next.filter(
      i => i.sourceSubListId !== subList.id || onSubList.has(i.sourceItemId)
    );
  }

  next = next.map(i =>
    i.sourceSubListId === subList.id ? { ...i, snapshotVersion: subList.updatedAt } : i
  );

  if (mode === 'ignore') return next;

  // Whatever heading the sub-list's surviving lines already sit under — even
  // one it was renamed into — is where the newly-added ones should land too.
  const headingId = next.find(i => i.sourceSubListId === subList.id)?.headingId ?? null;
  return [...next, ...newItemsFromSubList(subList, next, makeId, headingId)];
}

/* -------------------------------------------------------------------------- */
/* Headings                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Same shape of update as withTripPackingItems, but working over the whole
 * list rather than just its items — needed for anything that touches headings
 * alongside them.
 */
export function withTripPackingList(
  lists: TripPackingList[],
  tripId: string,
  update: (list: TripPackingList) => TripPackingList,
  now: string
): TripPackingList[] {
  const existing = lists.find(l => l.tripId === tripId);
  if (existing) {
    return lists.map(l => (l.tripId === tripId ? update(l) : l));
  }
  return [...lists, update({ tripId, items: [], headings: [], createdAt: now })];
}

/**
 * Adds a sub-list's new items to the trip, filed under a heading named after
 * it. A top-up — adding the same sub-list again once it's already on the
 * trip — reuses whichever heading its earlier lines ended up under, even a
 * renamed one, rather than starting a second section for the same sub-list.
 */
export function addSubListToTrip(
  list: TripPackingList,
  subList: PackingSubList,
  makeId: () => string
): TripPackingList {
  const newItems = missingFromTrip(subList, list.items);
  if (newItems.length === 0) return list;

  const headings = list.headings ?? [];
  const existingFromThis = list.items.find(i => i.sourceSubListId === subList.id);

  let nextHeadings = headings;
  let headingId = existingFromThis?.headingId ?? null;

  if (!headingId) {
    const heading: PackingHeading = { id: makeId(), label: subList.name };
    nextHeadings = [...headings, heading];
    headingId = heading.id;
  }

  return {
    ...list,
    items: [
      ...list.items,
      ...newItems.map(item => copyFromSubList(makeId(), subList, item, headingId)),
    ],
    headings: nextHeadings,
  };
}

/**
 * Adds a preset's sub-lists (each under its own heading, same as
 * addSubListToTrip) and then its one-off extras as loose lines.
 */
export function addPresetToTrip(
  list: TripPackingList,
  preset: PackingPreset,
  subLists: PackingSubList[],
  makeId: () => string
): TripPackingList {
  let next = list;

  preset.subListIds.forEach(id => {
    const subList = subLists.find(s => s.id === id);
    if (subList) next = addSubListToTrip(next, subList, makeId);
  });

  if (preset.extraItems.length === 0) return next;

  return {
    ...next,
    items: [
      ...next.items,
      ...preset.extraItems.map(item =>
        looseTripItem(makeId(), item.label, item.notes ?? '', 1)
      ),
    ],
  };
}

/** Starts a new, empty heading — visible immediately so items can be moved into it. */
export function addHeading(
  list: TripPackingList,
  label: string,
  makeId: () => string
): TripPackingList {
  const trimmed = label.trim();
  if (!trimmed) return list;
  const heading: PackingHeading = { id: makeId(), label: trimmed };
  return { ...list, headings: [...(list.headings ?? []), heading] };
}

export function renameHeading(
  list: TripPackingList,
  headingId: string,
  label: string
): TripPackingList {
  const trimmed = label.trim();
  if (!trimmed) return list;
  return {
    ...list,
    headings: (list.headings ?? []).map(h => (h.id === headingId ? { ...h, label: trimmed } : h)),
  };
}

/**
 * Removes a heading without touching the lines under it — they fall back to
 * no heading rather than being deleted. sourceSubListId is untouched too, so
 * this doesn't affect drift detection or make a later top-up from the same
 * sub-list start a duplicate section; it just starts a fresh one.
 */
export function removeHeading(list: TripPackingList, headingId: string): TripPackingList {
  return {
    ...list,
    headings: (list.headings ?? []).filter(h => h.id !== headingId),
    items: list.items.map(i => (i.headingId === headingId ? { ...i, headingId: null } : i)),
  };
}

/** Files one line under a different heading, or null to un-file it. */
export function moveItemToHeading(
  list: TripPackingList,
  itemId: string,
  headingId: string | null
): TripPackingList {
  return {
    ...list,
    items: list.items.map(i => (i.id === itemId ? { ...i, headingId } : i)),
  };
}

/** One row of the still-to-pack drag list: a fixed heading landmark, or a line that can be picked up. */
export type PackingDragRow =
  | { rowType: 'header'; headingId: string | null }
  | { rowType: 'item'; itemId: string };

/**
 * Applies a drag-and-drop reorder of the still-to-pack rows.
 *
 * Walks the new row order, assigning each item the heading of the last
 * header passed over it — which is what lets dropping an item past a header
 * boundary re-file it, not just reposition it. Checked items are left
 * exactly where they were: sortPackingItems places them by checkedAt
 * regardless of array order, so there's nothing for a reorder of the
 * unchecked ones to disturb.
 */
export function applyDragReorder(list: TripPackingList, rows: PackingDragRow[]): TripPackingList {
  const byId = new Map(list.items.map(i => [i.id, i]));
  let currentHeading: string | null = null;
  const reordered: TripPackingItem[] = [];

  rows.forEach(row => {
    if (row.rowType === 'header') {
      currentHeading = row.headingId;
      return;
    }
    const item = byId.get(row.itemId);
    if (!item) return;
    reordered.push(item.headingId === currentHeading ? item : { ...item, headingId: currentHeading });
  });

  const movedIds = new Set(reordered.map(i => i.id));
  const untouched = list.items.filter(i => !movedIds.has(i.id));

  return { ...list, items: [...reordered, ...untouched] };
}

/** One display group: a source sub-list, or the loose items at the end. */
export interface PackingSection {
  key: string;
  emoji: string;
  title: string;
  /**
   * True when the sub-list has been edited since these lines were copied. The
   * trip's copy is a snapshot and is deliberately left alone — this only says
   * the two have diverged.
   */
  hasDrifted: boolean;
  data: TripPackingItem[];
}

const LOOSE_KEY = 'loose';

/**
 * Groups a trip's items by the sub-list each came from, in the order the trip
 * first mentions them, with anything added by hand last.
 */
export function groupPackingItems(
  items: TripPackingItem[],
  subLists: PackingSubList[]
): PackingSection[] {
  const sections: PackingSection[] = [];
  const byKey = new Map<string, PackingSection>();

  items.forEach(item => {
    const key = item.sourceSubListId ?? LOOSE_KEY;
    let section = byKey.get(key);

    if (!section) {
      const source = item.sourceSubListId
        ? subLists.find(s => s.id === item.sourceSubListId)
        : undefined;
      section = {
        key,
        // A sub-list deleted from Settings leaves its trip lines untouched, so
        // they still need a heading to sit under.
        emoji: item.sourceSubListId ? source?.emoji ?? '📦' : '✏️',
        title: item.sourceSubListId ? source?.name ?? 'Removed sub-list' : 'Added directly',
        hasDrifted: false,
        data: [],
      };
      byKey.set(key, section);
      sections.push(section);
    }

    section.data.push(item);
    if (item.sourceSubListId) {
      const source = subLists.find(s => s.id === item.sourceSubListId);
      if (source && item.snapshotVersion !== source.updatedAt) section.hasDrifted = true;
    }
  });

  // Hand-added lines read as the overflow at the bottom, never the headline.
  return sections.sort((a, b) => Number(a.key === LOOSE_KEY) - Number(b.key === LOOSE_KEY));
}

/** One heading's worth of lines on the trip's own list, plus the unfiled ones. */
export interface HeadingSection {
  key: string;
  /** Null for the trailing "no heading" bucket. */
  headingId: string | null;
  title: string;
  data: TripPackingItem[];
}

const NO_HEADING_KEY = 'none';

/**
 * Groups a trip's items by the heading each is filed under, in the headings'
 * own order — not the order items happen to appear — so reordering headings
 * (were that ever added) would reorder the sections without touching a single
 * item. Unfiled lines trail behind every heading, empty ones included, so a
 * heading someone just made is still there to receive the first line moved
 * into it.
 */
export function groupItemsByHeading(
  items: TripPackingItem[],
  headings: PackingHeading[]
): HeadingSection[] {
  const validIds = new Set(headings.map(h => h.id));
  const byHeading = new Map<string, TripPackingItem[]>();
  const unfiled: TripPackingItem[] = [];

  items.forEach(item => {
    if (item.headingId && validIds.has(item.headingId)) {
      const bucket = byHeading.get(item.headingId);
      if (bucket) bucket.push(item);
      else byHeading.set(item.headingId, [item]);
    } else {
      unfiled.push(item);
    }
  });

  const sections: HeadingSection[] = headings.map(h => ({
    key: h.id,
    headingId: h.id,
    title: h.label,
    data: sortPackingItems(byHeading.get(h.id) ?? []),
  }));

  if (unfiled.length > 0 || sections.length === 0) {
    sections.push({
      key: NO_HEADING_KEY,
      headingId: null,
      title: 'Unsorted',
      data: sortPackingItems(unfiled),
    });
  }

  return sections;
}
