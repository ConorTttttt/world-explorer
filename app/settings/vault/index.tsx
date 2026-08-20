import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import DraggableFlatList from 'react-native-draggable-flatlist';
import type { RenderItemParams } from 'react-native-draggable-flatlist';
import { Ionicons } from '@expo/vector-icons';
import { randomUUID } from 'expo-crypto';
import { ScreenHeader } from '../../../components/ui/ScreenHeader';
import { VaultCategorySheet } from '../../../components/sheets/VaultCategorySheet';
import type { VaultCategoryResult } from '../../../components/sheets/VaultCategorySheet';
import {
  moveDocumentsToCategory, useEmergencyCard, useVaultCategories, useVaultDocuments,
} from '../../../hooks/useVault';
import { useVaultGate } from '../../../hooks/useVaultAuth';
import { useTheme } from '../../../hooks/useTheme';
import { VaultCategory } from '../../../shared/types';
import { ColorTokens, fonts, radius, spacing } from '../../../theme';

/** Where a deleted custom category's documents land. */
const FALLBACK_CATEGORY_ID = 'other';

/** Which category the sheet is editing — a new one, or an existing one. */
type SheetTarget = { kind: 'new' } | { kind: 'edit'; category: VaultCategory };

type Styles = ReturnType<typeof createStyles>;

/* -------------------------------------------------------------------------- */

function EmergencyBanner({ preview, onPress, styles }: {
  preview: string | null;
  onPress: () => void;
  styles: Styles;
}) {
  return (
    <TouchableOpacity
      style={styles.banner}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`Emergency Card. ${preview ?? 'Not set up yet.'}`}
    >
      <Text style={styles.bannerEmoji}>🆘</Text>
      <View style={styles.bannerText}>
        <Text style={styles.bannerTitle}>Emergency Card</Text>
        <Text style={styles.bannerPreview} numberOfLines={1}>
          {preview ?? 'Tap to set up your emergency information'}
        </Text>
      </View>
      <Text style={styles.chevron}>›</Text>
    </TouchableOpacity>
  );
}

interface CategoryRowProps {
  category: VaultCategory;
  count: number;
  isEditing: boolean;
  isActive: boolean;
  drag: () => void;
  onOpen: () => void;
  onEdit: () => void;
  onToggleHidden: () => void;
  onDelete: () => void;
  styles: Styles;
  colors: ColorTokens;
}

function CategoryRow({
  category, count, isEditing, isActive, drag,
  onOpen, onEdit, onToggleHidden, onDelete, styles, colors,
}: CategoryRowProps) {
  const countLabel = `${count} document${count === 1 ? '' : 's'}`;

  const body = (
    <>
      <Text style={styles.rowEmoji}>{category.emoji}</Text>
      <View style={styles.rowText}>
        <Text
          style={[styles.rowLabel, category.isHidden && styles.rowLabelHidden]}
          numberOfLines={1}
        >
          {category.label}
        </Text>
        <Text style={styles.rowCount}>{countLabel}</Text>
      </View>
    </>
  );

  if (!isEditing) {
    return (
      <TouchableOpacity
        style={styles.row}
        onPress={onOpen}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${category.label}, ${countLabel}`}
      >
        {body}
        <Text style={styles.chevron}>›</Text>
      </TouchableOpacity>
    );
  }

  return (
    <View
      style={[
        styles.row,
        isActive && styles.rowActive,
        category.isHidden && styles.rowHidden,
      ]}
    >
      <TouchableOpacity
        style={styles.dragHandle}
        onLongPress={drag}
        delayLongPress={120}
        disabled={isActive}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Hold to reorder ${category.label}`}
      >
        <Text style={styles.dragHandleText}>⠿</Text>
      </TouchableOpacity>

      {body}

      <View style={styles.rowActions}>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={onToggleHidden}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={
            category.isHidden ? `Show ${category.label}` : `Hide ${category.label}`
          }
        >
          <Ionicons
            name={category.isHidden ? 'eye-off-outline' : 'eye-outline'}
            size={18}
            color={colors.textSecondary}
          />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.iconBtn}
          onPress={onEdit}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Rename ${category.label}`}
        >
          <Ionicons name="pencil-outline" size={18} color={colors.textSecondary} />
        </TouchableOpacity>

        {/* Defaults are hideable and renameable but never deletable — documents
            point at a category by id, and 'other' has to survive as the place
            a deleted custom category's documents can go. */}
        {!category.isDefault && (
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={onDelete}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Delete ${category.label}`}
          >
            <Ionicons name="trash-outline" size={18} color={colors.danger} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */

