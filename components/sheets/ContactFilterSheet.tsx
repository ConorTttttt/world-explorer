import { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, FlatList, Image, TextInput, TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, radius, spacing } from '../../theme';
import { ContactFilterOption } from '../../shared/utils/contactFilters';
import { getFlagUrlForCountryCode } from '../../shared/utils/flags';
import { SheetHeader, useFormStyles } from './formControls';

interface ContactFilterSheetProps {
  title: string;
  options: ContactFilterOption[];
  /** Currently applied value, or null for "any". */
  selected: string | null;
  /** Called with null when "Any" is picked. */
  onSelect: (value: string | null) => void;
  onClose: () => void;
}

/** Above this many options the list gets its own search box. */
const SEARCH_THRESHOLD = 8;

/**
 * Single-value picker for one contact filter dimension. Uses the Modal sheet
 * pattern from formControls rather than @gorhom/bottom-sheet, matching the
 * other sheets the contacts screen opens.
 */
export function ContactFilterSheet({
  title,
  options,
  selected,
  onSelect,
  onClose,
}: ContactFilterSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();
  const [query, setQuery] = useState('');

  const showSearch = options.length > SEARCH_THRESHOLD;

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(o => o.value.toLowerCase().includes(q));
  }, [options, query]);

  const renderRow = (option: ContactFilterOption) => {
    const isSelected = !!selected && option.value.toLowerCase() === selected.toLowerCase();
    const flagUrl = option.countryCode ? getFlagUrlForCountryCode(option.countryCode, 'w40') : null;

    return (
      <TouchableOpacity
        style={[styles.row, isSelected && styles.rowSelected]}
        onPress={() => onSelect(isSelected ? null : option.value)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        accessibilityLabel={`${option.value}, ${option.count} ${option.count === 1 ? 'contact' : 'contacts'}`}
      >
        {flagUrl && (
          <Image
            source={{ uri: flagUrl }}
            style={styles.flag}
            accessibilityLabel={option.value}
          />
        )}
        <Text
          style={[styles.rowText, isSelected && styles.rowTextSelected]}
          numberOfLines={1}
        >
          {option.value}
        </Text>
        <Text style={styles.rowCount}>{option.count}</Text>
        {isSelected && <Text style={styles.check}>✓</Text>}
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title={title} onClose={onClose} />

          {showSearch && (
            <View style={styles.searchRow}>
              <TextInput
                style={formStyles.input}
                value={query}
                onChangeText={setQuery}
                placeholder={`Search ${title.toLowerCase()}...`}
                placeholderTextColor={colors.textMuted}
                autoCorrect={false}
              />
            </View>
          )}

          <FlatList
            data={results}
            keyExtractor={o => o.value.toLowerCase()}
            keyboardShouldPersistTaps="handled"
            style={styles.listWrap}
            contentContainerStyle={styles.list}
            ListHeaderComponent={
              <TouchableOpacity
                style={[styles.row, !selected && styles.rowSelected]}
                onPress={() => onSelect(null)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: !selected }}
              >
                <Text style={[styles.rowText, !selected && styles.rowTextSelected]}>Any</Text>
                {!selected && <Text style={styles.check}>✓</Text>}
              </TouchableOpacity>
            }
            renderItem={({ item }) => renderRow(item)}
            ListEmptyComponent={
              <Text style={formStyles.pickerEmpty}>
                {query ? `Nothing matches "${query}"` : 'No values recorded yet'}
              </Text>
            }
          />
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    searchRow: { paddingHorizontal: spacing.xl, paddingTop: spacing.md },
    // Cap the height so a long list doesn't push the sheet past the screen, and
    // let it shrink to fit a short one.
    listWrap: { flexShrink: 1, maxHeight: 420 },
    list: { paddingHorizontal: spacing.xl, paddingVertical: spacing.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: 12,
      paddingHorizontal: spacing.md,
      marginBottom: 2,
      borderRadius: radius.md,
    },
    rowSelected: {
      backgroundColor: colors.contactsTint,
    },
    flag: { width: 22, height: 22, borderRadius: 11 },
    rowText: { flex: 1, color: colors.textPrimary, fontSize: 14 },
    rowTextSelected: { color: colors.contacts, fontWeight: '600' },
    rowCount: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
    check: { color: colors.contacts, fontSize: 13, fontWeight: '700' },
  });
}
