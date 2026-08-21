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
  /**
   * Present only for a row inside the draggable still-to-pack list. Wires up
   * a handle on the row's right edge — holding it is what DraggableFlatList
   * needs to pick the row up, whether to reorder it or carry it under a
   * different heading.
   */
  onDragHandleLongPress?: () => void;
  /** True while this is the row currently being dragged. */
  isDragActive?: boolean;
  /**
   * Which heading this sits under, shown once it's no longer grouped there
   * visually — the packed block at the bottom is one flat run regardless of
   * heading, so this is the only place left that still says where a packed
   * item came from.
   */
  headingLabel?: string;
}

/**
 * One line on the trip's packing list.
 *
 * Ticking it fades the row and the list reorders underneath, so the item reads
 * as sinking into the packed block rather than blinking out and reappearing.
 * The travel down is the layout transition itself — the row really does move.
 * That transition is dropped for a row in the draggable list: it would fight
 * DraggableFlatList's own layout animation for the same row.
 */
export function PackingItemRow({
  item, onToggle, onLongPress, onDragHandleLongPress, isDragActive, headingLabel,
}: PackingItemRowProps) {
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

  const draggable = !!onDragHandleLongPress;

  return (
    <Animated.View
      layout={draggable ? undefined : LinearTransition.duration(REORDER_MS)}
      style={[styles.row, draggable ? isDragActive && styles.rowActive : animatedStyle]}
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

        {!!headingLabel && (
          <Text style={styles.headingLabel} numberOfLines={1}>{headingLabel}</Text>
        )}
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

      {draggable && (
        <TouchableOpacity
          style={styles.dragHandle}
          onLongPress={onDragHandleLongPress}
          delayLongPress={120}
          disabled={isDragActive}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Hold to move ${item.label}`}
          accessibilityHint="Drag to reorder, or drop under a different heading"
        >
          <Text style={styles.dragHandleText}>⠿</Text>
        </TouchableOpacity>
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
    rowActive: { borderColor: colors.contacts, backgroundColor: colors.contactsTint },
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
    headingLabel: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, flexShrink: 0 },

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

    dragHandle: { paddingHorizontal: 6, paddingVertical: 8, marginLeft: 2 },
    dragHandleText: { fontSize: 16, lineHeight: 18, color: colors.textMuted },
  });
}
