import { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { BottomSheetView } from '@gorhom/bottom-sheet';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { GorhomSheet } from './GorhomSheet';

interface PackingItemActionSheetProps {
  /** The item long-pressed, used as the sheet's title. */
  label: string;
  onEdit: () => void;
  onMove: () => void;
  onDelete: () => void;
  onClose: () => void;
}

/** What you can do with one packing line, reached by long-pressing it. */
export function PackingItemActionSheet({
  label, onEdit, onMove, onDelete, onClose,
}: PackingItemActionSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <GorhomSheet snapPoints={['40%']} onClose={onClose}>
      <BottomSheetView style={styles.body}>
        <Text style={styles.title} numberOfLines={2}>{label}</Text>

        <TouchableOpacity
          style={styles.action}
          onPress={onEdit}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${label}`}
        >
          <Text style={styles.actionText}>✎  Edit item</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.action}
          onPress={onMove}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Move ${label} to a different heading`}
        >
          <Text style={styles.actionText}>📂  Move to heading</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.action}
          onPress={onDelete}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Delete ${label}`}
        >
          <Text style={[styles.actionText, styles.deleteText]}>✕  Delete item</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.action, styles.cancel]}
          onPress={onClose}
          activeOpacity={0.7}
          accessibilityRole="button"
        >
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
      </BottomSheetView>
    </GorhomSheet>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    body: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xl, gap: spacing.sm },
    title: {
      fontFamily: fonts.heading,
      fontSize: 16,
      color: colors.textPrimary,
      paddingBottom: spacing.md,
    },
    action: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: 14,
    },
    actionText: { fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    deleteText: { color: colors.danger },
    cancel: { backgroundColor: colors.glassLight, alignItems: 'center' },
    cancelText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textSecondary },
  });
}
