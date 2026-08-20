import { useCallback, useMemo, useRef } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import DraggableFlatList from 'react-native-draggable-flatlist';
import type { RenderItemParams } from 'react-native-draggable-flatlist';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { ScreenHeader } from '../../../../components/ui/ScreenHeader';
import { EmptyState } from '../../../../components/ui/EmptyState';
import {
  deleteDocument, reorderDocuments, useVaultCategories, useVaultDocuments, useVaultSettings,
} from '../../../../hooks/useVault';
import { useTheme } from '../../../../hooks/useTheme';
import { VaultCategory, VaultDocument, VaultSettings } from '../../../../shared/types';
import {
  expiryColorKey, expiryInfo, fileCountLabel, resolveThreshold, sortDocuments,
} from '../../../../shared/utils/vault';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../../../theme';

type Styles = ReturnType<typeof createStyles>;

/* -------------------------------------------------------------------------- */

interface DocumentCardProps {
  document: VaultDocument;
  /** Needed whole rather than as a resolved threshold: the document's own
      override is part of the answer, and only resolveThreshold knows the order. */
  settings: VaultSettings;
  categoryEmoji: string;
  onOpen: () => void;
  /** Gets a closer so a cancelled delete springs the row shut again. */
  onDelete: (close: () => void) => void;
  drag: () => void;
  isActive: boolean;
  styles: Styles;
  colors: ColorTokens;
}

function DocumentCard({
  document, settings, categoryEmoji, onOpen, onDelete, drag, isActive, styles, colors,
}: DocumentCardProps) {
  const swipeRef = useRef<SwipeableMethods | null>(null);

  const expiry = expiryInfo(document.expiryDate, resolveThreshold(document, settings));
  const fileCount = fileCountLabel(document);

  const renderRightActions = useCallback(
    () => (
      <TouchableOpacity
        style={styles.deleteAction}
        onPress={() => onDelete(() => swipeRef.current?.close())}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`Delete ${document.title}`}
      >
        <Text style={styles.deleteActionText}>Delete</Text>
      </TouchableOpacity>
    ),
    [document.title, onDelete, styles]
  );

  return (
    // The wrapper clips the delete action to the card's rounded corners; it
    // renders as an absolute fill *behind* the card, so the card needs an
    // opaque base of its own or the red glows through the glass at rest.
    <View style={styles.cardWrap}>
      <ReanimatedSwipeable
        ref={swipeRef}
        friction={2}
        rightThreshold={40}
        overshootRight={false}
        renderRightActions={renderRightActions}
      >
        <View style={styles.cardBase}>
          <TouchableOpacity
            style={[styles.card, isActive && styles.cardActive]}
            onPress={onOpen}
            onLongPress={drag}
            delayLongPress={250}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={
              `${document.title}. ${expiry?.label ?? ''} ${fileCount ?? ''}`.trim()
            }
          >
            <View style={styles.emojiCircle}>
              <Text style={styles.emojiCircleText}>{categoryEmoji}</Text>
            </View>

            <View style={styles.cardText}>
              <Text style={styles.cardTitle} numberOfLines={1}>{document.title}</Text>

              {!!expiry && (
                <Text
                  style={[styles.cardExpiry, { color: colors[expiryColorKey(expiry.status)] }]}
                  numberOfLines={1}
                >
                  {expiry.label}
                </Text>
              )}

              {!!document.emergencyNumber && (
                <View style={styles.phonePill}>
                  <Text style={styles.phonePillText} numberOfLines={1}>
                    📞 {document.emergencyNumber}
                  </Text>
                </View>
              )}

              {!!fileCount && <Text style={styles.cardFiles}>{fileCount}</Text>}
            </View>

            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
        </View>
      </ReanimatedSwipeable>
    </View>
  );
}

/* -------------------------------------------------------------------------- */

