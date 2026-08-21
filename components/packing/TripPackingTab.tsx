import { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Alert, ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DraggableFlatList from 'react-native-draggable-flatlist';
import type { RenderItemParams } from 'react-native-draggable-flatlist';
import { randomUUID } from 'expo-crypto';
import { ActionSheet } from '../sheets/ActionSheet';
import type { ActionSheetOption } from '../sheets/ActionSheet';
import { PackingItemSheet } from '../sheets/PackingItemSheet';
import type { PackingItemResult } from '../sheets/PackingItemSheet';
import { PackingItemActionSheet } from '../sheets/PackingItemActionSheet';
import { PackingHeadingSheet } from '../sheets/PackingHeadingSheet';
import { PresetPickerSheet } from '../sheets/PresetPickerSheet';
import { SubListPickerSheet } from '../sheets/SubListPickerSheet';
import { SubListDiffSheet } from '../sheets/SubListDiffSheet';
import { PackingItemRow } from './PackingItemRow';
import {
  usePackingPresets, usePackingSubLists, useTripPackingLists,
} from '../../hooks/usePacking';
import { useTheme } from '../../hooks/useTheme';
import {
  PackingHeading, PackingPreset, PackingSubList, TripPackingItem, TripPackingList,
} from '../../shared/types';
import {
  PackingDragRow, SubListUpdate, SubListUpdateMode, addHeading, addPresetToTrip,
  addSubListToTrip, applyDragReorder, applySubListUpdate, findTripPackingList,
  getPackingProgress, getSubListUpdates, groupItemsByHeading, looseTripItem,
  moveItemToHeading, removeHeading, renameHeading, toggleItemChecked, withTripPackingList,
} from '../../shared/utils/packing';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';

/** Which line the item sheet is editing — a new one, or an existing one. */
type ItemTarget = { kind: 'new' } | { kind: 'edit'; item: TripPackingItem };
/** Which heading the naming sheet is editing — a new one, or an existing one. */
type HeadingTarget = { kind: 'new' } | { kind: 'rename'; heading: PackingHeading };

/**
 * One row of the still-to-pack drag list. A header is a fixed landmark —
 * dragging an item to sit under a different one is what re-files it — so it
 * carries no drag handle of its own and never moves.
 */
type DragRow =
  | { key: string; rowType: 'header'; headingId: string | null; title: string; count: number }
  | { key: string; rowType: 'item'; item: TripPackingItem };

interface TripPackingTabProps {
  tripId: string;
  /** Reports scrolling to the trip screen's collapsing header. */
  onScroll?: (...args: unknown[]) => void;
  /** Clears the header, which floats over this tab rather than sitting above it. */
  contentPaddingTop?: number;
}

/**
 * A trip's packing list: progress, the flat tick-off list, and the toolbar for
 * adding more. Everything is stored per trip under we_packing_lists, and each
 * copied line keeps a pointer back to the sub-list it came from so later edits
 * to that sub-list stay detectable.
 */
export function TripPackingTab({
  tripId, onScroll, contentPaddingTop = 0,
}: TripPackingTabProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  const [lists, setLists, listsLoaded] = useTripPackingLists();
  const [subLists] = usePackingSubLists();
  const [presets] = usePackingPresets();

  const [itemTarget, setItemTarget] = useState<ItemTarget | null>(null);
  const [actionItem, setActionItem] = useState<TripPackingItem | null>(null);
  const [movingItem, setMovingItem] = useState<TripPackingItem | null>(null);
  const [headingTarget, setHeadingTarget] = useState<HeadingTarget | null>(null);
  const [headingMenu, setHeadingMenu] = useState<PackingHeading | null>(null);
  const [showPresets, setShowPresets] = useState(false);
  const [showSubLists, setShowSubLists] = useState(false);
  const [diffTarget, setDiffTarget] = useState<SubListUpdate | null>(null);

  const list = findTripPackingList(lists, tripId);
  const items = useMemo(() => list?.items ?? [], [list]);
  const headings = useMemo(() => list?.headings ?? [], [list]);

  const progress = useMemo(() => getPackingProgress(items), [items]);
  const sections = useMemo(() => groupItemsByHeading(items, headings), [items, headings]);
  const updates = useMemo(() => getSubListUpdates(items, subLists), [items, subLists]);

  // The draggable region only ever holds what's still to pack — a packed
  // item's place comes from when it was ticked (sortPackingItems), not from
  // where it sits in the array, so dragging it around would have nothing
  // real to change. Headers still show even with nothing left under them, so
  // there's somewhere to drop the next item filed there.
  const dragRows = useMemo<DragRow[]>(() => {
    const rows: DragRow[] = [];
    sections.forEach(section => {
      const unchecked = section.data.filter(i => !i.isChecked);
      // A heading-free list still reads as one plain run of items — the
      // header only earns its place once something on the trip actually has
      // a heading to sit apart from.
      const showHeader = section.headingId !== null || headings.length > 0;
      if (showHeader) {
        rows.push({
          key: `h-${section.key}`,
          rowType: 'header',
          headingId: section.headingId,
          title: section.title,
          count: unchecked.length,
        });
      }
      unchecked.forEach(item => rows.push({ key: item.id, rowType: 'item', item }));
    });
    return rows;
  }, [sections, headings.length]);

  const headingLabelById = useMemo(
    () => new Map(headings.map(h => [h.id, h.label])),
    [headings]
  );

  // Packed items settle into one flat, most-recently-ticked-first run at the
  // bottom regardless of heading — reordering only matters while still
  // deciding what to bring.
  const packedItems = useMemo(
    () =>
      items
        .filter(i => i.isChecked)
        .sort((a, b) => (b.checkedAt ?? '').localeCompare(a.checkedAt ?? '')),
    [items]
  );

  /** Every write goes through here so the list is created on first use. */
  const updateList = useCallback(
    (update: (prev: TripPackingList) => TripPackingList) => {
      const now = new Date().toISOString();
      setLists(prev => withTripPackingList(prev, tripId, update, now));
    },
    [setLists, tripId]
  );

  /** Same as updateList, for a change that only ever touches the items. */
  const updateItems = useCallback(
    (update: (prev: TripPackingItem[]) => TripPackingItem[]) => {
      updateList(prev => ({ ...prev, items: update(prev.items) }));
    },
    [updateList]
  );

  const toggleItem = useCallback(
    (itemId: string) => {
      const now = new Date().toISOString();
      updateItems(prev => prev.map(i => (i.id === itemId ? toggleItemChecked(i, now) : i)));
    },
    [updateItems]
  );

  /** Start Fresh: writes the empty list so the trip counts as packed-planned. */
  const startFresh = useCallback(() => updateList(prev => prev), [updateList]);

  const handleItemSave = useCallback(
    ({ label, notes, quantity }: PackingItemResult) => {
      updateItems(prev => {
        if (itemTarget?.kind === 'edit') {
          return prev.map(i =>
            i.id === itemTarget.item.id
              ? { ...i, label, notes: notes || undefined, quantity }
              : i
          );
        }
        return [...prev, looseTripItem(randomUUID(), label, notes, quantity)];
      });
      setItemTarget(null);
    },
    [itemTarget, updateItems]
  );

  const confirmDelete = useCallback(
    (item: TripPackingItem) => {
      setActionItem(null);
      Alert.alert(
        `Delete ${item.label}?`,
        'This removes it from this trip only.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => updateItems(prev => prev.filter(i => i.id !== item.id)),
          },
        ]
      );
    },
    [updateItems]
  );

  const handlePickPreset = useCallback(
    (preset: PackingPreset) => {
      updateList(prev => addPresetToTrip(prev, preset, subLists, randomUUID));
      setShowPresets(false);
    },
    [subLists, updateList]
  );

  const handlePickSubList = useCallback(
    (subList: PackingSubList) => {
      updateList(prev => addSubListToTrip(prev, subList, randomUUID));
      setShowSubLists(false);
    },
    [updateList]
  );

  const handleApplyUpdate = useCallback(
    (update: SubListUpdate, mode: SubListUpdateMode) => {
      updateItems(prev => applySubListUpdate(prev, update.subList, mode, randomUUID));
      setDiffTarget(null);
    },
    [updateItems]
  );

  const handleHeadingSave = useCallback(
    (label: string) => {
      if (headingTarget?.kind === 'rename') {
        const id = headingTarget.heading.id;
        updateList(prev => renameHeading(prev, id, label));
      } else {
        updateList(prev => addHeading(prev, label, randomUUID));
      }
      setHeadingTarget(null);
    },
    [headingTarget, updateList]
  );

  /** Ungroups its lines rather than deleting them — nothing on the trip is lost. */
  const handleRemoveHeading = useCallback(
    (heading: PackingHeading) => {
      setHeadingMenu(null);
      updateList(prev => removeHeading(prev, heading.id));
    },
    [updateList]
  );

  const handleMoveItem = useCallback(
    (headingId: string | null) => {
      if (movingItem) updateList(prev => moveItemToHeading(prev, movingItem.id, headingId));
      setMovingItem(null);
    },
    [movingItem, updateList]
  );

  const handleDragEnd = useCallback(
    (data: DragRow[]) => {
      const rows: PackingDragRow[] = data.map(row =>
        row.rowType === 'header'
          ? { rowType: 'header', headingId: row.headingId }
          : { rowType: 'item', itemId: row.item.id }
      );
      updateList(prev => applyDragReorder(prev, rows));
    },
    [updateList]
  );

  const renderDragRow = useCallback(
    ({ item: row, drag, isActive }: RenderItemParams<DragRow>) => {
      if (row.rowType === 'header') {
        return (
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle} numberOfLines={1}>{row.title}</Text>
            <Text style={styles.sectionCount}>{row.count}</Text>
            {row.headingId !== null && (
              <TouchableOpacity
                style={styles.sectionMenuBtn}
                onPress={() => {
                  const heading = headings.find(h => h.id === row.headingId);
                  if (heading) setHeadingMenu(heading);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Options for ${row.title}`}
              >
                <Text style={styles.sectionMenuBtnText}>⋯</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      }

      return (
        <PackingItemRow
          item={row.item}
          onToggle={() => toggleItem(row.item.id)}
          onLongPress={() => setActionItem(row.item)}
          onDragHandleLongPress={drag}
          isDragActive={isActive}
        />
      );
    },
    [headings, styles, toggleItem]
  );

  // Nothing until the first read lands, or the empty state flashes up on every
  // visit before the saved list arrives.
  if (!listsLoaded) return <View style={styles.container} />;

  if (!list) {
    return (
      // Nothing scrolls on this branch, so the header can't collapse — the
      // inset just keeps the empty state clear of it.
      <View style={[styles.container, { paddingTop: contentPaddingTop }]}>
        <View style={styles.empty}>
          <Text style={styles.emptyEmoji}>🎒</Text>
          <Text style={styles.emptyTitle}>No packing list yet</Text>
          <Text style={styles.emptyBody}>Start from a preset or build your own</Text>

          <View style={styles.emptyActions}>
            <TouchableOpacity
              style={styles.presetBtn}
              onPress={() => setShowPresets(true)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Build this list from a saved preset"
            >
              <Text style={styles.presetBtnText}>Use Preset</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.freshBtn}
              onPress={startFresh}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Start an empty packing list"
            >
              <Text style={styles.freshBtnText}>Start Fresh</Text>
            </TouchableOpacity>
          </View>
        </View>

        {showPresets && (
          <PresetPickerSheet
            presets={presets}
            subLists={subLists}
            onPick={handlePickPreset}
            onClose={() => setShowPresets(false)}
          />
        )}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <DraggableFlatList
        data={dragRows}
        keyExtractor={row => row.key}
        renderItem={renderDragRow}
        onDragEnd={({ data }) => handleDragEnd(data)}
        activationDistance={12}
        containerStyle={styles.dragContainer}
        contentContainerStyle={[styles.scroll, { paddingTop: contentPaddingTop + spacing.lg }]}
        onScroll={onScroll}
        scrollEventThrottle={16}
        ListHeaderComponent={
          <>
            <View style={styles.progressHeader}>
              <Text style={styles.progressTitle}>Packing List</Text>
              <Text style={styles.progressCount}>
                {progress.packed} / {progress.total} packed
              </Text>
            </View>

            <View style={styles.track}>
              <View style={[styles.fill, { width: `${progress.ratio * 100}%` }]} />
            </View>

            {updates.map(update => (
              <View key={update.subList.id} style={styles.banner}>
                <Text style={styles.bannerText} numberOfLines={2}>
                  ↻ {update.subList.name} has been updated
                </Text>
                <TouchableOpacity
                  style={styles.reviewBtn}
                  onPress={() => setDiffTarget(update)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Review updates to ${update.subList.name}`}
                >
                  <Text style={styles.reviewBtnText}>Review</Text>
                </TouchableOpacity>
              </View>
            ))}
          </>
        }
        ListEmptyComponent={
          items.length === 0 ? (
            <Text style={styles.blankList}>
              Nothing on the list yet. Add items below, or pull in a sub-list you've
              already built.
            </Text>
          ) : null
        }
        ListFooterComponent={
          packedItems.length > 0 ? (
            <View style={styles.section}>
              <View style={styles.divider}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerLabel}>Packed</Text>
                <View style={styles.dividerLine} />
              </View>
              {packedItems.map(item => (
                <PackingItemRow
                  key={item.id}
                  item={item}
                  onToggle={() => toggleItem(item.id)}
                  onLongPress={() => setActionItem(item)}
                  headingLabel={item.headingId ? headingLabelById.get(item.headingId) : undefined}
                />
              ))}
            </View>
          ) : null
        }
      />

      {/* Sits on the screen rather than in the scroll, so adding more is always
          one tap away however far down the list you are. Horizontally
          scrollable rather than four equal-flex buttons, so a narrow phone
          doesn't squeeze "+ Sub-list" onto two lines. */}
      <View style={[styles.toolbar, { paddingBottom: insets.bottom + spacing.md }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.toolbarRow}
        >
          <TouchableOpacity
            style={styles.toolbarBtn}
            onPress={() => setItemTarget({ kind: 'new' })}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Add a single item"
          >
            <Text style={styles.toolbarBtnText}>+ Item</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toolbarBtn}
            onPress={() => setHeadingTarget({ kind: 'new' })}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Add a heading"
          >
            <Text style={styles.toolbarBtnText}>+ Heading</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toolbarBtn}
            onPress={() => setShowSubLists(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Add items from a sub-list"
          >
            <Text style={styles.toolbarBtnText}>+ Sub-list</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toolbarBtn}
            onPress={() => setShowPresets(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Add items from a preset"
          >
            <Text style={styles.toolbarBtnText}>+ Preset</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {!!itemTarget && (
        <PackingItemSheet
          item={itemTarget.kind === 'edit' ? itemTarget.item : null}
          showQuantity
          onSave={handleItemSave}
          onClose={() => setItemTarget(null)}
        />
      )}

      {!!actionItem && (
        <PackingItemActionSheet
          label={actionItem.label}
          onEdit={() => {
            setItemTarget({ kind: 'edit', item: actionItem });
            setActionItem(null);
          }}
          onMove={() => {
            setMovingItem(actionItem);
            setActionItem(null);
          }}
          onDelete={() => confirmDelete(actionItem)}
          onClose={() => setActionItem(null)}
        />
      )}

      {!!movingItem && (
        <ActionSheet
          title={`Move “${movingItem.label}”`}
          options={[
            ...headings
              .filter(h => h.id !== movingItem.headingId)
              .map((h): ActionSheetOption => ({ key: h.id, label: h.label, icon: '📂' })),
            // Only worth offering when the item is actually filed under one.
            ...(movingItem.headingId
              ? [{ key: 'none', label: 'No heading' } as ActionSheetOption]
              : []),
          ]}
          onSelect={key => handleMoveItem(key === 'none' ? null : key)}
          onClose={() => setMovingItem(null)}
        />
      )}

      {!!headingMenu && (
        <ActionSheet
          title={headingMenu.label}
          options={[
            { key: 'rename', label: 'Rename', icon: '✎' },
            {
              key: 'remove',
              label: 'Remove heading',
              icon: '✕',
              hint: 'Items stay on the list, just no longer grouped',
              destructive: true,
            },
          ]}
          onSelect={key => {
            if (key === 'rename') {
              setHeadingTarget({ kind: 'rename', heading: headingMenu });
              setHeadingMenu(null);
            } else {
              handleRemoveHeading(headingMenu);
            }
          }}
          onClose={() => setHeadingMenu(null)}
        />
      )}

      {!!headingTarget && (
        <PackingHeadingSheet
          heading={headingTarget.kind === 'rename' ? headingTarget.heading : null}
          onSave={handleHeadingSave}
          onClose={() => setHeadingTarget(null)}
        />
      )}

      {showPresets && (
        <PresetPickerSheet
          presets={presets}
          subLists={subLists}
          onPick={handlePickPreset}
          onClose={() => setShowPresets(false)}
        />
      )}

      {showSubLists && (
        <SubListPickerSheet
          subLists={subLists}
          existingItems={items}
          onPick={handlePickSubList}
          onClose={() => setShowSubLists(false)}
        />
      )}

      {!!diffTarget && (
        <SubListDiffSheet
          update={diffTarget}
          onApply={mode => handleApplyUpdate(diffTarget, mode)}
          onClose={() => setDiffTarget(null)}
        />
      )}
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1 },
    dragContainer: { flex: 1 },
    scroll: { padding: spacing.lg, paddingBottom: spacing.xl },

    progressHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.md,
      marginBottom: spacing.sm,
    },
    progressTitle: { fontFamily: fonts.heading, fontSize: 17, color: colors.textPrimary },
    progressCount: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.textMuted },
    track: {
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.hairline,
      overflow: 'hidden',
      marginBottom: spacing.lg,
    },
    fill: { height: '100%', borderRadius: 2, backgroundColor: colors.visited },

    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.wantTint,
      borderWidth: 0.5,
      borderColor: colors.want,
      borderRadius: radius.md,
      paddingLeft: spacing.lg,
      paddingRight: spacing.sm,
      paddingVertical: 10,
      marginBottom: spacing.md,
    },
    bannerText: { flex: 1, fontFamily: fonts.body, fontSize: 12, color: colors.textPrimary },
    reviewBtn: {
      borderRadius: radius.full,
      borderWidth: 0.5,
      borderColor: colors.want,
      paddingHorizontal: spacing.md,
      paddingVertical: 5,
    },
    reviewBtnText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.want },

    blankList: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      paddingVertical: spacing.md,
    },

    divider: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingTop: spacing.md,
      paddingBottom: spacing.md,
    },
    dividerLine: { flex: 1, height: 0.5, backgroundColor: colors.hairline },
    dividerLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 10,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },

    empty: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.xxl,
      paddingBottom: 40,
    },
    // Android clips tall glyphs without an explicit lineHeight.
    emptyEmoji: { fontSize: 48, lineHeight: 56, marginBottom: spacing.md },
    emptyTitle: {
      fontFamily: fonts.heading,
      fontSize: 17,
      color: colors.textPrimary,
      marginBottom: 6,
    },
    emptyBody: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      textAlign: 'center',
    },
    emptyActions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xl },
    presetBtn: {
      backgroundColor: colors.contacts,
      borderRadius: radius.full,
      paddingHorizontal: spacing.xl,
      paddingVertical: 12,
    },
    // Always the dark theme's near-white: this label sits on the solid blue
    // fill in both themes, where the light theme's near-black textPrimary
    // would be unreadable.
    presetBtnText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: darkColors.textPrimary },
    freshBtn: {
      borderWidth: 1,
      borderColor: colors.contacts,
      borderRadius: radius.full,
      paddingHorizontal: spacing.xl,
      paddingVertical: 12,
    },
    freshBtnText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.contacts },

    toolbar: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
      backgroundColor: colors.glassDark,
    },
    toolbarRow: { flexDirection: 'row', gap: spacing.sm },
    toolbarBtn: {
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts,
      borderRadius: radius.md,
      paddingVertical: 11,
      paddingHorizontal: spacing.lg,
      alignItems: 'center',
    },
    toolbarBtnText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.contacts },

    section: { marginBottom: spacing.sm },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingTop: spacing.md,
      paddingBottom: spacing.xs,
    },
    sectionTitle: {
      flex: 1,
      fontFamily: fonts.bodyBold,
      fontSize: 12,
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    sectionCount: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted },
    sectionMenuBtn: { paddingHorizontal: 6, paddingVertical: 4 },
    sectionMenuBtnText: { fontSize: 16, lineHeight: 16, color: colors.textMuted },
  });
}
