import { useMemo } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, radius, spacing } from '../../theme';
import { SheetHeader, useFormStyles } from './formControls';

/**
 * The packing emojis, in the order they're offered. Deliberately a short fixed
 * set rather than a full picker — these are the categories a sub-list actually
 * gets named after, and one tap beats searching.
 */
export const PACKING_EMOJIS = [
  '🧴', '👗', '💻', '📄', '🏖️', '❄️', '💊', '🏋️', '🎒', '🍽️', '📷', '🎮', '🔌', '🧢', '👟',
] as const;

/**
 * The vault's equivalent set. Separate from PACKING_EMOJIS because a document
 * shelf gets named after paperwork, not kit — and because the five default
 * categories have to be re-creatable by hand after a rename.
 */
export const VAULT_EMOJIS = [
  '🛂', '🏥', '💳', '✈️', '📄', '🎫', '🚗', '🏨', '💉', '🎓', '🏦', '📋', '🔑', '📱', '🗂️',
] as const;

interface EmojiGridProps {
  selected: string;
  onSelect: (emoji: string) => void;
  /** Defaults to the packing set. */
  emojis?: readonly string[];
}

/**
 * The grid on its own, so a form that wants the picker inline — the vault's
 * category sheet — gets the identical cells without stacking a second modal on
 * top of the sheet it was opened from.
 */
export function EmojiGrid({ selected, onSelect, emojis = PACKING_EMOJIS }: EmojiGridProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.grid}>
      {emojis.map(emoji => (
        <TouchableOpacity
          key={emoji}
          style={[styles.cell, emoji === selected && styles.cellSelected]}
          onPress={() => onSelect(emoji)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Use the ${emoji} emoji`}
          accessibilityState={{ selected: emoji === selected }}
        >
          <Text style={styles.cellEmoji}>{emoji}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

interface EmojiPickerSheetProps {
  selected: string;
  onSelect: (emoji: string) => void;
  onClose: () => void;
  emojis?: readonly string[];
}

export function EmojiPickerSheet({ selected, onSelect, onClose, emojis }: EmojiPickerSheetProps) {
  const formStyles = useFormStyles();

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title="Choose an Emoji" onClose={onClose} />
          <EmojiGrid selected={selected} onSelect={onSelect} emojis={emojis} />
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      padding: spacing.xl,
    },
    cell: {
      width: 58,
      height: 58,
      borderRadius: radius.md,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cellSelected: { borderWidth: 1.5, borderColor: colors.contacts },
    cellEmoji: { fontSize: 26, lineHeight: 32 },
  });
}
