import { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, TouchableOpacity,
  KeyboardAvoidingView, Platform, ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../hooks/useTheme';
import { VaultCategory } from '../../shared/types';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { GradientButton } from '../ui/GradientButton';
import { EmojiGrid, VAULT_EMOJIS } from './EmojiPickerSheet';
import { Field, SheetHeader, useFormStyles } from './formControls';

export interface VaultCategoryResult {
  label: string;
  emoji: string;
}

interface VaultCategorySheetProps {
  /** The category being renamed, or null to create one. */
  category: VaultCategory | null;
  onSave: (result: VaultCategoryResult) => void;
  onClose: () => void;
}

const DEFAULT_EMOJI = '📄';

/**
 * Rename a shelf and change its emoji, or name a new one. The emoji grid is
 * inline rather than behind its own picker sheet — the sheet is small enough
 * that both fit, and stacking a second modal on Android is worth avoiding.
 */
export function VaultCategorySheet({ category, onSave, onClose }: VaultCategorySheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const [label, setLabel] = useState(category?.label ?? '');
  const [emoji, setEmoji] = useState(category?.emoji ?? DEFAULT_EMOJI);

  const canSave = label.trim().length > 0;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <KeyboardAvoidingView
        style={formStyles.sheetWrap}
        pointerEvents="box-none"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title={category ? 'Edit Category' : 'New Category'} onClose={onClose} />

          <ScrollView
            style={formStyles.body}
            contentContainerStyle={formStyles.bodyContent}
            keyboardShouldPersistTaps="handled"
          >
            <Field
              label="Name"
              value={label}
              onChangeText={setLabel}
              placeholder="e.g. Visas"
              autoCapitalize="sentences"
            />

            <Text style={formStyles.sectionLabel}>Emoji</Text>
            <View style={styles.gridWrap}>
              <EmojiGrid selected={emoji} onSelect={setEmoji} emojis={VAULT_EMOJIS} />
            </View>
          </ScrollView>

          <View style={[formStyles.footer, styles.footerRow]}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onClose}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>

            <GradientButton
              title="Save"
              onPress={() => onSave({ label: label.trim(), emoji })}
              disabled={!canSave}
              style={styles.saveBtn}
              textStyle={styles.saveBtnText}
            />
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    // EmojiGrid brings its own padding, meant for a full-width sheet; pulling
    // it back keeps the cells aligned with the name field above.
    gridWrap: { marginHorizontal: -spacing.xl, marginTop: -spacing.sm },

    footerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    cancelBtn: {
      paddingHorizontal: spacing.xl,
      paddingVertical: 13,
      borderRadius: radius.full,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
    },
    cancelBtnText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textSecondary },
    // GradientButton wraps its gradient in a plain TouchableOpacity, so the
    // width has to come from the gradient's own style, not a wrapper.
    saveBtn: { paddingHorizontal: 48, paddingVertical: 13 },
    saveBtnText: { fontSize: 14 },
  });
}
