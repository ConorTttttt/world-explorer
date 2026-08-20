import { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, SectionList, TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { ScreenHeader } from '../../../components/ui/ScreenHeader';
import { EmptyState } from '../../../components/ui/EmptyState';
import { AddFromSubListSheet } from '../../../components/sheets/AddFromSubListSheet';
import { PackingItemSheet } from '../../../components/sheets/PackingItemSheet';
import type { PackingItemResult } from '../../../components/sheets/PackingItemSheet';
import { usePackingSubLists, useTripPackingLists } from '../../../hooks/usePacking';
import { useStorage } from '../../../hooks/useStorage';
import { useTheme } from '../../../hooks/useTheme';
import { PackingSubList, Trip, TripPackingItem } from '../../../shared/types';
import {
  findTripPackingList, getPackingProgress, groupPackingItems, looseTripItem,
  newItemsFromSubList, toggleItemChecked, withTripPackingItems,
} from '../../../shared/utils/packing';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../../theme';

/** Which line the item sheet is editing — a new one, or an existing one. */
type ItemTarget = { kind: 'new' } | { kind: 'edit'; item: TripPackingItem };

export default function TripPackingScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { id } = useLocalSearchParams<{ id?: string }>();
  const tripId = id ?? '';

  const [trips] = useStorage<Trip[]>('we_trips', []);
  const [lists, setLists] = useTripPackingLists();
  const [subLists] = usePackingSubLists();

  const [itemTarget, setItemTarget] = useState<ItemTarget | null>(null);
  const [showSubListPicker, setShowSubListPicker] = useState(false);

  const trip = trips.find(t => t.id === tripId) ?? null;
  const items = findTripPackingList(lists, tripId)?.items ?? [];

  const progress = useMemo(() => getPackingProgress(items), [items]);
  const sections = useMemo(() => groupPackingItems(items, subLists), [items, subLists]);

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
      updateItems(prev =>
        prev.map(i => (i.id === itemId ? toggleItemChecked(i, now) : i))
      );
    },
    [updateItems]
  );

  const removeItem = useCallback(
    (itemId: string) => updateItems(prev => prev.filter(i => i.id !== itemId)),
    [updateItems]
  );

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

  const handleAddSubLists = useCallback(
    (chosen: PackingSubList[]) => {
      updateItems(prev =>
        chosen.reduce(
          (acc, subList) => [...acc, ...newItemsFromSubList(subList, acc, randomUUID)],
          prev
        )
      );
      setShowSubListPicker(false);
    },
    [updateItems]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="Packing"
        onBack={() => router.back()}
        right={
          items.length > 0 ? (
            <Text style={styles.headerCount}>{progress.packed}/{progress.total}</Text>
          ) : undefined
        }
      />

      <SectionList
        sections={sections}
        keyExtractor={item => item.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={[styles.list, items.length === 0 && styles.listEmpty]}
        ListHeaderComponent={
          items.length > 0 ? (
            <View style={styles.progressCard}>
              <View style={styles.progressTop}>
                <Text style={styles.progressTitle} numberOfLines={1}>
                  {trip?.name ?? 'This trip'}
                </Text>
                <Text style={styles.progressCount}>
                  {progress.remaining === 0
                    ? 'All packed 🎉'
                    : `${progress.remaining} to go`}
                </Text>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[styles.progressFill, { width: `${progress.ratio * 100}%` }]}
                />
              </View>
            </View>
          ) : null
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionEmoji}>{section.emoji}</Text>
            <Text style={styles.sectionTitle} numberOfLines={1}>{section.title}</Text>
            {section.hasDrifted && (
              // The trip's copy is a snapshot and stays as it was; this only
              // says the original has moved on since.
              <Text style={styles.driftBadge}>sub-list changed</Text>
            )}
          </View>
        )}
        renderItem={({ item }) => (
          <View style={styles.itemRow}>
            <TouchableOpacity
              style={styles.itemMain}
              onPress={() => toggleItem(item.id)}
              activeOpacity={0.7}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: item.isChecked }}
              accessibilityLabel={item.label}
            >
              <View style={[styles.checkbox, item.isChecked && styles.checkboxOn]}>
                {item.isChecked && <Text style={styles.checkboxMark}>✓</Text>}
              </View>

              <View style={styles.itemText}>
                <Text
                  style={[styles.itemLabel, item.isChecked && styles.itemLabelChecked]}
                  numberOfLines={2}
                >
                  {item.label}
                  {item.quantity > 1 && (
                    <Text style={styles.itemQuantity}> ×{item.quantity}</Text>
                  )}
                </Text>
                {!!item.notes && (
                  <Text style={styles.itemNotes} numberOfLines={2}>{item.notes}</Text>
                )}
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.itemAction}
              onPress={() => setItemTarget({ kind: 'edit', item })}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${item.label}`}
            >
              <Text style={styles.itemActionText}>✎</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.itemAction}
              onPress={() => removeItem(item.id)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${item.label}`}
            >
              <Text style={styles.itemDeleteText}>✕</Text>
            </TouchableOpacity>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            emoji="🎒"
            title="Nothing to pack yet"
            body="Add items one by one, or pull in a sub-list you've already built."
          />
        }
        ListFooterComponent={
          <View style={styles.footerActions}>
            <TouchableOpacity
              style={styles.addItemBtn}
              onPress={() => setItemTarget({ kind: 'new' })}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Add an item"
            >
              <Text style={styles.addItemText}>+ Add Item</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.subListBtn}
              onPress={() => setShowSubListPicker(true)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Add items from a sub-list"
            >
              <Text style={styles.subListBtnText}>📦 From Sub-list</Text>
            </TouchableOpacity>
          </View>
        }
      />

      {!!itemTarget && (
        <PackingItemSheet
          item={itemTarget.kind === 'edit' ? itemTarget.item : null}
          showQuantity
          onSave={handleItemSave}
          onClose={() => setItemTarget(null)}
        />
      )}

      {showSubListPicker && (
        <AddFromSubListSheet
          subLists={subLists}
          existingItems={items}
          onAdd={handleAddSubLists}
          onClose={() => setShowSubListPicker(false)}
        />
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    headerCount: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textMuted },

    list: { padding: spacing.lg, paddingBottom: 40 },
    // Lets the empty state centre itself in whatever height is left over.
    listEmpty: { flexGrow: 1 },

    progressCard: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      padding: spacing.lg,
      marginBottom: spacing.lg,
    },
    progressTop: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.md,
      marginBottom: 10,
    },
    progressTitle: {
      flex: 1,
      fontFamily: fonts.headingMedium,
      fontSize: 15,
      color: colors.textPrimary,
    },
    progressCount: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.textSecondary },
    progressTrack: {
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.wash,
      overflow: 'hidden',
    },
    progressFill: { height: '100%', borderRadius: 3, backgroundColor: colors.visited },

    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
    },
    sectionEmoji: { fontSize: 14, lineHeight: 18 },
    sectionTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: 12,
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      flexShrink: 1,
    },
    driftBadge: {
      fontFamily: fonts.body,
      fontSize: 10,
      color: colors.want,
      backgroundColor: colors.wantTint,
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 2,
      overflow: 'hidden',
    },

    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingRight: spacing.sm,
      marginBottom: 6,
    },
    // The tick target takes the whole row bar the two icon buttons.
    itemMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingLeft: spacing.md,
      paddingVertical: 12,
    },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxOn: { backgroundColor: colors.visited, borderColor: colors.visited },
    // On the green fill in both themes, so it can't take a token that flips
    // to near-black in the light theme.
    checkboxMark: { fontFamily: fonts.bodyBold, fontSize: 12, color: darkColors.textPrimary },
    itemText: { flex: 1, minWidth: 0 },
    itemLabel: { fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    itemLabelChecked: { color: colors.textMuted, textDecorationLine: 'line-through' },
    itemQuantity: { fontFamily: fonts.bodyMedium, color: colors.textMuted },
    itemNotes: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 2 },
    itemAction: { paddingHorizontal: 6, paddingVertical: 8 },
    itemActionText: { fontSize: 13, lineHeight: 18, color: colors.textMuted },
    itemDeleteText: { fontSize: 13, lineHeight: 18, color: colors.danger },

    footerActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
    addItemBtn: {
      flex: 1,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.contacts,
      borderRadius: radius.md,
      paddingVertical: 14,
      alignItems: 'center',
    },
    addItemText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.contacts },
    subListBtn: {
      flex: 1,
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts + '66',
      borderRadius: radius.md,
      paddingVertical: 14,
      alignItems: 'center',
    },
    subListBtnText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.contacts },
  });
}
