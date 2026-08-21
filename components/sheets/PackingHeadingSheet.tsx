import { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, TouchableOpacity,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../hooks/useTheme';
import { PackingHeading } from '../../shared/types';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { GradientButton } from '../ui/GradientButton';
import { Field, FormScrollView, SheetHeader, useFormStyles } from './formControls';

interface PackingHeadingSheetProps {
  /** The heading being renamed, or null to start a new one. */
  heading: PackingHeading | null;
  onSave: (label: string) => void;
  onClose: () => void;
}

/** Name a new heading, or rename an existing one — nothing else to it. */
export function PackingHeadingSheet({ heading, onSave, onClose }: PackingHeadingSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const [label, setLabel] = useState(heading?.label ?? '');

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
          <SheetHeader title={heading ? 'Rename Heading' : 'New Heading'} onClose={onClose} />

          <FormScrollView
            style={formStyles.body}
            contentContainerStyle={formStyles.bodyContent}
          >
            <Field
              label="Name"
              value={label}
              onChangeText={setLabel}
              placeholder="e.g. Electronics"
              autoCapitalize="sentences"
            />
          </FormScrollView>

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
              onPress={() => onSave(label.trim())}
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
    saveBtn: { paddingHorizontal: 48, paddingVertical: 13 },
    saveBtnText: { fontSize: 14 },
  });
}
