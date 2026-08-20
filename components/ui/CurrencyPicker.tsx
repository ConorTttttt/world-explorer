import { useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { COMMON_CURRENCIES, CURRENCY_SYMBOLS } from '../../shared/utils/currency';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';

interface CurrencyPickerProps {
  label?: string;
  /** ISO 4217 code of the selected currency. */
  value: string;
  onChange: (currency: string) => void;
}

/**
 * The travel shortlist first, then everything else alphabetically. Built once:
 * both lists are module constants, so the order can't change between renders.
 */
const CURRENCY_ORDER: string[] = [
  ...COMMON_CURRENCIES,
  ...Object.keys(CURRENCY_SYMBOLS)
    .filter(code => !COMMON_CURRENCIES.includes(code))
    .sort(),
];

/**
 * Horizontal currency strip. Scrollable rather than a modal list because the
 * answer is almost always one of the first few chips — picking the currency of
 * the country you're standing in shouldn't cost a second screen.
 */
export function CurrencyPicker({ label, value, onChange }: CurrencyPickerProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.field}>
      {!!label && <Text style={styles.fieldLabel}>{label}</Text>}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.row}
      >
        {CURRENCY_ORDER.map(code => {
          const active = code === value;
          return (
            <TouchableOpacity
              key={code}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => onChange(code)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={code}
            >
              <Text style={[styles.chipSymbol, active && styles.chipTextActive]}>
                {CURRENCY_SYMBOLS[code]}
              </Text>
              <Text style={[styles.chipCode, active && styles.chipTextActive]}>{code}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    field: { marginBottom: spacing.md },
    fieldLabel: { fontFamily: fonts.body, fontSize: 12, color: colors.textSecondary, marginBottom: 6 },

    // Padding on the content rather than the ScrollView, so the last chip can
    // still scroll clear of the edge.
    row: { flexDirection: 'row', gap: 6, paddingRight: spacing.lg },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.full,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    chipActive: { backgroundColor: colors.contacts, borderColor: colors.contacts },
    chipSymbol: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textSecondary },
    chipCode: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.textMuted },
    // Always the dark theme's near-white: the selected chip is a solid blue fill
    // in both themes, where the light theme's near-black text would be lost.
    chipTextActive: { color: darkColors.textPrimary },
  });
}
