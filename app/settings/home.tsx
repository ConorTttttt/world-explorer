import { useMemo, useState } from 'react';
import {
  FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { useUserSettings } from '../../hooks/useExpenses';
import { useTheme } from '../../hooks/useTheme';
import { SearchResult, resolveTarget, searchPlaces } from '../../shared/utils/search';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

export default function HomeLocationScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [settings, setSettings] = useUserSettings();
  const [query, setQuery] = useState('');

  const results = useMemo(() => searchPlaces(query, { limit: 30 }), [query]);
  const home = settings.homeLocation;

  const selectHome = (result: SearchResult) => {
    const target = resolveTarget(result);
    if (!target) return;

    setSettings(previous => ({
      ...previous,
      homeLocation: {
        label: result.label,
        countryName: result.countryName,
        lat: target.lat,
        lng: target.lng,
      },
      // Keep the free-text city/country in step with the searched location —
      // flight prefill and the jetlag timezone lookup read those two fields,
      // and letting them drift from the pin would quietly desync the two.
      homeCity: result.kind === 'city' ? result.label : previous.homeCity,
      homeCountry: result.countryName,
    }));
    router.back();
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title="Home location" onBack={() => router.back()} />

      <View style={styles.content}>
        <Text style={styles.intro}>
          Choose the city or country you call home. It's used to calculate the furthest
          you have been from home, to pre-fill flight searches, and for jetlag plans.
        </Text>

        {home && (
          <View style={styles.currentCard}>
            <View style={styles.currentText}>
              <Text style={styles.currentLabel}>Current home</Text>
              <Text style={styles.currentValue} numberOfLines={1}>
                {home.label}, {home.countryName}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setSettings(previous => ({ ...previous, homeLocation: null }))}
              style={styles.clearButton}
              accessibilityRole="button"
              accessibilityLabel="Clear home location"
            >
              <Text style={styles.clearText}>Clear</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.searchField}>
          <Ionicons name="search-outline" size={17} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search cities and countries"
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
            autoCapitalize="words"
            accessibilityLabel="Search for a home location"
          />
        </View>

        <FlatList
          data={results}
          keyExtractor={item => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.results}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.resultRow}
              onPress={() => selectHome(item)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Set ${item.label} as your home location`}
            >
              <Ionicons
                name={item.kind === 'city' ? 'business-outline' : 'globe-outline'}
                size={18}
                color={colors.contacts}
              />
              <View style={styles.resultText}>
                <Text style={styles.resultName} numberOfLines={1}>{item.label}</Text>
                <Text style={styles.resultMeta} numberOfLines={1}>
                  {item.kind === 'city' ? item.countryName : 'Country centre'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {query.trim().length < 2
                ? 'Type at least two letters to search.'
                : 'No locations match that search.'}
            </Text>
          }
        />
      </View>
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    content: { flex: 1, padding: spacing.xl, paddingTop: spacing.md },
    intro: { fontFamily: fonts.body, fontSize: 13, lineHeight: 20, color: colors.textSecondary, marginBottom: spacing.lg },
    currentCard: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.lg,
      backgroundColor: colors.cardBg, borderWidth: 0.5, borderColor: colors.hairline,
      borderRadius: radius.md, padding: spacing.md,
    },
    currentText: { flex: 1, minWidth: 0 },
    currentLabel: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
    currentValue: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary, marginTop: 3 },
    clearButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
    clearText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.danger },
    searchField: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.inputBg,
      borderWidth: 0.5, borderColor: colors.inputBorder, borderRadius: radius.md, paddingHorizontal: spacing.md,
    },
    searchInput: { flex: 1, minHeight: 46, fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    results: { paddingTop: spacing.sm, paddingBottom: spacing.xxl },
    resultRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 58, paddingHorizontal: spacing.sm, borderBottomWidth: 0.5, borderBottomColor: colors.hairline },
    resultText: { flex: 1, minWidth: 0 },
    resultName: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary },
    resultMeta: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 2 },
    emptyText: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted, textAlign: 'center', paddingTop: spacing.xl },
  });
}
