import { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useTheme } from '../../hooks/useTheme';
import { PackingPreset, PackingSubList } from '../../shared/types';
import { previewPresetLabels } from '../../shared/utils/packing';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { GorhomSheet, GorhomSheetHeader } from './GorhomSheet';

/** How many item names the card names before trailing off. */
const PREVIEW_COUNT = 5;

interface PresetPickerSheetProps {
  presets: PackingPreset[];
  /** Needed to resolve each preset's sub-list ids into names and items. */
  subLists: PackingSubList[];
  onPick: (preset: PackingPreset) => void;
  onClose: () => void;
}

/** Pick a saved preset to build (or top up) a trip's packing list from. */
export function PresetPickerSheet({
  presets, subLists, onPick, onClose,
}: PresetPickerSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <GorhomSheet snapPoints={['55%', '88%']} onClose={onClose}>
      <GorhomSheetHeader title="Use a Preset" onClose={onClose} />

      <BottomSheetScrollView contentContainerStyle={styles.content}>
        {presets.length === 0 ? (
          <Text style={styles.empty}>
            No presets yet. Build one under Settings → Manage Preset Lists and it'll
            show up here.
          </Text>
        ) : (
          presets.map(preset => {
            const names = preset.subListIds
              .map(id => subLists.find(s => s.id === id)?.name)
              .filter((name): name is string => !!name);

            const labels = previewPresetLabels(preset, subLists);
            const shown = labels.slice(0, PREVIEW_COUNT);
            const overflow = labels.length - shown.length;

            return (
              <TouchableOpacity
                key={preset.id}
                style={styles.card}
                onPress={() => onPick(preset)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={
                  `${preset.name}, ${labels.length} item${labels.length === 1 ? '' : 's'}`
                }
              >
                <View style={styles.cardTop}>
                  <Text style={styles.cardEmoji}>{preset.emoji}</Text>
                  <View style={styles.cardText}>
                    <Text style={styles.cardName} numberOfLines={1}>{preset.name}</Text>
                    <Text style={styles.cardMeta} numberOfLines={1}>
                      {names.length > 0 ? names.join(' · ') : 'Extra items only'}
                    </Text>
                  </View>
                </View>

                {labels.length > 0 && (
                  <Text style={styles.preview} numberOfLines={2}>
                    {shown.join(', ')}
                    {overflow > 0 ? ` and ${overflow} more` : ''}
                  </Text>
                )}
              </TouchableOpacity>
            );
          })
        )}
      </BottomSheetScrollView>
    </GorhomSheet>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    content: { padding: spacing.xl, gap: spacing.sm, paddingBottom: 40 },
    empty: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
    },
    card: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      padding: spacing.lg,
    },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    cardEmoji: { fontSize: 24, lineHeight: 30 },
    cardText: { flex: 1, minWidth: 0 },
    cardName: { fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary },
    cardMeta: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 2 },
    preview: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textMuted,
      marginTop: 10,
      paddingTop: 10,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
    },
  });
}
