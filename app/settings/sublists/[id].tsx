import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import DraggableFlatList from 'react-native-draggable-flatlist';
import type { RenderItemParams } from 'react-native-draggable-flatlist';
import { randomUUID } from 'expo-crypto';
import { ScreenHeader } from '../../../components/ui/ScreenHeader';
import { EmojiPickerSheet } from '../../../components/sheets/EmojiPickerSheet';
import { PackingItemSheet } from '../../../components/sheets/PackingItemSheet';
import type { PackingItemResult } from '../../../components/sheets/PackingItemSheet';
import { usePackingSubLists } from '../../../hooks/usePacking';
import { useTheme } from '../../../hooks/useTheme';
import { PackingSubListItem } from '../../../shared/types';
import { ColorTokens, fonts, radius, spacing } from '../../../theme';

/** The route segment that means "this one doesn't exist yet". */
const NEW_ID = 'new';
const DEFAULT_EMOJI = '🎒';

/** Which line the item sheet is editing — a new one, or an existing one. */
type ItemTarget = { kind: 'new' } | { kind: 'edit'; item: PackingSubListItem };

export default function SubListEditScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { id } = useLocalSearchParams<{ id: string }>();
  const [subLists, setSubLists, isLoaded] = usePackingSubLists();
  const isNew = id === NEW_ID;

  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState(DEFAULT_EMOJI);
  const [items, setItems] = useState<PackingSubListItem[]>([]);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [itemTarget, setItemTarget] = useState<ItemTarget | null>(null);

  // The stored list arrives one render after mount, but it also changes every
  // time anything writes to the key. Seeding once keeps a later write from
  // wiping out edits the user has already typed.
  const hydrated = useRef(isNew);
  useEffect(() => {
    if (hydrated.current || !isLoaded) return;
    hydrated.current = true;

    const existing = subLists.find(s => s.id === id);
    if (!existing) return;

    setName(existing.name);
    setEmoji(existing.emoji);
    setItems(existing.items);
  }, [id, isLoaded, subLists]);

  const canSave = name.trim().length > 0;

  const handleSave = useCallback(() => {
    if (!canSave) return;

    const now = new Date().toISOString();
    const trimmedName = name.trim();

    setSubLists(prev => {
      const existing = prev.find(s => s.id === id);
      if (existing) {
        return prev.map(s =>
          s.id === id ? { ...s, name: trimmedName, emoji, items, updatedAt: now } : s
        );
      }
      // Covers both a brand new list and the edge case of the one being edited
      // having been deleted from another screen while this was open.
      return [
        ...prev,
        { id: randomUUID(), name: trimmedName, emoji, items, createdAt: now, updatedAt: now },
      ];
    });

    router.back();
  }, [canSave, emoji, id, items, name, router, setSubLists]);

  const handleItemSave = useCallback(
    ({ label, notes }: PackingItemResult) => {
      setItems(prev => {
        if (itemTarget?.kind === 'edit') {
          return prev.map(i =>
            i.id === itemTarget.item.id ? { ...i, label, notes: notes || undefined } : i
          );
        }
        return [...prev, { id: randomUUID(), label, notes: notes || undefined }];
      });
      setItemTarget(null);
    },
    [itemTarget]
  );

  const removeItem = useCallback((itemId: string) => {
    setItems(prev => prev.filter(i => i.id !== itemId));
  }, []);

  const renderItem = useCallback(
    ({ item, drag, isActive }: RenderItemParams<PackingSubListItem>) => (
      <View style={[styles.itemRow, isActive && styles.itemRowActive]}>
        <TouchableOpacity
          style={styles.dragHandle}
          onLongPress={drag}
          delayLongPress={120}
          disabled={isActive}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Hold to reorder ${item.label}`}
        >
          <Text style={styles.dragHandleText}>⠿</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.itemBody}
          onPress={() => setItemTarget({ kind: 'edit', item })}
          onLongPress={drag}
          delayLongPress={250}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${item.label}`}
        >
          <Text style={styles.itemLabel} numberOfLines={1}>{item.label}</Text>
          {!!item.notes && (
            <Text style={styles.itemNotes} numberOfLines={2}>{item.notes}</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.itemDelete}
          onPress={() => removeItem(item.id)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${item.label}`}
        >
          <Text style={styles.itemDeleteText}>✕</Text>
        </TouchableOpacity>
      </View>
    ),
    [removeItem, styles]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title={isNew ? 'New Sub-list' : 'Edit Sub-list'}
        onBack={() => router.back()}
        right={
          <TouchableOpacity
            onPress={handleSave}
            disabled={!canSave}
            hitSlop={8}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Save sub-list"
            accessibilityState={{ disabled: !canSave }}
          >
            <Text style={[styles.saveText, !canSave && styles.saveTextDisabled]}>Save</Text>
          </TouchableOpacity>
        }
      />

      <View style={styles.topSection}>
        <TouchableOpacity
          style={styles.emojiCircle}
          onPress={() => setShowEmojiPicker(true)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Sub-list emoji, currently ${emoji}. Change it.`}
        >
          <Text style={styles.emojiText}>{emoji}</Text>
        </TouchableOpacity>

        <TextInput
          style={styles.nameInput}
          value={name}
          onChangeText={setName}
          placeholder="Sub-list name"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="sentences"
        />
      </View>

      <View style={styles.itemsHeader}>
        <Text style={styles.sectionLabel}>Items</Text>
        <Text style={styles.itemsCount}>{items.length}</Text>
      </View>

      {/* Not inside a ScrollView on purpose — the drag list needs to own the
          vertical gesture, so the name row above it stays pinned instead. */}
      <DraggableFlatList
        data={items}
        keyExtractor={i => i.id}
        renderItem={renderItem}
        onDragEnd={({ data }) => setItems(data)}
        activationDistance={12}
        containerStyle={styles.listContainer}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text style={styles.emptyItems}>
            Nothing on this list yet. Add the things you'd pack every time.
          </Text>
        }
        // An element rather than a component, so it isn't remounted on
        // every reorder.
        ListFooterComponent={
          <TouchableOpacity
            style={styles.addItemBtn}
            onPress={() => setItemTarget({ kind: 'new' })}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Add an item"
          >
            <Text style={styles.addItemText}>+ Add Item</Text>
          </TouchableOpacity>
        }
      />

      {showEmojiPicker && (
        <EmojiPickerSheet
          selected={emoji}
          onSelect={next => {
            setEmoji(next);
            setShowEmojiPicker(false);
          }}
          onClose={() => setShowEmojiPicker(false)}
        />
      )}

      {!!itemTarget && (
        <PackingItemSheet
          item={itemTarget.kind === 'edit' ? itemTarget.item : null}
          onSave={handleItemSave}
          onClose={() => setItemTarget(null)}
        />
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    saveText: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.contacts },
    saveTextDisabled: { color: colors.textMuted },

    topSection: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.xl,
    },
    emojiCircle: {
      width: 72,
      height: 72,
      borderRadius: radius.full,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // Android clips a 40px glyph without the taller line box.
    emojiText: { fontSize: 40, lineHeight: 48 },
    nameInput: {
      flex: 1,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontFamily: fonts.body,
      fontSize: 15,
      color: colors.textPrimary,
    },

    itemsHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing.sm,
    },
    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    itemsCount: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textMuted },

    listContainer: { flex: 1 },
    listContent: { paddingHorizontal: spacing.xl, paddingBottom: 40 },
    emptyItems: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      paddingVertical: spacing.md,
    },
    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
      marginBottom: spacing.sm,
    },
    // The dragged copy floats over the rest of the list, so it needs a fill
    // that isn't see-through.
    itemRowActive: { backgroundColor: colors.modalBg, borderColor: colors.contacts },
    dragHandle: { paddingHorizontal: 2, paddingVertical: 4 },
    dragHandleText: { fontSize: 16, lineHeight: 20, color: colors.textMuted },
    itemBody: { flex: 1, minWidth: 0 },
    itemLabel: { fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    itemNotes: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 2 },
    itemDelete: { paddingHorizontal: 4, paddingVertical: 4 },
    itemDeleteText: { fontSize: 14, lineHeight: 18, color: colors.danger },

    addItemBtn: {
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.contacts,
      borderRadius: radius.md,
      paddingVertical: 14,
      alignItems: 'center',
      marginTop: spacing.xs,
    },
    addItemText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.contacts },
  });
}