export default function VaultCategoryScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { id } = useLocalSearchParams<{ id: string }>();
  const [categories] = useVaultCategories();
  const [documents, documentsLoaded] = useVaultDocuments();
  const [settings] = useVaultSettings();

  const category: VaultCategory | undefined = categories.find(c => c.id === id);

  /** This category's live documents, in display order. Archived ones are out. */
  const rows = useMemo(
    () => sortDocuments(documents.filter(d => d.categoryId === id && !d.isArchived)),
    [documents, id]
  );

  const openDocument = useCallback(
    (documentId: string) =>
      router.push({ pathname: '/settings/vault/document/[id]', params: { id: documentId } }),
    [router]
  );

  const addDocument = useCallback(
    () =>
      router.push({
        pathname: '/settings/vault/document/edit',
        // The new document needs to know which shelf it's being filed on —
        // there's no saved record to read it back off yet.
        params: { categoryId: id },
      }),
    [id, router]
  );

  const confirmDelete = useCallback(
    (document: VaultDocument, close: () => void) => {
      Alert.alert(
        `Delete ${document.title}?`,
        'This cannot be undone.',
        [
          { text: 'Cancel', style: 'cancel', onPress: close },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              deleteDocument(document.id).catch(() => {
                close();
                Alert.alert('Could not delete', 'Something went wrong. Try again.');
              });
            },
          },
        ],
        // Android dismisses on back press without running any button handler,
        // which would otherwise leave the row stuck open.
        { onDismiss: close }
      );
    },
    []
  );

  const handleDragEnd = useCallback((data: VaultDocument[]) => {
    reorderDocuments(data.map(d => d.id)).catch(console.error);
  }, []);

  const renderItem = useCallback(
    ({ item, drag, isActive }: RenderItemParams<VaultDocument>) => (
      <DocumentCard
        document={item}
        settings={settings}
        categoryEmoji={category?.emoji ?? '📄'}
        onOpen={() => openDocument(item.id)}
        onDelete={close => confirmDelete(item, close)}
        drag={drag}
        isActive={isActive}
        styles={styles}
        colors={colors}
      />
    ),
    [category?.emoji, colors, confirmDelete, openDocument, settings, styles]
  );

  const title = category ? `${category.emoji} ${category.label}` : 'Category';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title={title}
        onBack={() => router.back()}
        right={
          <TouchableOpacity
            style={styles.addBtn}
            onPress={addDocument}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Add a document"
          >
            <Text style={styles.addBtnText}>+</Text>
          </TouchableOpacity>
        }
      />

      <DraggableFlatList
        data={rows}
        keyExtractor={d => d.id}
        renderItem={renderItem}
        onDragEnd={({ data }) => handleDragEnd(data)}
        activationDistance={12}
        containerStyle={styles.listContainer}
        contentContainerStyle={[styles.listContent, rows.length === 0 && styles.listEmpty]}
        ListEmptyComponent={
          // Nothing until the first read lands, or the empty state flashes up
          // on every visit before the saved documents arrive.
          documentsLoaded ? (
            <EmptyState
              emoji={category?.emoji ?? '📄'}
              title={category?.label ?? 'Category'}
              body="No documents yet — tap + to add your first"
            />
          ) : null
        }
      />
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },

    addBtn: {
      width: 34,
      height: 34,
      borderRadius: radius.md,
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addBtnText: {
      width: 34,
      fontFamily: fonts.bodyMedium,
      fontSize: 20,
      lineHeight: 34,
      color: colors.contacts,
      textAlign: 'center',
      textAlignVertical: 'center',
      includeFontPadding: false,
    },

    listContainer: { flex: 1 },
    listContent: { padding: spacing.xl, paddingBottom: 40 },
    listEmpty: { flexGrow: 1 },

    cardWrap: { borderRadius: radius.lg, overflow: 'hidden', marginBottom: spacing.sm },
    cardBase: { borderRadius: radius.lg, backgroundColor: colors.bg },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      paddingVertical: 14,
    },
    // The dragged copy floats over the rest of the list, so it needs a fill
    // that isn't see-through.
    cardActive: { backgroundColor: colors.modalBg, borderColor: colors.contacts },

    emojiCircle: {
      width: 36,
      height: 36,
      borderRadius: radius.full,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // Android clips tall glyphs without an explicit lineHeight.
    emojiCircleText: { fontSize: 18, lineHeight: 22 },

    cardText: { flex: 1, minWidth: 0, gap: 3 },
    cardTitle: { fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary },
    cardExpiry: { fontFamily: fonts.body, fontSize: 12 },
    cardFiles: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted },

    phonePill: {
      alignSelf: 'flex-start',
      backgroundColor: colors.visitedTint,
      borderRadius: radius.full,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
    },
    phonePillText: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.visited },

    chevron: { fontSize: 18, lineHeight: 20, color: colors.textMuted },

    deleteAction: {
      width: 88,
      backgroundColor: colors.danger,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // Always the dark theme's near-white: this label sits on a red fill in both
    // themes, where the light theme's near-black textPrimary is unreadable.
    deleteActionText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: darkColors.textPrimary },
  });
}
