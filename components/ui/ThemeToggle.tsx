import { TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { radius } from '../../theme';

export function ThemeToggle() {
  const { mode, colors, toggleMode } = useTheme();

  return (
    <TouchableOpacity
      onPress={toggleMode}
      activeOpacity={0.7}
      hitSlop={8}
      style={[
        styles.btn,
        { backgroundColor: colors.glassLight, borderColor: colors.glassBorder },
      ]}
      accessibilityRole="button"
      accessibilityLabel={mode === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
    >
      {/* One split-circle glyph for both modes, matching the reference. It
          reads as "switch appearance" rather than showing today's state, so
          the button doesn't change shape as you toggle. */}
      <Ionicons name="contrast-outline" size={18} color={colors.textSecondary} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    borderWidth: 0.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
