import { useCallback, useMemo, useRef } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { ScreenHeader } from '../../../components/ui/ScreenHeader';
import { EmptyState } from '../../../components/ui/EmptyState';
import { usePackingSubLists } from '../../../hooks/usePacking';
import { useTheme } from '../../../hooks/useTheme';
import { PackingSubList } from '../../../shared/types';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../../theme';

type Styles = ReturnType<typeof createStyles>;

function SubListCard({ subList, onOpen, onDelete, styles }: {
  subList: PackingSubList;
  onOpen: () => void;
  /** Gets a closer so a cancelled delete springs the row shut again. */
  onDelete: (close: () => void) => void;
  styles: Styles;
}) {
  const swipeRef = useRef<SwipeableMethods | null>(null);
  const count = subList.items.length;

  const renderRightActions = useCallback(
    () => (
      <TouchableOpacity
        style={styles.deleteAction}
        onPress={() => onDelete(() => swipeRef.current?.close())}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`Delete ${subList.name}`}
      >
        <Text style={styles.deleteActionText}>Delete</Text>
      </TouchableOpacity>
    ),
    [onDelete, styles, subList.name]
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
            style={styles.card}
            onPress={onOpen}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${subList.name}, ${count} item${count === 1 ? '' : 's'}. Edit.`}
          >
            <Text style={styles.cardEmoji}>{subList.emoji}</Text>
            <View style={styles.cardText}>
              <Text style={styles.cardName} numberOfLines={1}>{subList.name}</Text>
              <Text style={styles.cardMeta}>{count} item{count === 1 ? '' : 's'}</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
        </View>
      </ReanimatedSwipeable>
    </View>
  );
}

export default function SubListsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [subLists, setSubLists, isLoaded] = usePackingSubLists();

  const openSubList = useCallback(
    (id: string) => router.push({ pathname: '/settings/sublists/[id]', params: { id } }),
    [router]
  );

  const confirmDelete = useCallback(
    (subList: PackingSubList, close: () => void) => {
      Alert.alert(
        `Delete ${subList.name}?`,
        "This won't affect existing trip packing lists.",
        [
          { text: 'Cancel', style: 'cancel', onPress: close },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => setSubLists(prev => prev.filter(s => s.id !== subList.id)),
          },
        ],
        // Android dismisses on back press without running any button handler,
        // which would otherwise leave the row stuck open.
        { onDismiss: close }
      );
    },
    [setSubLists]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="Sub-lists"
        onBack={() => router.back()}
        right={
          <TouchableOpacity
            style={styles.newBtn}
            onPress={() => openSubList('new')}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Create a new sub-list"
          >
            <Text style={styles.newBtnText}>+ New</Text>
          </TouchableOpacity>
        }
      />

      <FlatList
        data={subLists}
        keyExtractor={s => s.id}
        contentContainerStyle={[styles.list, subLists.length === 0 && styles.listEmpty]}
        renderItem={({ item }) => (
          <SubListCard
            subList={item}
            onOpen={() => openSubList(item.id)}
            onDelete={close => confirmDelete(item, close)}
            styles={styles}
          />
        )}
        // Nothing until the first read lands, or the empty state flashes up on
        // every visit before the saved lists arrive.
        ListEmptyComponent={
          isLoaded ? (
            <EmptyState
              emoji="📦"
              title="No sub-lists yet"
              body="Create your first sub-list to quickly add groups of items to any packing list"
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
    newBtn: {
      paddingHorizontal: spacing.md,
      paddingVertical: 7,
      borderRadius: radius.full,
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts,
    },
    newBtnText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.contacts },
    list: { padding: spacing.xl, gap: spacing.sm, paddingBottom: 40 },
    listEmpty: { flexGrow: 1 },
    cardWrap: { borderRadius: radius.lg, overflow: 'hidden' },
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
    cardEmoji: { fontSize: 24, lineHeight: 30 },
    cardText: { flex: 1, minWidth: 0 },
    cardName: { fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary },
    cardMeta: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 2 },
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
