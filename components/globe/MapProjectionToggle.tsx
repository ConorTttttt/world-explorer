import { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { MapProjection } from '../../shared/types';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

interface MapProjectionToggleProps {
  value: MapProjection;
  onChange: (view: MapProjection) => void;
}

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Outline glyphs tinted like the tab bar's, rather than colour emoji. */
const ICON_SIZE = 15;

const OPTIONS: { value: MapProjection; icon: IconName; label: string }[] = [
  { value: 'globe', icon: 'globe-outline', label: 'Globe' },
  { value: 'flat', icon: 'map-outline', label: 'Flat' },
];

/**
 * Switches the map tab between the 3D globe and the flat world map.
 *
 * Sits under the search pill on the right rather than beside it: the search
 * field spans the full width when it opens, and anything sharing that row would
 * be pushed off it.
 */
export function MapProjectionToggle({ value, onChange }: MapProjectionToggleProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[styles.wrap, { top: insets.top + 64 }]}
      accessibilityRole="radiogroup"
      accessibilityLabel="Map view"
    >
      {OPTIONS.map(option => {
        const active = option.value === value;
        return (
          <TouchableOpacity
            key={option.value}
            style={[styles.segment, active && styles.segmentActive]}
            onPress={() => onChange(option.value)}
            activeOpacity={0.8}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${option.label} view`}
          >
            <Ionicons
              name={option.icon}
              size={ICON_SIZE}
              color={active ? colors.contacts : colors.textMuted}
            />
            <Text style={[styles.label, active && styles.labelActive]}>{option.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    wrap: {
      position: 'absolute',
      right: spacing.lg,
      flexDirection: 'row',
      gap: 2,
      backgroundColor: colors.glassDark,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      padding: 3,
    },
    segment: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: radius.full,
      paddingHorizontal: 11,
      paddingVertical: 6,
    },
    segmentActive: { backgroundColor: colors.contactsTint },
    label: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.textMuted },
    labelActive: { color: colors.contacts },
  });
}
