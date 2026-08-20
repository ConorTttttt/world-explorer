import { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useTheme } from '../../hooks/useTheme';
import { SubListUpdate, SubListUpdateMode } from '../../shared/utils/packing';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { GorhomSheet, GorhomSheetHeader } from './GorhomSheet';

interface SubListDiffSheetProps {
  update: SubListUpdate;
  onApply: (mode: SubListUpdateMode) => void;
  onClose: () => void;
}

/**
 * What changed on a sub-list since the trip copied from it, and what to do
 * about it. Every option settles the banner; they differ only in how much of
 * the change they carry across.
 */
export function SubListDiffSheet({ update, onApply, onClose }: SubListDiffSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { subList, added, removed } = update;

  return (
    <GorhomSheet snapPoints={['55%', '85%']} onClose={onClose}>
      <GorhomSheetHeader title={`Updates to ${subList.name}`} onClose={onClose} />

      <BottomSheetScrollView contentContainerStyle={styles.content}>
        {added.length === 0 && removed.length === 0 ? (
          <Text style={styles.noChanges}>
            The items are the same — only the sub-list's own details changed.
          </Text>
        ) : (
          <View style={styles.changes}>
            {added.map(item => (
              <Text key={item.id} style={styles.changeRow} numberOfLines={2}>
                <Text style={styles.addedMark}>+ </Text>
                {item.label}
              </Text>
            ))}
            {removed.map(item => (
              <Text key={item.id} style={styles.changeRow} numberOfLines={2}>
                <Text style={styles.removedMark}>- </Text>
                {item.label}
              </Text>
            ))}
          </View>
        )}

        <Text style={styles.note}>Your quantities will not be changed</Text>

        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.btn, styles.btnPrimary]}
            onPress={() => onApply('add')}
            disabled={added.length === 0}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ disabled: added.length === 0 }}
          >
            <Text
              style={[
                styles.btnPrimaryText,
                added.length === 0 && styles.btnTextDisabled,
              ]}
            >
              Add new items only
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.btn, styles.btnSecondary]}
            onPress={() => onApply('addAndRemove')}
            disabled={added.length === 0 && removed.length === 0}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ disabled: added.length === 0 && removed.length === 0 }}
          >
            <Text
              style={[
                styles.btnSecondaryText,
                added.length === 0 && removed.length === 0 && styles.btnTextDisabled,
              ]}
            >
              Add + Remove deleted
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.btn, styles.btnGhost]}
            onPress={() => onApply('ignore')}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Ignore these updates and stop showing the banner"
          >
            <Text style={styles.btnGhostText}>Ignore</Text>
          </TouchableOpacity>
        </View>
      </BottomSheetScrollView>
    </GorhomSheet>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    content: { padding: spacing.xl, paddingBottom: 40 },
    noChanges: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
    },
    changes: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      padding: spacing.lg,
      gap: 6,
    },
    changeRow: { fontFamily: fonts.body, fontSize: 13, color: colors.textPrimary },
    addedMark: { fontFamily: fonts.bodyBold, color: colors.visited },
    removedMark: { fontFamily: fonts.bodyBold, color: colors.danger },
    note: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textMuted,
      marginTop: spacing.md,
    },
    actions: { gap: spacing.sm, marginTop: spacing.xl },
    btn: { borderRadius: radius.md, paddingVertical: 14, alignItems: 'center' },
    btnPrimary: {
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts,
    },
    btnPrimaryText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.contacts },
    btnSecondary: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
    },
    btnSecondaryText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary },
    btnGhost: { backgroundColor: colors.glassLight },
    btnGhostText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textSecondary },
    btnTextDisabled: { color: colors.textMuted },
  });
}
