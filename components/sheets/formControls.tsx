import { ReactNode, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, FlatList, ActivityIndicator,
  StyleProp, ViewStyle,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Ionicons } from '@expo/vector-icons';
import { CityEntry, Country } from '../../shared/types';
import { getCitiesForCountry } from '../../shared/data/cities';
import { getCountryOptions } from '../../shared/utils/countries';
import { fold } from '../../shared/utils/search';
import { CitySearchResult, useCitySearch } from '../../hooks/useCitySearch';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, radius, spacing } from '../../theme';

/**
 * Shared building blocks for the "add" sheets, so the contact and trip forms
 * stay visually identical and the country picker exists in exactly one place.
 */

/**
 * Drop-in replacement for the plain ScrollView every form body used to sit in.
 *
 * Android has no built-in equivalent of iOS's automatic "scroll the focused
 * TextInput above the keyboard" — a field low in a long form just stayed
 * covered until the person scrolled it into view by hand. This measures the
 * focused input and scrolls it clear whenever the keyboard opens, on both
 * platforms, so every form gets the behaviour for free.
 */
export function FormScrollView({
  style, contentContainerStyle, children,
}: {
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  return (
    <KeyboardAwareScrollView
      style={style}
      contentContainerStyle={contentContainerStyle}
      keyboardShouldPersistTaps="handled"
      enableOnAndroid
      // A little clearance past the field itself, so it doesn't end up
      // scrolled to sit flush against the keyboard's top edge.
      extraScrollHeight={20}
      keyboardOpeningTime={0}
    >
      {children}
    </KeyboardAwareScrollView>
  );
}

export function useFormStyles() {
  const { colors } = useTheme();
  return useMemo(() => createFormStyles(colors), [colors]);
}

export function SheetHeader({ title, onClose }: { title: string; onClose: () => void }) {
  const formStyles = useFormStyles();
  return (
    <View style={formStyles.header}>
      <Text style={formStyles.headerTitle}>{title}</Text>
      <TouchableOpacity style={formStyles.closeBtn} onPress={onClose}>
        <Text style={formStyles.closeBtnText}>✕</Text>
      </TouchableOpacity>
    </View>
  );
}

export function Field({
  label, value, onChangeText, placeholder, multiline, error, autoCapitalize = 'words', keyboardType,
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  multiline?: boolean;
  error?: string;
  autoCapitalize?: 'none' | 'words' | 'sentences';
  keyboardType?: 'default' | 'numbers-and-punctuation';
}) {
  const { colors } = useTheme();
  const formStyles = useFormStyles();
  const [isFocused, setIsFocused] = useState(false);

  return (
    <View style={formStyles.field}>
      <Text style={formStyles.fieldLabel}>{label}</Text>
      <TextInput
        style={[
          formStyles.input,
          isFocused && formStyles.inputFocused,
          multiline && formStyles.inputMultiline,
          !!error && formStyles.inputError,
        ]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        multiline={multiline}
        autoCapitalize={autoCapitalize}
        keyboardType={keyboardType}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
      />
      {!!error && <Text style={formStyles.errorText}>{error}</Text>}
    </View>
  );
}

/**
 * A free-text city field with suggestions underneath.
 *
 * The typed value is always what gets saved — suggestions are a convenience, so
 * a place the datasets have never heard of can still be entered by hand. Places
 * too small for the bundled extract are filled in from Nominatim, which is why
 * the list can keep growing for a moment after the local matches appear.
 *
 * Rendered inline rather than floating: on Android a dropdown positioned over
 * following fields is clipped by its parent, and inside a scrolling form there
 * is room to push the rest down.
 *
 * The enclosing scroll view must set `keyboardShouldPersistTaps="handled"`, or
 * tapping a suggestion blurs the input and unmounts the row before the press
 * lands.
 */
export function CityField({
  label, value, onChangeText, placeholder, countryCode, onSelectCity,
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  /** Restricts suggestions to one country. Omit to search worldwide. */
  countryCode?: string;
  /** Fires alongside onChangeText when a suggestion is tapped, carrying the
   *  full city — including its country — for a caller that wants to fill in
   *  more than just the name (e.g. the country field, when it's still empty). */
  onSelectCity?: (city: CityEntry) => void;
}) {
  const { colors } = useTheme();
  const formStyles = useFormStyles();
  const [isFocused, setIsFocused] = useState(false);

  const { results, isLoadingNominatim } = useCitySearch(value, { countryCode });

  // Only while the field is being used: a filled-in value shouldn't sit under a
  // list of near-misses for the rest of the form.
  const isOpen = isFocused && value.trim().length >= 2;

  return (
    <View style={formStyles.field}>
      <Text style={formStyles.fieldLabel}>{label}</Text>
      <TextInput
        style={[formStyles.input, isFocused && formStyles.inputFocused]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        autoCapitalize="words"
        autoCorrect={false}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
      />

      {isOpen && (results.length > 0 || isLoadingNominatim) && (
        <View style={formStyles.suggestions}>
          {results.map(result => (
            <TouchableOpacity
              key={`${result.source}:${result.city.countryCode}:${result.city.name}:${result.city.lat}`}
              style={formStyles.suggestionRow}
              onPress={() => {
                onChangeText(result.city.name);
                onSelectCity?.(result.city);
                setIsFocused(false);
              }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`${result.city.name}, ${result.city.countryName}`}
            >
              <View style={formStyles.suggestionText}>
                <Text style={formStyles.suggestionName} numberOfLines={1}>
                  {result.source === 'nominatim' ? '🌐 ' : ''}
                  {result.city.name}
                </Text>
                <Text style={formStyles.suggestionMeta} numberOfLines={1}>
                  {result.source === 'nominatim'
                    ? 'via OpenStreetMap'
                    : result.city.countryName}
                </Text>
              </View>
            </TouchableOpacity>
          ))}

          {isLoadingNominatim && (
            <View style={formStyles.suggestionLoading}>
              <ActivityIndicator size="small" color={colors.textMuted} />
              <Text style={formStyles.suggestionLoadingText}>Searching more cities...</Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

export function CountryField({
  label, country, onPress, onClear,
}: {
  label: string;
  country: Country | null;
  onPress: () => void;
  onClear: () => void;
}) {
  const { colors } = useTheme();
  const formStyles = useFormStyles();
  return (
    <View style={formStyles.field}>
      <Text style={formStyles.fieldLabel}>{label}</Text>
      <TouchableOpacity style={formStyles.input} onPress={onPress} activeOpacity={0.7}>
        <View style={formStyles.countryValueRow}>
          <Text
            style={[formStyles.countryValue, !country && { color: colors.textMuted }]}
            numberOfLines={1}
          >
            {country ? country.name : 'Select a country'}
          </Text>
          {country ? (
            <TouchableOpacity onPress={onClear} hitSlop={10}>
              <Text style={formStyles.subtleIcon}>✕</Text>
            </TouchableOpacity>
          ) : (
            <Text style={formStyles.subtleIcon}>›</Text>
          )}
        </View>
      </TouchableOpacity>
    </View>
  );
}

/**
 * A field whose value is chosen elsewhere — same chrome as CountryField, but
 * for a plain string rather than a Country.
 */
export function SelectField({
  label, value, placeholder, onPress, onClear, disabled,
}: {
  label: string;
  value: string;
  placeholder: string;
  onPress: () => void;
  onClear: () => void;
  /** Greyed out until whatever it depends on has been chosen. */
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const formStyles = useFormStyles();

  return (
    <View style={formStyles.field}>
      <Text style={formStyles.fieldLabel}>{label}</Text>
      <TouchableOpacity
        style={[formStyles.input, disabled && formStyles.inputDisabled]}
        onPress={onPress}
        disabled={disabled}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${label}. ${value || placeholder}`}
      >
        <View style={formStyles.countryValueRow}>
          <Text
            style={[formStyles.countryValue, !value && { color: colors.textMuted }]}
            numberOfLines={1}
          >
            {value || placeholder}
          </Text>
          {value ? (
            <TouchableOpacity onPress={onClear} hitSlop={10}>
              <Text style={formStyles.subtleIcon}>✕</Text>
            </TouchableOpacity>
          ) : (
            <Text style={formStyles.subtleIcon}>›</Text>
          )}
        </View>
      </TouchableOpacity>
    </View>
  );
}

/**
 * The country's cities, browsable and searchable — the same list the map's
 * country sheet shows, in the shape the add-a-stop form needs.
 *
 * Opens on the full list rather than an empty box, so somewhere can be picked
 * without knowing its name. Typing switches to ranked search and, for places
 * too small to be bundled, falls back to Nominatim.
 *
 * Anything typed can still be used as-is, so a stop can be somewhere no dataset
 * has heard of — it just arrives without coordinates, and the caller decides
 * what to do about that.
 */
export function CityPicker({
  countryCode, countryName, onSelect, onCancel,
}: {
  countryCode: string;
  countryName: string;
  /** `city` is null when the name was typed rather than chosen. */
  onSelect: (city: CityEntry | null, name: string) => void;
  onCancel: () => void;
}) {
  const { colors } = useTheme();
  const formStyles = useFormStyles();
  const [query, setQuery] = useState('');

  const trimmed = query.trim();
  const isSearching = trimmed.length >= 2;

  const { results, isLoadingNominatim } = useCitySearch(query, {
    countryCode,
    debounceMs: 300,
    nominatimFallbackThreshold: 3,
  });

  // Below two characters this is still the browse list, narrowed by whatever
  // single letter was typed — searching on one letter ranks nothing usefully.
  const browse = useMemo<CitySearchResult[]>(() => {
    const q = fold(trimmed);
    const all = getCitiesForCountry(countryCode);
    const matched = q ? all.filter(c => c.searchKey.includes(q)) : all;
    return matched.map(city => ({ city, source: 'bundled' as const }));
  }, [countryCode, trimmed]);

  const rows = isSearching ? results : browse;

  // Offered whenever what was typed isn't already sitting in the list.
  const showCustom =
    trimmed.length > 0 &&
    !rows.some(r => r.city.name.toLowerCase() === trimmed.toLowerCase());

  return (
    <View style={formStyles.pickerRoot}>
      <SheetHeader title={`Cities in ${countryName}`} onClose={onCancel} />

      <View style={formStyles.pickerSearchRow}>
        <View style={formStyles.searchField}>
          <Ionicons name="search-outline" size={16} color={colors.textMuted} />
          <TextInput
            style={formStyles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search cities..."
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
            autoCapitalize="none"
          />
        </View>
      </View>

      <FlatList
        data={rows}
        keyExtractor={r => `${r.source}:${r.city.countryCode}:${r.city.name}:${r.city.lat}`}
        keyboardShouldPersistTaps="handled"
        style={formStyles.pickerListWrap}
        contentContainerStyle={formStyles.pickerList}
        renderItem={({ item }) => {
          const fromNominatim = item.source === 'nominatim';
          const meta = fromNominatim
            ? 'via OpenStreetMap'
            : [formatPop(item.city.pop), item.city.capital ? 'Capital' : '']
                .filter(Boolean)
                .join(' · ');

          return (
            <TouchableOpacity
              style={formStyles.pickerRow}
              onPress={() => onSelect(item.city, item.city.name)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={item.city.name}
            >
              <View style={formStyles.pickerRowBody}>
                <Text style={formStyles.pickerRowTitle} numberOfLines={1}>
                  {fromNominatim ? '🌐 ' : ''}
                  {item.city.name}
                </Text>
                <Text
                  style={fromNominatim ? formStyles.pickerRowSource : formStyles.pickerRowMeta}
                  numberOfLines={1}
                >
                  {meta}
                </Text>
              </View>
            </TouchableOpacity>
          );
        }}
        ListHeaderComponent={
          showCustom ? (
            <TouchableOpacity
              style={formStyles.pickerRow}
              onPress={() => onSelect(null, trimmed)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Use ${trimmed}`}
            >
              <View style={formStyles.pickerRowBody}>
                <Text style={formStyles.pickerRowTitle} numberOfLines={1}>
                  Use “{trimmed}”
                </Text>
                <Text style={formStyles.pickerRowMeta}>
                  Not in the list — the stop will sit at the country’s centre
                </Text>
              </View>
            </TouchableOpacity>
          ) : null
        }
        ListEmptyComponent={
          isLoadingNominatim || showCustom ? null : (
            <Text style={formStyles.pickerEmpty}>
              {isSearching
                ? 'No cities found. Try a different spelling.'
                : `No cities listed for ${countryName}.`}
            </Text>
          )
        }
        ListFooterComponent={
          isLoadingNominatim ? (
            <View style={formStyles.pickerLoadingRow}>
              <ActivityIndicator size="small" color={colors.textMuted} />
              <Text style={formStyles.pickerLoadingText}>Searching more cities...</Text>
            </View>
          ) : null
        }
      />
    </View>
  );
}

/** Population, formatted as the city lists elsewhere show it. */
function formatPop(pop: number): string {
  if (pop <= 0) return '';
  if (pop >= 1_000_000) return `${(pop / 1_000_000).toFixed(pop >= 10_000_000 ? 0 : 1)}M`;
  if (pop >= 1_000) return `${Math.round(pop / 1_000)}k`;
  return String(pop);
}

export function CountryPicker({
  onSelect, onCancel,
}: {
  onSelect: (c: Country) => void;
  onCancel: () => void;
}) {
  const { colors } = useTheme();
  const formStyles = useFormStyles();
  const [query, setQuery] = useState('');
  const countries = useMemo(() => getCountryOptions(), []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter(c => c.name.toLowerCase().includes(q));
  }, [countries, query]);

  return (
    <View style={formStyles.pickerRoot}>
      <SheetHeader title="Select Country" onClose={onCancel} />

      <View style={formStyles.pickerSearchRow}>
        <View style={formStyles.searchField}>
          <Ionicons name="search-outline" size={16} color={colors.textMuted} />
          <TextInput
            style={formStyles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search countries..."
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
          />
        </View>
      </View>

      <FlatList
        data={results}
        keyExtractor={c => c.code}
        keyboardShouldPersistTaps="handled"
        style={formStyles.pickerListWrap}
        contentContainerStyle={formStyles.pickerList}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={formStyles.pickerRow}
            onPress={() => onSelect(item)}
            activeOpacity={0.7}
          >
            <Text style={formStyles.pickerRowText}>{item.name}</Text>
            <Text style={formStyles.pickerRowCode}>{item.code}</Text>
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          <Text style={formStyles.pickerEmpty}>No countries match "{query}"</Text>
        }
      />
    </View>
  );
}

function createFormStyles(colors: ColorTokens) {
  return StyleSheet.create({
    backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.scrim },
    sheetWrap: { flex: 1, justifyContent: 'flex-end' },
    sheet: {
      maxHeight: '90%',
      backgroundColor: colors.modalBg,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.lg,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    headerTitle: { fontSize: 18, fontWeight: '700', color: colors.textPrimary, letterSpacing: -0.2 },
    closeBtn: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: colors.glassLight,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeBtnText: { color: colors.textSecondary, fontSize: 16 },
    // RN defaults flexShrink to 0, so without this a long form pushes the footer
    // (and its save button) past the bottom of the sheet instead of scrolling.
    body: { flexShrink: 1 },
    bodyContent: { padding: spacing.xl, paddingTop: spacing.lg },
    sectionLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      marginTop: spacing.xl,
      marginBottom: spacing.sm,
    },
    field: { marginBottom: spacing.md },
    fieldLabel: { fontSize: 12, fontWeight: '600', color: colors.textSecondary, marginBottom: spacing.xs },
    input: {
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      color: colors.textPrimary,
      fontSize: 14,
    },
    inputFocused: {
      borderColor: colors.contacts,
      borderWidth: 1,
    },
    inputMultiline: { height: 84, textAlignVertical: 'top' },
    inputError: { borderColor: colors.danger },
    inputDisabled: { opacity: 0.5 },
    errorText: { color: colors.danger, fontSize: 11, marginTop: 4 },
    suggestions: {
      marginTop: spacing.xs,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      overflow: 'hidden',
    },
    suggestionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 44,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    suggestionText: { flex: 1 },
    suggestionName: { color: colors.textPrimary, fontSize: 14 },
    suggestionMeta: { color: colors.textMuted, fontSize: 10, marginTop: 1 },
    suggestionLoading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
    },
    suggestionLoadingText: { color: colors.textMuted, fontSize: 12 },
    countryValueRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    countryValue: { flex: 1, color: colors.textPrimary, fontSize: 14 },
    subtleIcon: { color: colors.textMuted, fontSize: 14 },
    footer: {
      padding: spacing.xl,
      paddingTop: spacing.md,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
    },
    pickerRoot: { height: 520, flexShrink: 1 },
    pickerSearchRow: { paddingHorizontal: spacing.xl, paddingTop: spacing.md },
    // Mirrors `input`, but as a row so the search glyph sits inside the border.
    searchField: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
    },
    searchInput: {
      flex: 1,
      paddingVertical: spacing.md,
      color: colors.textPrimary,
      fontSize: 14,
    },
    pickerListWrap: { flexShrink: 1 },
    pickerList: { paddingHorizontal: spacing.xl, paddingVertical: spacing.sm },
    pickerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 44,
      paddingVertical: spacing.md,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    pickerRowText: { color: colors.textPrimary, fontSize: 14, flex: 1 },
    pickerRowCode: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
    pickerRowBody: { flex: 1, minWidth: 0 },
    pickerRowTitle: { color: colors.textPrimary, fontSize: 14 },
    pickerRowMeta: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
    pickerRowSource: { color: colors.textMuted, fontSize: 10, marginTop: 1 },
    pickerLoadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.md,
    },
    pickerLoadingText: { color: colors.textMuted, fontSize: 12 },
    pickerEmpty: {
      color: colors.textMuted,
      fontSize: 13,
      textAlign: 'center',
      paddingTop: spacing.xl,
    },
  });
}
