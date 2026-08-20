import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  Keyboard,
  Pressable,
  ActivityIndicator,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { searchPlaces, SearchResult } from '../../shared/utils/search';
import { CountryData } from '../../shared/types';
import { getFlagUrlForCountryCode } from '../../shared/utils/flags';
import { useCitySearch } from '../../hooks/useCitySearch';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, radius, spacing } from '../../theme';

/** Formats a population the way the bundled city rows already read. */
function formatPop(pop: number): string {
  if (pop >= 1_000_000) return `${(pop / 1_000_000).toFixed(pop >= 10_000_000 ? 0 : 1)}M`;
  if (pop >= 1_000) return `${Math.round(pop / 1_000)}k`;
  return String(pop);
}

interface PlaceSearchProps {
  countryData: CountryData;
  onSelect: (result: SearchResult) => void;
}

/** A result plus where it came from — SearchResult itself is shared with the
 * map and the home-location screen and has no notion of a source. */
interface PlaceRow {
  result: SearchResult;
  fromNominatim: boolean;
}

export function PlaceSearch({ countryData, onSelect }: PlaceSearchProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const statusBadge = useMemo(
    () => ({
      visited: { icon: '✅', color: colors.visited },
      want: { icon: '⭐', color: colors.want },
      none: null,
    } as const),
    [colors]
  );

  const insets = useSafeAreaInsets();
  const inputRef = useRef<TextInput>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [countries, setCountries] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);

  // Cities come from the shared hook, so this list gets the same Nominatim
  // fallback the forms do. Countries are unaffected by any of that and are
  // still matched here.
  const { results: cityResults, isLoadingNominatim } = useCitySearch(query, {
    debounceMs: 300,
  });

  // Debounced so a fast typist doesn't run the scan on every keystroke. The
  // delay also keeps the list from flickering through irrelevant prefixes.
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setCountries([]);
      setSearching(false);
      return;
    }

    setSearching(true);
    const handle = setTimeout(() => {
      setCountries(searchPlaces(trimmed, { limit: 30, kinds: ['country'] }));
      setSearching(false);
    }, 120);

    return () => clearTimeout(handle);
  }, [query]);

  /**
   * Countries first, then bundled cities, then anything fetched. Ranking within
   * each group is left to whoever produced it — the hook already orders its own
   * results, and mixing the two scales would only shuffle them arbitrarily.
   */
  const results = useMemo<PlaceRow[]>(() => {
    const rows: PlaceRow[] = countries.map(result => ({ result, fromNominatim: false }));

    for (const { city, source } of cityResults) {
      const fromNominatim = source === 'nominatim';
      const bits = fromNominatim
        ? ['via OpenStreetMap']
        : [city.countryName, formatPop(city.pop)];
      if (!fromNominatim && city.capital) bits.push('Capital');

      rows.push({
        fromNominatim,
        result: {
          kind: 'city',
          id: `city:${source}:${city.countryCode}:${city.name}:${city.lat}`,
          label: city.name,
          sublabel: bits.join(' · '),
          countryCode: city.countryCode,
          countryName: city.countryName,
          lat: city.lat,
          lng: city.lng,
          // Order is decided by the grouping above, so nothing re-sorts on this.
          score: 0,
        },
      });
    }

    return rows;
  }, [countries, cityResults]);

  const handleOpen = useCallback(() => {
    setOpen(true);
    // Autofocus after the panel has actually mounted.
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const handleClose = useCallback(() => {
    Keyboard.dismiss();
    setOpen(false);
    setQuery('');
    setCountries([]);
  }, []);

  const handleSelect = useCallback(
    (result: SearchResult) => {
      Keyboard.dismiss();
      setOpen(false);
      setQuery('');
      setCountries([]);
      onSelect(result);
    },
    [onSelect]
  );

  const renderItem = useCallback(
    ({ item: row }: { item: PlaceRow }) => {
      const item = row.result;
      const status = countryData[item.countryCode] ?? 'none';
      const badge = statusBadge[status];
      const flagUrl = getFlagUrlForCountryCode(item.countryCode, 'w40');

      return (
        <TouchableOpacity
          style={styles.row}
          onPress={() => handleSelect(item)}
          activeOpacity={0.6}
          accessibilityRole="button"
          accessibilityLabel={`${item.label}. ${item.sublabel}`}
        >
          {flagUrl ? (
            <Image
              source={{ uri: flagUrl }}
              style={styles.flag}
              resizeMode="cover"
              accessibilityLabel={`Flag of ${item.countryName}`}
            />
          ) : (
            <View style={[styles.flag, styles.flagFallback]}>
              <Ionicons name="globe-outline" size={14} color={colors.textMuted} />
            </View>
          )}
          <View style={styles.rowText}>
            <Text style={styles.rowLabel} numberOfLines={1}>
              {row.fromNominatim ? '🌐 ' : ''}
              {item.label}
            </Text>
            {!!item.sublabel && (
              <Text
                style={row.fromNominatim ? styles.rowSource : styles.rowSublabel}
                numberOfLines={1}
              >
                {item.sublabel}
              </Text>
            )}
          </View>
          {badge && (
            <View style={[styles.badge, { backgroundColor: badge.color + '22', borderColor: badge.color + '55' }]}>
              <Text style={styles.badgeText}>{badge.icon}</Text>
            </View>
          )}
        </TouchableOpacity>
      );
    },
    [colors.textMuted, countryData, handleSelect, statusBadge, styles]
  );

  const emptyState = useMemo(() => {
    if (query.trim().length < 2) {
      return 'Type at least two letters to search countries and cities.';
    }
    // Nothing found yet isn't nothing found — either scan may still be running.
    if (searching || isLoadingNominatim) return null;
    return `No places match “${query.trim()}”.`;
  }, [query, searching, isLoadingNominatim]);

  if (!open) {
    return (
      <TouchableOpacity
        style={[styles.collapsed, { top: insets.top + spacing.md }]}
        onPress={handleOpen}
        activeOpacity={0.8}
      >
        <Ionicons name="search-outline" size={16} color={colors.textMuted} />
        <Text style={styles.collapsedText}>Search countries & cities</Text>
      </TouchableOpacity>
    );
  }

  return (
    <View style={[styles.overlay, { paddingTop: insets.top + spacing.md }]}>
      <Pressable style={styles.backdrop} onPress={handleClose} />

      <View style={styles.panel}>
        <View style={styles.inputRow}>
          <Ionicons name="search-outline" size={16} color={colors.textMuted} />
          <TextInput
            ref={inputRef}
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            placeholder="Search countries & cities"
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            selectionColor={colors.contacts}
          />
          {searching && <ActivityIndicator size="small" color={colors.textMuted} />}
          <TouchableOpacity onPress={handleClose} style={styles.cancelBtn} hitSlop={8}>
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>

        {results.length > 0 || isLoadingNominatim ? (
          <FlatList
            data={results}
            renderItem={renderItem}
            keyExtractor={row => row.result.id}
            keyboardShouldPersistTaps="handled"
            style={styles.list}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            ListFooterComponent={
              isLoadingNominatim ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={colors.textMuted} />
                  <Text style={styles.loadingText}>Searching more cities...</Text>
                </View>
              ) : null
            }
          />
        ) : (
          !!emptyState && (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>{emptyState}</Text>
            </View>
          )
        )}
      </View>
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    collapsed: {
      position: 'absolute',
      left: spacing.lg,
      right: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      backgroundColor: colors.glassDark,
      borderRadius: radius.full,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
    },
    collapsedText: {
      color: colors.textMuted,
      fontSize: 14,
    },
    overlay: {
      ...StyleSheet.absoluteFillObject,
      paddingHorizontal: spacing.lg,
    },
    backdrop: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: colors.scrim,
    },
    panel: {
      backgroundColor: colors.glassDark,
      borderRadius: radius.xl,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      overflow: 'hidden',
      maxHeight: '80%',
    },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    input: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: 16,
      padding: 0,
    },
    cancelBtn: {
      paddingLeft: spacing.xs,
    },
    cancelText: {
      color: colors.contacts,
      fontSize: 14,
    },
    list: {
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    flag: { width: 26, height: 26, borderRadius: 13, flexShrink: 0 },
    flagFallback: { backgroundColor: colors.wash, alignItems: 'center', justifyContent: 'center' },
    rowText: {
      flex: 1,
    },
    rowLabel: {
      color: colors.textPrimary,
      fontSize: 15,
      fontWeight: '600',
    },
    rowSublabel: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 1,
    },
    rowSource: {
      color: colors.textMuted,
      fontSize: 10,
      marginTop: 1,
    },
    loadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
    },
    loadingText: {
      color: colors.textMuted,
      fontSize: 12,
    },
    badge: {
      width: 26,
      height: 26,
      borderRadius: radius.sm,
      borderWidth: 0.5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: {
      fontSize: 12,
    },
    separator: {
      height: 0.5,
      backgroundColor: colors.hairline,
      marginLeft: 56,
    },
    empty: {
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.xl,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
    },
    emptyText: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
    },
  });
}
