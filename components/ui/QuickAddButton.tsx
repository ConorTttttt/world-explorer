import { useMemo } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, darkColors, gradientColors } from '../../theme';

interface QuickAddButtonProps {
  onPress: () => void;
}

/**
 * Diameter of the button. Sized to sit inside the tab bar's own 49dp height
 * with a little air either side — deliberately not taller. Breaking out above
 * the bar would need `overflow: 'visible'` on it, which Android clips anyway
 * once the bar has an elevation, so the button would just get its top sliced
 * off on the platform this app ships to.
 */
const SIZE = 44;

/**
 * The tab bar's middle slot: a solid gradient + against four line-art glyphs,
 * which is what marks it as an action rather than a fifth place to go.
 *
 * It never calls the navigation press handler it's given — the slot's route is
 * a placeholder, and the press opens the quick-add sheet instead.
 */
export function QuickAddButton({ onPress }: QuickAddButtonProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.slot}>
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Quick add"
        accessibilityHint="Add a trip, a contact or an expense"
      >
        <LinearGradient
          colors={gradientColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.circle}
        >
          <Ionicons name="add" size={28} color={darkColors.textPrimary} />
        </LinearGradient>
      </TouchableOpacity>
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    // Fills the slot the tab bar hands it, so the circle lands dead centre
    // between the tabs either side.
    slot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    circle: {
      width: SIZE,
      height: SIZE,
      borderRadius: SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      // Lifts it off the bar's own fill, which is close in tone to the
      // gradient's blue end in the light theme.
      elevation: 4,
      shadowColor: '#000',
      shadowOpacity: 0.25,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 3 },
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
    },
  });
}
