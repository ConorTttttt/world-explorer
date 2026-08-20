import { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, TouchableOpacity,
  KeyboardAvoidingView, Platform, ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { GradientButton } from '../ui/GradientButton';
import { Field, SheetHeader, useFormStyles } from './formControls';

/**
 * Structural on purpose: both a PackingSubListItem and a TripPackingItem
 * satisfy it, so one sheet edits lines on either kind of list.
 */
export interface PackingItemDraft {
  label: string;
  notes?: string;
  quantity?: number;
}

export interface PackingItemResult {
  label: string;
  /** Trimmed, and empty when the user left it blank. */
  notes: string;
  /** Always at least 1; stays 1 when the sheet isn't showing the stepper. */
  quantity: number;
}

interface PackingItemSheetProps {
  /** The line being edited, or null to add a new one. */
  item: PackingItemDraft | null;
  /** Trip lines carry a quantity; reusable sub-list lines don't. */
  showQuantity?: boolean;
  onSave: (result: PackingItemResult) => void;
  onClose: () => void;
}

const MAX_QUANTITY = 99;

/** Add / edit one packing line: a label, optional notes, optional quantity. */
export function PackingItemSheet({
  item, showQuantity, onSave, onClose,
}: PackingItemSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const [label, setLabel] = useState(item?.label ?? '');
  const [notes, setNotes] = useState(item?.notes ?? '');
  const [quantity, setQuantity] = useState(item?.quantity ?? 1);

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
          <SheetHeader title={item ? 'Edit Item' : 'Add Item'} onClose={onClose} />

          <ScrollView
            style={formStyles.body}
            contentContainerStyle={formStyles.bodyContent}
            keyboardShouldPersistTaps="handled"
          >
            <Field
              label="Item"
              value={label}
              onChangeText={setLabel}
              placeholder="e.g. Toothbrush"
              autoCapitalize="sentences"
            />
            <Field
              label="Notes (optional)"
              value={notes}
              onChangeText={setNotes}
              placeholder="e.g. Travel size, remember adapter"
              autoCapitalize="sentences"
              multiline
            />

            {showQuantity && (
              <View style={formStyles.field}>
                <Text style={formStyles.fieldLabel}>How many</Text>
                <View style={styles.stepper}>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => setQuantity(q => Math.max(1, q - 1))}
                    disabled={quantity <= 1}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel="One fewer"
                  >
                    <Text
                      style={[styles.stepperBtnText, quantity <= 1 && styles.stepperBtnDisabled]}
                    >
                      −
                    </Text>
                  </TouchableOpacity>

                  <Text style={styles.stepperValue}>{quantity}</Text>

                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => setQuantity(q => Math.min(MAX_QUANTITY, q + 1))}
                    disabled={quantity >= MAX_QUANTITY}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel="One more"
                  >
                    <Text
                      style={[
                        styles.stepperBtnText,
                        quantity >= MAX_QUANTITY && styles.stepperBtnDisabled,
                      ]}
                    >
                      +
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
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
              onPress={() =>
                onSave({
                  label: label.trim(),
                  notes: notes.trim(),
                  quantity: showQuantity ? quantity : 1,
                })
              }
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
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: spacing.sm,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      padding: 4,
    },
    stepperBtn: {
      width: 38,
      height: 34,
      borderRadius: radius.sm,
      backgroundColor: colors.glassLight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepperBtnText: { fontFamily: fonts.bodyMedium, fontSize: 18, color: colors.textPrimary },
    stepperBtnDisabled: { color: colors.textMuted },
    stepperValue: {
      minWidth: 32,
      textAlign: 'center',
      fontFamily: fonts.bodyBold,
      fontSize: 16,
      color: colors.textPrimary,
    },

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
    // stretch has to come from the gradient's own style, not a wrapper.
    saveBtn: { paddingHorizontal: 48, paddingVertical: 13 },
    saveBtnText: { fontSize: 14 },
  });
}