export default function VaultScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  const gate = useVaultGate();
  const [categories, setCategories, categoriesLoaded] = useVaultCategories();
  const [documents] = useVaultDocuments();
  const [card] = useEmergencyCard();

  const [isEditing, setIsEditing] = useState(false);
  const [sheetTarget, setSheetTarget] = useState<SheetTarget | null>(null);

  // A failed or cancelled prompt leaves nothing to show, so the screen pops
  // itself. In an effect rather than inline: navigating during render is an
  // error, and the gate can resolve to 'denied' on its very first paint.
  useEffect(() => {
    if (gate === 'denied') router.back();
  }, [gate, router]);

  /** Stored order is the source of truth; sortOrder is what the drag rewrites. */
  const sorted = useMemo(
    () => [...categories].sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );

  // Hidden shelves only surface in edit mode, which is the only place they can
  // be brought back.
  const visible = useMemo(
    () => (isEditing ? sorted : sorted.filter(c => !c.isHidden)),
    [isEditing, sorted]
  );

  /** Archived documents are excluded — they're out of the normal lists. */
  const countsByCategory = useMemo(() => {
    const counts = new Map<string, number>();
    documents.forEach(doc => {
      if (doc.isArchived) return;
      counts.set(doc.categoryId, (counts.get(doc.categoryId) ?? 0) + 1);
    });
    return counts;
  }, [documents]);

  const emergencyPreview = useMemo(() => {
    const parts = [card.bloodType.trim(), card.emergencyContactName.trim()].filter(Boolean);
    return parts.length > 0 ? parts.join(' · ') : null;
  }, [card]);

  const openCategory = useCallback(
    (id: string) => router.push({ pathname: '/settings/vault/category/[id]', params: { id } }),
    [router]
  );

  const openEmergencyCard = useCallback(
    () => router.push('/settings/vault/emergency'),
    [router]
  );

  const toggleHidden = useCallback(
    (id: string) => {
      setCategories(prev => prev.map(c => (c.id === id ? { ...c, isHidden: !c.isHidden } : c)));
    },
    [setCategories]
  );

  const handleDragEnd = useCallback(
    (data: VaultCategory[]) => {
      // The dragged list is every category (edit mode shows hidden ones too),
      // so position in `data` is the new sortOrder outright.
      const order = new Map(data.map((c, index) => [c.id, index]));
      setCategories(prev =>
        prev.map(c => (order.has(c.id) ? { ...c, sortOrder: order.get(c.id)! } : c))
      );
    },
    [setCategories]
  );

  const confirmDelete = useCallback(
    (category: VaultCategory) => {
      const count = countsByCategory.get(category.id) ?? 0;
      Alert.alert(
        `Delete ${category.label}?`,
        count > 0
          ? `Its ${count} document${count === 1 ? '' : 's'} will move to Other.`
          : 'This category has no documents.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              // Documents first: if this fails the category is still there to
              // try again from, whereas the other order would strand them.
              moveDocumentsToCategory(category.id, FALLBACK_CATEGORY_ID)
                .then(() => setCategories(prev => prev.filter(c => c.id !== category.id)))
                .catch(() =>
                  Alert.alert('Could not delete', 'Its documents could not be moved. Try again.')
                );
            },
          },
        ]
      );
    },
    [countsByCategory, setCategories]
  );

  const handleSheetSave = useCallback(
    ({ label, emoji }: VaultCategoryResult) => {
      setCategories(prev => {
        if (sheetTarget?.kind === 'edit') {
          const id = sheetTarget.category.id;
          return prev.map(c => (c.id === id ? { ...c, label, emoji } : c));
        }
        return [
          ...prev,
          {
            id: randomUUID(),
            label,
            emoji,
            isDefault: false,
            isHidden: false,
            // Onto the end, wherever the existing rows currently sit.
            sortOrder: prev.reduce((max, c) => Math.max(max, c.sortOrder), -1) + 1,
          },
        ];
      });
      setSheetTarget(null);
    },
    [setCategories, sheetTarget]
  );

  const renderItem = useCallback(
    ({ item, drag, isActive }: RenderItemParams<VaultCategory>) => (
      <CategoryRow
        category={item}
        count={countsByCategory.get(item.id) ?? 0}
        isEditing={isEditing}
        isActive={isActive}
        drag={drag}
        onOpen={() => openCategory(item.id)}
        onEdit={() => setSheetTarget({ kind: 'edit', category: item })}
        onToggleHidden={() => toggleHidden(item.id)}
        onDelete={() => confirmDelete(item)}
        styles={styles}
        colors={colors}
      />
    ),
    [colors, confirmDelete, countsByCategory, isEditing, openCategory, styles, toggleHidden]
  );

  // Nothing renders behind the prompt, so a scan can't be read off the screen
  // by dismissing it.
  if (gate !== 'unlocked') {
    return (
      <SafeAreaView style={[styles.container, styles.gateWrap]} edges={['top']}>
        <ActivityIndicator color={colors.textMuted} />
        <Text style={styles.gateText}>
          {gate === 'denied' ? 'Locked' : 'Unlocking your vault…'}
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="Document Vault"
        onBack={() => router.back()}
        right={
          <TouchableOpacity
            onPress={() => setIsEditing(v => !v)}
            hitSlop={8}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={isEditing ? 'Finish editing categories' : 'Edit categories'}
          >
            <Text style={styles.editText}>{isEditing ? 'Done' : 'Edit'}</Text>
          </TouchableOpacity>
        }
      />

      {/* Pinned above the list rather than as a header inside it: the card is
          neither reorderable nor hideable, and the drag list has to own the
          vertical gesture. */}
      <View style={styles.bannerWrap}>
        <EmergencyBanner
          preview={emergencyPreview}
          onPress={openEmergencyCard}
          styles={styles}
        />

        <TouchableOpacity
          style={styles.settingsRow}
          onPress={() => router.push('/settings/vault/thresholds')}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Expiry warning settings"
        >
          <Text style={styles.settingsLabel}>⏰ Expiry Warning Settings</Text>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>
      </View>

      <DraggableFlatList
        data={visible}
        keyExtractor={c => c.id}
        renderItem={renderItem}
        onDragEnd={({ data }) => handleDragEnd(data)}
        // A drag only starts when a row calls drag(), and only the edit-mode
        // handle does — outside edit mode the list is plain and unshuffleable.
        activationDistance={12}
        containerStyle={styles.listContainer}
        // Enough tail padding that the floating card button never comes to rest
        // on top of the last row.
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 96 }]}
        ListEmptyComponent={
          // Nothing until the first read lands, or the empty state flashes up
          // before the seeded categories arrive.
          categoriesLoaded ? (
            <Text style={styles.emptyText}>
              No categories yet. Add one to start filing documents.
            </Text>
          ) : null
        }
        // An element rather than a component, so it isn't remounted on every
        // reorder.
        ListFooterComponent={
          isEditing ? (
            <TouchableOpacity
              style={styles.addBtn}
              onPress={() => setSheetTarget({ kind: 'new' })}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Add a category"
            >
              <Text style={styles.addBtnText}>+ New Category</Text>
            </TouchableOpacity>
          ) : null
        }
      />

      {/* On the screen rather than in the list: whatever is scrolled into view,
          and however long the category list grows, the card stays one tap
          away — which is the whole point of having one. */}
      <TouchableOpacity
        style={[styles.fab, { bottom: insets.bottom + spacing.xl }]}
        onPress={openEmergencyCard}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Open your emergency card"
      >
        <Text style={styles.fabText}>🆘</Text>
      </TouchableOpacity>

      {!!sheetTarget && (
        <VaultCategorySheet
          category={sheetTarget.kind === 'edit' ? sheetTarget.category : null}
          onSave={handleSheetSave}
          onClose={() => setSheetTarget(null)}
        />
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    gateWrap: { alignItems: 'center', justifyContent: 'center', gap: spacing.md },
    gateText: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },

    editText: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.contacts },

    bannerWrap: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      paddingVertical: 14,
    },
    // Android clips tall glyphs without an explicit lineHeight.
    bannerEmoji: { fontSize: 26, lineHeight: 32 },
    bannerText: { flex: 1, minWidth: 0 },
    bannerTitle: { fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary },
    bannerPreview: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 2,
    },

    settingsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      paddingVertical: 14,
      marginTop: spacing.sm,
    },
    settingsLabel: {
      flex: 1,
      minWidth: 0,
      fontFamily: fonts.headingMedium,
      fontSize: 15,
      color: colors.textPrimary,
    },

    listContainer: { flex: 1 },
    listContent: { padding: spacing.xl },
    emptyText: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      paddingVertical: spacing.md,
    },

    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      paddingVertical: 14,
      marginBottom: spacing.sm,
    },
    // The dragged copy floats over the rest of the list, so it needs a fill
    // that isn't see-through.
    rowActive: { backgroundColor: colors.modalBg, borderColor: colors.contacts },
    rowHidden: { opacity: 0.5 },
    rowEmoji: { fontSize: 22, lineHeight: 28 },
    rowText: { flex: 1, minWidth: 0 },
    rowLabel: { fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary },
    rowLabelHidden: { textDecorationLine: 'line-through' },
    rowCount: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 2 },
    rowActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    iconBtn: { padding: 4 },
    dragHandle: { paddingHorizontal: 2, paddingVertical: 4, marginLeft: -spacing.sm },
    dragHandleText: { fontSize: 16, lineHeight: 20, color: colors.textMuted },
    chevron: { fontSize: 18, lineHeight: 20, color: colors.textMuted },

    addBtn: {
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.contacts,
      borderRadius: radius.md,
      paddingVertical: 14,
      alignItems: 'center',
      marginTop: spacing.xs,
    },
    addBtnText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.contacts },

    // `bottom` is set inline from the safe-area inset — this screen only takes
    // the top edge, so nothing else keeps the button clear of the nav bar.
    fab: {
      position: 'absolute',
      right: spacing.xl,
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.danger,
      alignItems: 'center',
      justifyContent: 'center',
      // Elevation on Android, shadow on iOS — without it the button melts into
      // whatever card happens to be behind it.
      elevation: 6,
      shadowColor: '#000',
      shadowOpacity: 0.3,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
    },
    // Android clips tall glyphs without an explicit lineHeight.
    fabText: { fontSize: 26, lineHeight: 32 },
  });
}
