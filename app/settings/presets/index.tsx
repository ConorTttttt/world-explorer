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
import { usePackingPresets, usePackingSubLists } from '../../../hooks/usePacking';
import { useTheme } from '../../../hooks/useTheme';
import { PackingPreset, PackingSubList } from '../../../shared/types';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../../theme';

type Styles = ReturnType<typeof createStyles>;

/**
 * The line under the preset name: the sub-lists it pulls in, as their names.
 * Ids whose sub-list has since been deleted are skipped rather than shown as a
 * gap, and a preset that is nothing but one-off items still gets something to
 * say for itself.
 */
function describe(preset: PackingPreset, byId: Map<string, PackingSubList>): string {
  const names = preset.subListIds
    .map(id => byId.get(id)?.name)
    .filter((name): name is string => !!name);

  if (names.length > 0) return names.join(' · ');

  const extras = preset.extraItems.length;
  if (extras > 0) return `${extras} extra item${extras === 1 ? '' : 's'}`;
  return 'Nothing added yet';
}

function PresetCard({ preset, summary, onOpen, onDelete, styles }: {
  preset: PackingPreset;
  summary: string;
  onOpen: () => void;
  /** Gets a closer so a cancelled delete springs the row shut again. */
  onDelete: (close: () => void) => void;
  styles: Styles;
}) {
  const swipeRef = useRef<SwipeableMethods | null>(null);

  const renderRightActions = useCallback(
    () => (
      <TouchableOpacity
        style={styles.deleteAction}
        onPress={() => onDelete(() => swipeRef.current?.close())}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`Delete ${preset.name}`}
      >
        <Text style={styles.deleteActionText}>Delete</Text>
      </TouchableOpacity>
    ),
    [onDelete, preset.name, styles]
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
            accessibilityLabel={`${preset.name}. ${summary}. Edit.`}
          >
            <Text style={styles.cardEmoji}>{preset.emoji}</Text>
            <View style={styles.cardText}>
              <Text style={styles.cardName} numberOfLines={1}>{preset.name}</Text>
              <Text style={styles.cardMeta} numberOfLines={1}>{summary}</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
        </View>
      </ReanimatedSwipeable>
    </View>
  );
}

export default function PresetListsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [presets, setPresets, isLoaded] = usePackingPresets();
  const [subLists] = usePackingSubLists();

  // Built once per change rather than scanning the sub-lists for every card.
  const subListsById = useMemo(
    () => new Map(subLists.map(s => [s.id, s])),
    [subLists]
  );

  const openPreset = useCallback(
    (id: string) => router.push({ pathname: '/settings/presets/[id]', params: { id } }),
    [router]
  );

  const confirmDelete = useCallback(
    (preset: PackingPreset, close: () => void) => {
      Alert.alert(
        `Delete ${preset.name}?`,
        "This won't affect existing trip packing lists.",
        [
          { text: 'Cancel', style: 'cancel', onPress: close },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => setPresets(prev => prev.filter(p => p.id !== preset.id)),
          },
        ],
        // Android dismisses on back press without running any button handler,
        // which would otherwise leave the row stuck open.
        { onDismiss: close }
      );
    },
    [setPresets]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="Preset Lists"
        onBack={() => router.back()}
        right={
          <TouchableOpacity
            style={styles.newBtn}
            onPress={() => openPreset('new')}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Create a new preset"
          >
            <Text style={styles.newBtnText}>+ New</Text>
          </TouchableOpacity>
        }
      />

      <FlatList
        data={presets}
        keyExtractor={p => p.id}
        contentContainerStyle={[styles.list, presets.length === 0 && styles.listEmpty]}
        renderItem={({ item }) => (
          <PresetCard
            preset={item}
            summary={describe(item, subListsById)}
            onOpen={() => openPreset(item.id)}
            onDelete={close => confirmDelete(item, close)}
            styles={styles}
          />
        )}
        // Nothing until the first read lands, or the empty state flashes up on
        // every visit before the saved presets arrive.
        ListEmptyComponent={
          isLoaded ? (
            <EmptyState
              emoji="📋"
              title="No presets yet"
              body="Create a preset to quickly build a packing list from your saved sub-lists"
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
