import { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { BottomSheetScrollView, BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import {
  COMMON_CURRENCIES, CURRENCY_NAMES, CURRENCY_SYMBOLS,
} from '../../shared/utils/currency';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { GorhomSheet, GorhomSheetHeader } from './GorhomSheet';

interface CurrencyPickerSheetProps {
  /** The code currently chosen, tinted in the list. */
  value: string;
  onSelect: (currency: string) => void;
  onClose: () => void;
}

/** Every code the app knows a symbol for, minus the shortlist above it. */
const OTHER_CURRENCIES = Object.keys(CURRENCY_SYMBOLS)
  .filter(code => !COMMON_CURRENCIES.includes(code))
  .sort();

function matches(code: string, query: string): boolean {
  if (!query) return true;
  const name = CURRENCY_NAMES[code] ?? '';
  return code.toLowerCase().includes(query) || name.toLowerCase().includes(query);
}

/**
 * Picks the currency an expense was paid in. Opens over the expense sheet
 * rather than replacing it — the amount being typed is still the subject.
 */
export function CurrencyPickerSheet({ value, onSelect, onClose }: CurrencyPickerSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [query, setQuery] = useState('');

  const trimmed = query.trim().toLowerCase();
  const common = COMMON_CURRENCIES.filter(code => matches(code, trimmed));
  const others = OTHER_CURRENCIES.filter(code => matches(code, trimmed));

  const renderRow = (code: string) => {
    const selected = code === value;
    return (
      <TouchableOpacity
        key={code}
        style={[styles.row, selected && styles.rowSelected]}
        onPress={() => onSelect(code)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`${code}, ${CURRENCY_NAMES[code] ?? code}`}
      >
        <Text style={[styles.code, selected && styles.codeSelected]}>{code}</Text>
        <Text style={styles.name} numberOfLines={1}>{CURRENCY_NAMES[code] ?? code}</Text>
        <Text style={[styles.symbol, selected && styles.codeSelected]}>
          {CURRENCY_SYMBOLS[code]}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    // 'push' so the expense sheet stays put underneath instead of being
    // minimised out from under the picker.
    <GorhomSheet snapPoints={['60%', '90%']} onClose={onClose} stackBehavior="push">
      <GorhomSheetHeader title="Currency" onClose={onClose} />

      <View style={styles.searchRow}>
        <View style={styles.searchField}>
          <Ionicons name="search-outline" size={16} color={colors.textMuted} />
          {/* The sheet's own input: a plain TextInput inside a bottom sheet
              doesn't tell it the keyboard is coming, so the field ends up
              underneath. */}
          <BottomSheetTextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search currencies..."
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
            autoCapitalize="characters"
            accessibilityLabel="Search currencies"
          />
        </View>
      </View>

      <BottomSheetScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {common.length === 0 && others.length === 0 && (
          <Text style={styles.empty}>No currencies match "{query.trim()}"</Text>
        )}

        {common.length > 0 && (
          <>
            <Text style={styles.sectionLabel}>Common Currencies</Text>
            {common.map(renderRow)}
          </>
        )}

        {others.length > 0 && (
          <>
            <Text style={styles.sectionLabel}>All Currencies</Text>
            {others.map(renderRow)}
          </>
        )}
      </BottomSheetScrollView>
    </GorhomSheet>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    searchRow: { paddingHorizontal: spacing.xl, paddingTop: spacing.md },
    // Mirrors formControls' input, but as a row so the glyph sits inside it.
    searchField: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: 14,
    },
    searchInput: {
      flex: 1,
      paddingVertical: 10,
      fontFamily: fonts.body,
      fontSize: 14,
      color: colors.textPrimary,
    },

    content: { paddingHorizontal: spacing.xl, paddingBottom: 40 },
    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginTop: spacing.lg,
      marginBottom: spacing.sm,
    },

    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 11,
    },
    rowSelected: { backgroundColor: colors.contactsTint },
    // Fixed width so the names line up into a column of their own.
    code: { width: 46, fontFamily: fonts.bodyBold, fontSize: 14, color: colors.textPrimary },
    codeSelected: { color: colors.contacts },
    name: { flex: 1, minWidth: 0, fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },
    symbol: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textSecondary },

    empty: {
      fontFamily: fonts.body,
      fontSize: 13,
      color: colors.textMuted,
      textAlign: 'center',
      paddingTop: spacing.xxl,
    },
  });
}
