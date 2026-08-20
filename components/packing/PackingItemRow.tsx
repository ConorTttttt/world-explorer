import { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import Animated, {
  LinearTransition, useAnimatedStyle, withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../../hooks/useTheme';
import { TripPackingItem } from '../../shared/types';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';

/** Kept under 300ms so ticking a run of items never feels like queuing. */
const FADE_MS = 180;
const REORDER_MS = 240;

interface PackingItemRowProps {
  item: TripPackingItem;
  onToggle: () => void;
  onLongPress: () => void;
}

/**
 * One line on the trip's packing list.
 *
 * Ticking it fades the row and the list reorders underneath, so the item reads
 * as sinking into the packed block rather than blinking out and reappearing.
 * The travel down is the layout transition itself — the row really does move.
 */
export function PackingItemRow({ item, onToggle, onLongPress }: PackingItemRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const animatedStyle = useAnimatedStyle(
    () => ({ opacity: withTiming(item.isChecked ? 0.6 : 1, { duration: FADE_MS }) }),
    [item.isChecked]
  );

  const showNotes = () => {
    if (!item.notes) return;
    Alert.alert(item.label, item.notes);
  };

  return (
    <Animated.View
      layout={LinearTransition.duration(REORDER_MS)}
      style={[styles.row, animatedStyle]}
    >
      <TouchableOpacity
        style={styles.main}
        onPress={onToggle}
        onLongPress={onLongPress}
        delayLongPress={350}
        activeOpacity={0.7}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.isChecked }}
        accessibilityLabel={
          `${item.label}${item.quantity > 1 ? `, ${item.quantity} of them` : ''}` +
          `${item.notes ? `. Notes: ${item.notes}` : ''}`
        }
        accessibilityHint="Long press for more actions"
      >
        <View style={[styles.checkbox, item.isChecked && styles.checkboxOn]}>
          {item.isChecked && <Text style={styles.checkboxMark}>✓</Text>}
        </View>

        <Text
          style={[styles.label, item.isChecked && styles.labelChecked]}
          numberOfLines={2}
        >
          {item.label}
        </Text>
      </TouchableOpacity>

      {!!item.notes && (
        <TouchableOpacity
          style={styles.notesBtn}
          onPress={showNotes}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Notes for ${item.label}`}
        >
          <Text style={styles.notesIcon}>📝</Text>
        </TouchableOpacity>
      )}

      {item.quantity > 1 && (
        <View style={styles.quantityPill}>
          <Text style={[styles.quantityText, item.isChecked && styles.quantityChecked]}>
            ×{item.quantity}
          </Text>
        </View>
      )}
    </Animated.View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingRight: spacing.md,
      marginBottom: 6,
    },
    // The tick target takes the whole row bar the notes and quantity chips.
    main: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingLeft: spacing.lg,
      paddingVertical: 13,
    },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1.5,
      borderColor: colors.hairline,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxOn: { backgroundColor: colors.visited, borderColor: colors.visited },
    // Always the dark theme's near-white: this tick sits on the green fill in
    // both themes, where the light theme's near-black textPrimary would vanish.
    checkboxMark: { fontFamily: fonts.bodyBold, fontSize: 12, color: darkColors.textPrimary },
    label: { flex: 1, fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    labelChecked: { color: colors.textMuted, textDecorationLine: 'line-through' },

    notesBtn: { paddingHorizontal: 6, paddingVertical: 8 },
    notesIcon: { fontSize: 13, lineHeight: 18 },

    quantityPill: {
      backgroundColor: colors.wash,
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 3,
      marginLeft: 4,
    },
    quantityText: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textMuted },
    quantityChecked: { textDecorationLine: 'line-through' },
  });
}
