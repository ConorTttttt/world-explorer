import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { ScreenHeader } from '../../../components/ui/ScreenHeader';
import { EmojiPickerSheet } from '../../../components/sheets/EmojiPickerSheet';
import { PackingItemSheet } from '../../../components/sheets/PackingItemSheet';
import type { PackingItemResult } from '../../../components/sheets/PackingItemSheet';
import { usePackingPresets, usePackingSubLists } from '../../../hooks/usePacking';
import { useTheme } from '../../../hooks/useTheme';
import { PackingSubList, PackingSubListItem } from '../../../shared/types';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../../theme';

/** The route segment that means "this one doesn't exist yet". */
const NEW_ID = 'new';
const DEFAULT_EMOJI = '🎒';

/** Which line the item sheet is editing — a new one, or an existing one. */
type ItemTarget = { kind: 'new' } | { kind: 'edit'; item: PackingSubListItem };

export default function PresetEditScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { id } = useLocalSearchParams<{ id: string }>();
  const [presets, setPresets, isLoaded] = usePackingPresets();
  const [subLists] = usePackingSubLists();
  const isNew = id === NEW_ID;

  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState(DEFAULT_EMOJI);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [extraItems, setExtraItems] = useState<PackingSubListItem[]>([]);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [itemTarget, setItemTarget] = useState<ItemTarget | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // The stored presets arrive one render after mount, but they also change every
  // time anything writes to the key. Seeding once keeps a later write from
  // wiping out edits the user has already made.
  const hydrated = useRef(isNew);
  useEffect(() => {
    if (hydrated.current || !isLoaded) return;
    hydrated.current = true;

    const existing = presets.find(p => p.id === id);
    if (!existing) return;

    setName(existing.name);
    setEmoji(existing.emoji);
    setSelectedIds(existing.subListIds);
    setExtraItems(existing.extraItems);
  }, [id, isLoaded, presets]);

  /**
   * The chosen sub-lists in the order they appear on the sub-lists screen, not
   * the order they happened to be tapped in — so the preview below reads the
   * same way as the checklist above it. Anything since deleted drops out.
   */
  const selectedSubLists = useMemo(
    () => subLists.filter(s => selectedIds.includes(s.id)),
    [selectedIds, subLists]
  );

  const totalCount = useMemo(
    () => selectedSubLists.reduce((sum, s) => sum + s.items.length, 0) + extraItems.length,
    [extraItems.length, selectedSubLists]
  );

  const toggleSubList = useCallback((subListId: string) => {
    setSelectedIds(prev =>
      prev.includes(subListId) ? prev.filter(s => s !== subListId) : [...prev, subListId]
    );
  }, []);

  const canSave = name.trim().length > 0;

  const handleSave = useCallback(() => {
    if (!canSave) return;

    const trimmedName = name.trim();
    // Saved in display order, and with ids of deleted sub-lists dropped, so a
    // preset never carries a reference that resolves to nothing.
    const subListIds = selectedSubLists.map(s => s.id);

    setPresets(prev => {
      const existing = prev.find(p => p.id === id);
      if (existing) {
        return prev.map(p =>
          p.id === id ? { ...p, name: trimmedName, emoji, subListIds, extraItems } : p
        );
      }
      // Covers both a brand new preset and the edge case of the one being
      // edited having been deleted from another screen while this was open.
      return [
        ...prev,
        {
          id: randomUUID(),
          name: trimmedName,
          emoji,
          subListIds,
          extraItems,
          createdAt: new Date().toISOString(),
        },
      ];
    });

    router.back();
  }, [canSave, emoji, extraItems, id, name, router, selectedSubLists, setPresets]);

  const handleItemSave = useCallback(
    ({ label, notes }: PackingItemResult) => {
      setExtraItems(prev => {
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

  const removeExtraItem = useCallback((itemId: string) => {
    setExtraItems(prev => prev.filter(i => i.id !== itemId));
  }, []);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title={isNew ? 'New Preset' : 'Edit Preset'}
        onBack={() => router.back()}
        right={
          <TouchableOpacity
            onPress={handleSave}
            disabled={!canSave}
            hitSlop={8}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Save preset"
            accessibilityState={{ disabled: !canSave }}
          >
            <Text style={[styles.saveText, !canSave && styles.saveTextDisabled]}>Save</Text>
          </TouchableOpacity>
        }
      />

      <KeyboardAwareScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        enableOnAndroid
        extraScrollHeight={20}
        keyboardOpeningTime={0}
      >
        <View style={styles.topSection}>
          <TouchableOpacity
            style={styles.emojiCircle}
            onPress={() => setShowEmojiPicker(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Preset emoji, currently ${emoji}. Change it.`}
          >
            <Text style={styles.emojiText}>{emoji}</Text>
          </TouchableOpacity>

          <TextInput
            style={styles.nameInput}
            value={name}
            onChangeText={setName}
            placeholder="Preset name"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="sentences"
          />
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionLabel}>Sub-lists</Text>
          <Text style={styles.sectionCount}>{selectedSubLists.length} selected</Text>
        </View>

        {subLists.length === 0 ? (
          <View style={styles.noSubLists}>
            <Text style={styles.noSubListsText}>
              No sub-lists created yet — go to Manage Sub-lists to create some
            </Text>
            <TouchableOpacity
              style={styles.noSubListsBtn}
              onPress={() => router.push('/settings/sublists')}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Go to Manage Sub-lists"
            >
              <Text style={styles.noSubListsBtnText}>Manage Sub-lists</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.rows}>
            {subLists.map(subList => (
              <SubListRow
                key={subList.id}
                subList={subList}
                selected={selectedIds.includes(subList.id)}
                onToggle={() => toggleSubList(subList.id)}
                styles={styles}
              />
            ))}
          </View>
        )}

        <View style={[styles.sectionHeader, styles.sectionHeaderSpaced]}>
          <Text style={styles.sectionLabel}>Extra Items</Text>
          <Text style={styles.sectionCount}>{extraItems.length}</Text>
        </View>

        <View style={styles.rows}>
          {extraItems.map(item => (
            <View key={item.id} style={styles.itemRow}>
              <TouchableOpacity
                style={styles.itemBody}
                onPress={() => setItemTarget({ kind: 'edit', item })}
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
                onPress={() => removeExtraItem(item.id)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.label}`}
              >
                <Text style={styles.itemDeleteText}>✕</Text>
              </TouchableOpacity>
            </View>
          ))}

          <TouchableOpacity
            style={styles.addItemBtn}
            onPress={() => setItemTarget({ kind: 'new' })}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Add an extra item"
          >
            <Text style={styles.addItemText}>+ Add Extra Item</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.sectionHeader, styles.sectionHeaderSpaced]}>
          <Text style={styles.sectionLabel}>Preview</Text>
        </View>

        <TouchableOpacity
          style={styles.previewToggle}
          onPress={() => setPreviewOpen(open => !open)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={
            `${totalCount} item${totalCount === 1 ? '' : 's'} would be added. ` +
            `${previewOpen ? 'Collapse' : 'Expand'} the preview.`
          }
          accessibilityState={{ expanded: previewOpen }}
        >
          <Text style={styles.previewCount}>
            {totalCount} item{totalCount === 1 ? '' : 's'} would be added
          </Text>
          {/* Rotating a glyph costs a transform and a measure pass; two
              characters read the same and cost neither. */}
          <Text style={styles.previewChevron}>{previewOpen ? '⌃' : '⌄'}</Text>
        </TouchableOpacity>

        {previewOpen && (
          <View style={styles.previewBody}>
            {selectedSubLists.map(subList => (
              <View key={subList.id} style={styles.previewGroup}>
                <Text style={styles.previewGroupTitle}>
                  {subList.emoji}  {subList.name}
                </Text>
                {subList.items.length === 0 ? (
                  <Text style={styles.previewEmpty}>No items on this sub-list</Text>
                ) : (
                  subList.items.map(item => (
                    <Text key={item.id} style={styles.previewItem}>• {item.label}</Text>
                  ))
                )}
              </View>
            ))}

            {extraItems.length > 0 && (
              <View style={styles.previewGroup}>
                <Text style={styles.previewGroupTitle}>✚  Extra Items</Text>
                {extraItems.map(item => (
                  <Text key={item.id} style={styles.previewItem}>• {item.label}</Text>
                ))}
              </View>
            )}

            {totalCount === 0 && (
              <Text style={styles.previewEmpty}>
                Pick a sub-list or add an extra item and it'll show up here.
              </Text>
            )}
          </View>
        )}
      </KeyboardAwareScrollView>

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

type Styles = ReturnType<typeof createStyles>;

function SubListRow({ subList, selected, onToggle, styles }: {
  subList: PackingSubList;
  selected: boolean;
  onToggle: () => void;
  styles: Styles;
}) {
  const count = subList.items.length;

  return (
    <TouchableOpacity
      style={[styles.subListRow, selected && styles.subListRowSelected]}
      onPress={onToggle}
      activeOpacity={0.7}
      accessibilityRole="checkbox"
      accessibilityLabel={`${subList.name}, ${count} item${count === 1 ? '' : 's'}`}
      accessibilityState={{ checked: selected }}
    >
      <Text style={styles.subListEmoji}>{subList.emoji}</Text>
      <View style={styles.subListText}>
        <Text style={styles.subListName} numberOfLines={1}>{subList.name}</Text>
        <Text style={styles.subListMeta}>{count} item{count === 1 ? '' : 's'}</Text>
      </View>
      <View style={[styles.checkbox, selected && styles.checkboxOn]}>
        {selected && <Text style={styles.checkboxTick}>✓</Text>}
      </View>
    </TouchableOpacity>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    saveText: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.contacts },
    saveTextDisabled: { color: colors.textMuted },
    scroll: { paddingBottom: 40 },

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

    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing.sm,
    },
    sectionHeaderSpaced: { paddingTop: spacing.xl },
    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    sectionCount: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textMuted },
    rows: { paddingHorizontal: spacing.xl, gap: spacing.sm },

    noSubLists: { paddingHorizontal: spacing.xl, gap: spacing.md },
    noSubListsText: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
    },
    noSubListsBtn: {
      alignSelf: 'flex-start',
      paddingHorizontal: spacing.lg,
      paddingVertical: 10,
      borderRadius: radius.full,
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts,
    },
    noSubListsBtnText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.contacts },

    subListRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: 12,
    },
    subListRowSelected: { backgroundColor: colors.contactsTint, borderColor: colors.contacts },
    subListEmoji: { fontSize: 20, lineHeight: 26 },
    subListText: { flex: 1, minWidth: 0 },
    subListName: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary },
    subListMeta: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 2 },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: radius.sm,
      borderWidth: 1.5,
      borderColor: colors.hairline,
      backgroundColor: colors.wash,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxOn: { backgroundColor: colors.contacts, borderColor: colors.contacts },
    // Always the dark theme's near-white: this tick sits on the filled blue
    // accent in both themes, where the light theme's near-black textPrimary
    // would be unreadable.
    checkboxTick: { fontSize: 13, lineHeight: 17, color: darkColors.textPrimary },

    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: 12,
    },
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
    },
    addItemText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.contacts },

    previewToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      marginHorizontal: spacing.xl,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: 14,
    },
    previewCount: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary },
    previewChevron: { fontSize: 14, lineHeight: 18, color: colors.textMuted },
    previewBody: {
      marginHorizontal: spacing.xl,
      marginTop: spacing.sm,
      gap: spacing.lg,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      padding: spacing.lg,
    },
    previewGroup: { gap: 4 },
    previewGroupTitle: {
      fontFamily: fonts.bodyMedium,
      fontSize: 13,
      color: colors.textSecondary,
      marginBottom: 2,
    },
    previewItem: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },
    previewEmpty: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
    },
  });
}
