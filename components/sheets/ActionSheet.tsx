import { useMemo } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { SheetHeader, useFormStyles } from './formControls';

export interface ActionSheetOption {
  key: string;
  label: string;
  /** Leading glyph. Optional so an option can be plain text. */
  icon?: string;
  /** One line under the label, for what the option actually does. */
  hint?: string;
  /** Renders in the danger colour, for options that remove something. */
  destructive?: boolean;
}

interface ActionSheetProps {
  title: string;
  options: ActionSheetOption[];
  onSelect: (key: string) => void;
  onClose: () => void;
}

/**
 * A short list of choices in the app's sheet chrome.
 *
 * Built as a Modal rather than going through Alert.alert: Android's dialog only
 * renders three buttons, and the cover menu already needs four with Cancel. It
 * also keeps the choices looking like the rest of the app instead of switching
 * to a platform dialog partway through a flow.
 */
export function ActionSheet({ title, options, onSelect, onClose }: ActionSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title={title} onClose={onClose} />

          <View style={styles.content}>
            {options.map(option => (
              <TouchableOpacity
                key={option.key}
                style={styles.row}
                onPress={() => onSelect(option.key)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={option.label}
              >
                {!!option.icon && <Text style={styles.rowIcon}>{option.icon}</Text>}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    style={[styles.rowLabel, option.destructive && { color: colors.danger }]}
                  >
                    {option.label}
                  </Text>
                  {!!option.hint && <Text style={styles.rowHint}>{option.hint}</Text>}
                </View>
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onClose}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.cancelText}>Close</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    content: { padding: spacing.xl, paddingTop: spacing.lg, gap: spacing.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    rowIcon: { fontSize: 18 },
    rowLabel: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    rowHint: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 1 },
    cancelBtn: { alignItems: 'center', paddingVertical: spacing.md, marginTop: spacing.xs },
    cancelText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textMuted },
  });
}
