import { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { SharedCountry } from '../../shared/utils/people';
import { getFlagUrlForCountryCode } from '../../shared/utils/flags';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

interface SharedCountriesProps {
  countries: SharedCountry[];
  /** Caps the pills shown; whatever is left over is counted in a trailing "+N". */
  maxVisible?: number;
  /** Tighter type and padding, for the contact list card. */
  compact?: boolean;
}

function countryKey(country: SharedCountry): string {
  return country.countryCode || country.countryName;
}

/**
 * Countries travelled together, each carrying the number of cities you were
 * both in. Tapping a country opens its cities underneath.
 *
 * One open at a time on purpose: the pills wrap, so cities can't sit directly
 * beneath the pill they belong to — they go under the whole row instead, and
 * the open pill is outlined so there is only ever one to trace them back to.
 */
export function SharedCountries({
  countries,
  maxVisible,
  compact = false,
}: SharedCountriesProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors, compact), [colors, compact]);
  const [openKey, setOpenKey] = useState<string | null>(null);

  const visible = maxVisible ? countries.slice(0, maxVisible) : countries;
  const hidden = countries.length - visible.length;
  // Looked up rather than held, so a country that drops out of the list while
  // it's open can't leave its cities stranded below.
  const open = visible.find(c => countryKey(c) === openKey) ?? null;

  return (
    <View>
      <View style={styles.pillRow}>
        {visible.map(country => {
          const key = countryKey(country);
          const isOpen = key === openKey;
          const flagUrl = getFlagUrlForCountryCode(country.countryCode, 'w40');
          const cityCount = country.cities.length;

          return (
            <TouchableOpacity
              key={key}
              style={[styles.pill, isOpen && styles.pillOpen]}
              // A country logged without any cities has nothing to open.
              disabled={cityCount === 0}
              onPress={() => setOpenKey(isOpen ? null : key)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              accessibilityLabel={
                cityCount === 0
                  ? country.countryName
                  : `${country.countryName}, ${cityCount} ${cityCount === 1 ? 'city' : 'cities'} together. ${isOpen ? 'Hide' : 'Show'} them.`
              }
            >
              {flagUrl ? (
                <Image source={{ uri: flagUrl }} style={styles.flag} />
              ) : (
                <Text style={styles.globe}>🌍</Text>
              )}
              <Text style={styles.pillText} numberOfLines={1}>{country.countryName}</Text>
              {cityCount > 0 && (
                <>
                  <View style={styles.count}>
                    <Text style={styles.countText}>{cityCount}</Text>
                  </View>
                  <Text style={[styles.chevron, isOpen && styles.chevronOpen]}>▾</Text>
                </>
              )}
            </TouchableOpacity>
          );
        })}

        {hidden > 0 && (
          <View style={styles.pill}>
            <Text style={styles.pillText}>+{hidden}</Text>
          </View>
        )}
      </View>

      {open && (
        <View style={styles.cityRow}>
          {open.cities.map(city => (
            <View key={city} style={styles.cityChip}>
              <Text style={styles.cityText} numberOfLines={1}>📍 {city}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function createStyles(colors: ColorTokens, compact: boolean) {
  const flagSize = compact ? 13 : 15;
  const textSize = compact ? 10 : 11;

  return StyleSheet.create({
    pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      // Keeps a long country name inside the card rather than pushing the pill
      // past its edge — the name truncates instead.
      maxWidth: '100%',
      backgroundColor: colors.routeTint,
      borderWidth: 0.5,
      borderColor: colors.route + '44',
      borderRadius: radius.full,
      paddingHorizontal: compact ? spacing.sm : 9,
      paddingVertical: compact ? 3 : 4,
    },
    pillOpen: { borderColor: colors.route },
    flag: { width: flagSize, height: flagSize, borderRadius: flagSize / 2, flexShrink: 0 },
    globe: { fontSize: textSize },
    pillText: {
      flexShrink: 1,
      color: colors.route,
      fontFamily: fonts.bodyMedium,
      fontSize: textSize,
    },
    // The page background as the numeral's colour reads as ink on the accent in
    // the light theme and as a knockout in the dark one, from the one token.
    count: {
      minWidth: compact ? 14 : 16,
      alignItems: 'center',
      backgroundColor: colors.route,
      borderRadius: radius.full,
      paddingHorizontal: 4,
      paddingVertical: 1,
    },
    countText: { color: colors.bg, fontFamily: fonts.bodyBold, fontSize: compact ? 9 : 10 },
    chevron: { color: colors.route, fontSize: compact ? 8 : 9 },
    chevronOpen: { transform: [{ rotate: '180deg' }] },
    cityRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
    cityChip: {
      maxWidth: '100%',
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      paddingHorizontal: compact ? spacing.sm : 9,
      paddingVertical: compact ? 3 : 4,
    },
    cityText: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: textSize },
  });
}
