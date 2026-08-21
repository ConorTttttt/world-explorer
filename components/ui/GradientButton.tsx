import { Text, TouchableOpacity, StyleSheet, ViewStyle, TextStyle, StyleProp } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { gradientColors, radius } from '../../theme';

interface GradientButtonProps {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  /** Padding, radius, background — the pill's own look. Lands on the gradient. */
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  /**
   * Layout for the button as a whole — `flex`, `width`, margins. Separate from
   * `style` because that one lands on the inner gradient: a caller's
   * `flex: 1` put there has nothing upstream to size against (Yoga can't read
   * flex off a non-participating descendant), and the button renders
   * squashed into a strange shape instead of taking its share of the row.
   * This lands on the outer touchable, which actually sits in that row.
   */
  wrapperStyle?: StyleProp<ViewStyle>;
}

export function GradientButton({
  title, onPress, disabled, style, textStyle, wrapperStyle,
}: GradientButtonProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      style={[wrapperStyle, disabled && styles.disabled]}
    >
      <LinearGradient
        colors={gradientColors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.gradient, style]}
      >
        <Text style={[styles.text, textStyle]}>{title}</Text>
      </LinearGradient>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  gradient: {
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.4,
  },
  text: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});
