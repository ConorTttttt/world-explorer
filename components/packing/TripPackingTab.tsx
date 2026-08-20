import { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Animated, TouchableOpacity, Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { randomUUID } from 'expo-crypto';
import { PackingItemSheet } from '../sheets/PackingItemSheet';
import type { PackingItemResult } from '../sheets/PackingItemSheet';
import { PackingItemActionSheet } from '../sheets/PackingItemActionSheet';
import { PresetPickerSheet } from '../sheets/PresetPickerSheet';
import { SubListPickerSheet } from '../sheets/SubListPickerSheet';
import { SubListDiffSheet } from '../sheets/SubListDiffSheet';
import { PackingItemRow } from './PackingItemRow';
import {
  usePackingPresets, usePackingSubLists, useTripPackingLists,
} from '../../hooks/usePacking';
import { useTheme } from '../../hooks/useTheme';
import {
  PackingPreset, PackingSubList, TripPackingItem,
} from '../../shared/types';
import {
  SubListUpdate, SubListUpdateMode, applySubListUpdate, findTripPackingList,
  getPackingProgress, getSubListUpdates, newItemsFromPreset, newItemsFromSubList,
  looseTripItem, sortPackingItems, toggleItemChecked, withTripPackingItems,
} from '../../shared/utils/packing';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';

/** Which line the item sheet is editing — a new one, or an existing one. */
type ItemTarget = { kind: 'new' } | { kind: 'edit'; item: TripPackingItem };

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
  const [showPresets, setShowPresets] = useState(false);
  const [showSubLists, setShowSubLists] = useState(false);
  const [diffTarget, setDiffTarget] = useState<SubListUpdate | null>(null);

  const list = findTripPackingList(lists, tripId);
  const items = useMemo(() => list?.items ?? [], [list]);

  const progress = useMemo(() => getPackingProgress(items), [items]);
  const sorted = useMemo(() => sortPackingItems(items), [items]);
  const updates = useMemo(() => getSubListUpdates(items, subLists), [items, subLists]);

  // Where the packed block starts, so the divider lands in exactly one place.
  const firstCheckedIndex = sorted.findIndex(i => i.isChecked);

  /** Every write goes through here so the list is created on first use. */
  const updateItems = useCallback(
    (update: (prev: TripPackingItem[]) => TripPackingItem[]) => {
      const now = new Date().toISOString();
      setLists(prev => withTripPackingItems(prev, tripId, update, now));
    },
    [setLists, tripId]
  );

  const toggleItem = useCallback(
    (itemId: string) => {
      const now = new Date().toISOString();
      updateItems(prev => prev.map(i => (i.id === itemId ? toggleItemChecked(i, now) : i)));
    },
    [updateItems]
  );

  /** Start Fresh: writes the empty list so the trip counts as packed-planned. */
  const startFresh = useCallback(() => updateItems(prev => prev), [updateItems]);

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
      updateItems(prev => [...prev, ...newItemsFromPreset(preset, subLists, prev, randomUUID)]);
      setShowPresets(false);
    },
    [subLists, updateItems]
  );

  const handlePickSubList = useCallback(
    (subList: PackingSubList) => {
      updateItems(prev => [...prev, ...newItemsFromSubList(subList, prev, randomUUID)]);
      setShowSubLists(false);
    },
    [updateItems]
  );

  const handleApplyUpdate = useCallback(
    (update: SubListUpdate, mode: SubListUpdateMode) => {
      updateItems(prev => applySubListUpdate(prev, update.subList, mode, randomUUID));
      setDiffTarget(null);
    },
    [updateItems]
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
      <Animated.ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: contentPaddingTop + spacing.lg }]}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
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

        {items.length === 0 ? (
          <Text style={styles.blankList}>
            Nothing on the list yet. Add items below, or pull in a sub-list you've
            already built.
          </Text>
        ) : (
          sorted.map((item, index) => (
            <View key={item.id}>
              {index === firstCheckedIndex && (
                <View style={styles.divider}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerLabel}>Packed</Text>
                  <View style={styles.dividerLine} />
                </View>
              )}
              <PackingItemRow
                item={item}
                onToggle={() => toggleItem(item.id)}
                onLongPress={() => setActionItem(item)}
              />
            </View>
          ))
        )}
      </Animated.ScrollView>

      {/* Sits on the screen rather than in the scroll, so adding more is always
          one tap away however far down the list you are. */}
      <View style={[styles.toolbar, { paddingBottom: insets.bottom + spacing.md }]}>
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
          onDelete={() => confirmDelete(actionItem)}
          onClose={() => setActionItem(null)}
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
      flexDirection: 'row',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
      backgroundColor: colors.glassDark,
    },
    toolbarBtn: {
      flex: 1,
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts,
      borderRadius: radius.md,
      paddingVertical: 11,
      alignItems: 'center',
    },
    toolbarBtnText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.contacts },
  });
}
