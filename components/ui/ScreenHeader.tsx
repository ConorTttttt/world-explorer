import { ReactNode, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

interface ScreenHeaderProps {
  title: string;
  onBack: () => void;
  /** Trailing action — a "+ New" or "Save" control. */
  right?: ReactNode;
}

/**
 * Back chevron, title, optional trailing action. The stack renders with
 * `headerShown: false`, so every pushed screen needs one of these or it has no
 * way back on Android beyond the system gesture.
 */
export function ScreenHeader({ title, onBack, right }: ScreenHeaderProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.header}>
      <TouchableOpacity
        style={styles.backBtn}
        onPress={onBack}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <Text style={styles.backBtnText}>‹</Text>
      </TouchableOpacity>

      <Text style={styles.title} numberOfLines={1}>{title}</Text>

      {right}
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.md,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    backBtn: {
      width: 34,
      height: 34,
      borderRadius: radius.md,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    backBtnText: {
      color: colors.textSecondary,
      fontSize: 22,
      lineHeight: 24,
      marginTop: -2,
    },
    // flex:1 so the title takes the slack and pins the action to the right edge.
    title: { flex: 1, fontFamily: fonts.heading, fontSize: 20, color: colors.textPrimary },
  });
}
