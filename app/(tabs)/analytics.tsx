import { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Image, TouchableOpacity } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useStorage } from '../../hooks/useStorage';
import { useUserSettings } from '../../hooks/useExpenses';
import { useTheme } from '../../hooks/useTheme';
import { CountryData, GeoFeature, Person, Trip } from '../../shared/types';
import { getContinentBreakdown, getContinentsVisitedCount, getFurthestDistanceFromHome } from '../../shared/utils/stats';
import { getCountryCode, getCountryName } from '../../shared/utils/geo';
import { getFlagCode, getFlagUrl } from '../../shared/utils/flags';
import { mergeCountryStatus } from '../../shared/utils/countryStatus';
import { CountryListSheet, CountryListEntry } from '../../components/sheets/CountryListSheet';
import { CountryDetailSheet } from '../../components/sheets/CountryDetailSheet';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { TabBarSpacer } from '../../components/ui/TabBar';
import { useHideTabBarOnScroll } from '../../hooks/useTabBarVisibility';
import { Ionicons } from '@expo/vector-icons';
import { ColorTokens, spacing, radius } from '../../theme';
import geoDataRaw from '../../shared/data/countries.json';

interface FlagSelection {
  code: string;
  name: string;
  flagUrl: string | null;
}

function formatDistance(distanceKm: number): string {
  return `${Math.round(distanceKm).toLocaleString()} km`;
}

const geoData = geoDataRaw as unknown as { features: GeoFeature[] };

function StatCard({ label, value, color, onPress, actionLabel = 'Show list.', styles }: {
  label: string; value: string; color: string; onPress?: () => void; actionLabel?: string;
  styles: ReturnType<typeof createStyles>;
}) {
  const getIconName = (l: string): keyof typeof Ionicons.glyphMap => {
    switch (l.toLowerCase()) {
      case 'countries': return 'globe-outline';
      case 'want to go': return 'bookmark-outline';
      case 'continents': return 'map-outline';
      case 'contacts': return 'people-outline';
      default: return 'stats-chart-outline';
    }
  };

  const body = (
    <>
      <View style={styles.statLabelRow}>
        <View style={styles.statLabelLeft}>
          <Ionicons name={getIconName(label)} size={14} color={color} style={styles.statIcon} />
          <Text style={styles.statLabel}>{label}</Text>
        </View>
        {!!onPress && <Ionicons name="chevron-forward" size={14} color={styles.statChevron.color} />}
      </View>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
    </>
  );

  if (!onPress) {
    return <View style={styles.statCard}>{body}</View>;
  }

  return (
    <TouchableOpacity
      style={[styles.statCard, styles.statCardPressable]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}. ${actionLabel}`}
    >
      {body}
    </TouchableOpacity>
  );
}

function ContinentBar({ continent, visited, want, total, showPercentage, onTogglePercentage, colors, styles }: {
  continent: string; visited: number; want: number; total: number;
  showPercentage: boolean; onTogglePercentage: () => void;
  colors: ColorTokens; styles: ReturnType<typeof createStyles>;
}) {
  const visitedPct = (visited / total) * 100;
  const wantPct = (want / total) * 100;
  const countLabel = showPercentage
    ? `${Math.round(visitedPct)}%`
    : `${visited}/${total}${want > 0 ? ` · ${want} want` : ''}`;
  return (
    <View style={styles.barRow}>
      <View style={styles.barMeta}>
        <Text style={styles.barName}>{continent}</Text>
        <TouchableOpacity
          onPress={onTogglePercentage}
          activeOpacity={0.7}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`${continent}: ${countLabel}. ${showPercentage ? 'Show the country count.' : 'Show percentage visited.'}`}
        >
          <Text style={styles.barCount}>{countLabel}</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${visitedPct}%`, backgroundColor: colors.visited }]} />
        <View style={[styles.barFill, { width: `${wantPct}%`, backgroundColor: colors.want }]} />
      </View>
    </View>
  );
}

export default function AnalyticsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tabBarScroll = useHideTabBarOnScroll();

  const [countryData, setCountryData] = useStorage<CountryData>('we_countries', {});
  const [people] = useStorage<Person[]>('we_people', []);
  const [trips] = useStorage<Trip[]>('we_trips', []);
  const [userSettings] = useUserSettings();
  const [showWantList, setShowWantList] = useState(false);
  const [selectedFlag, setSelectedFlag] = useState<FlagSelection | null>(null);
  const [showCountriesPercentage, setShowCountriesPercentage] = useState(false);
  const [regionPercentages, setRegionPercentages] = useState<Record<string, boolean>>({});
  /** Trophy wall mode: each country's own visited/want status, or which ones
   *  have a contact living there. */
  const [trophyMode, setTrophyMode] = useState<'visited' | 'contacts'>('visited');

  // Trips fill their countries in automatically; anything set by hand wins.
  // Every read below goes through this, but writes still target the raw map.
  const effective = useMemo(
    () => mergeCountryStatus(countryData, trips),
    [countryData, trips]
  );

  const visited = Object.values(effective).filter(s => s === 'visited').length;
  const countriesPercentage = Math.round((visited / 195) * 100);
  const want = Object.values(effective).filter(s => s === 'want').length;
  const breakdown = getContinentBreakdown(geoData.features, effective);
  const continentsVisited = getContinentsVisitedCount(breakdown);
  const furthestFromHome = useMemo(
    () => getFurthestDistanceFromHome(userSettings.homeLocation, trips),
    [trips, userSettings.homeLocation]
  );

  const sortedCountries = [...geoData.features].sort((a, b) =>
    getCountryName(a).localeCompare(getCountryName(b))
  );

  // livesInCountry is free-typed against the same country list, same as
  // CountryDetailSheet's own contacts lookup — matched case-insensitively
  // rather than by code, since that's the only form a Person carries it in.
  const contactCountryNames = useMemo(
    () =>
      new Set(
        people
          .map(p => p.livesInCountry.trim().toLowerCase())
          .filter(Boolean)
      ),
    [people]
  );
  const contactCountryCount = useMemo(
    () =>
      geoData.features.filter(f =>
        contactCountryNames.has(getCountryName(f).trim().toLowerCase())
      ).length,
    [contactCountryNames]
  );

  const wantCountries: CountryListEntry[] = useMemo(
    () =>
      geoData.features
        .filter(f => effective[getCountryCode(f)] === 'want')
        .map(f => ({
          code: getCountryCode(f),
          name: getCountryName(f),
          continent: f.properties.CONTINENT || '',
          flagUrl: getFlagUrl(getFlagCode(f), 'w40'),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [effective]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <Animated.ScrollView
        {...tabBarScroll}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={1}>Analytics & Milestones</Text>
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.headerBtn}
              onPress={() => router.push('/settings')}
              activeOpacity={0.7}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel="Settings"
            >
              <Ionicons name="settings-outline" size={17} color={colors.textSecondary} />
            </TouchableOpacity>
            <ThemeToggle />
          </View>
        </View>

        {/* Stat grid */}
        <View style={styles.statGrid}>
          <View style={styles.statRow}>
            <StatCard
              label="Countries"
              value={showCountriesPercentage ? `${countriesPercentage}%` : `${visited}/195`}
              color={colors.visited}
              onPress={() => setShowCountriesPercentage(previous => !previous)}
              actionLabel={showCountriesPercentage
                ? 'Show the number of countries visited.'
                : 'Show the percentage of the world visited.'}
              styles={styles}
            />
            <StatCard
              label="Want to go"
              value={`${want}`}
              color={colors.want}
              onPress={() => setShowWantList(true)}
              styles={styles}
            />
          </View>
          <View style={styles.statRow}>
            <StatCard label="Continents" value={`${continentsVisited}/7`} color={colors.contacts} styles={styles} />
            <StatCard
              label="Contacts"
              value={`${people.length}`}
              color={colors.route}
              // navigate, not push: switches to the already-mounted tab instead of
              // stacking a second copy of it on top of Analytics.
              onPress={() => router.navigate('/contacts')}
              actionLabel="Open the contacts tab."
              styles={styles}
            />
          </View>
        </View>

        <View style={styles.distanceCard}>
          <View style={styles.distanceHeading}>
            <View style={styles.distanceTitleRow}>
              <Ionicons name="navigate-outline" size={16} color={colors.contacts} />
              <Text style={styles.distanceTitle}>Furthest from home</Text>
            </View>
            {userSettings.homeLocation && (
              <Text style={styles.distanceHome} numberOfLines={1}>
                From {userSettings.homeLocation.label}
              </Text>
            )}
          </View>

          {furthestFromHome ? (
            <>
              <Text style={styles.distanceValue}>{formatDistance(furthestFromHome.distanceKm)}</Text>
              <Text style={styles.distanceMeta} numberOfLines={1}>
                {furthestFromHome.place.label}, {furthestFromHome.place.countryName} · {furthestFromHome.tripName}
              </Text>
            </>
          ) : userSettings.homeLocation ? (
            <Text style={styles.distanceEmpty}>Add a trip stop to calculate this milestone.</Text>
          ) : (
            <TouchableOpacity
              onPress={() => router.push('/settings/home')}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Set your home location"
            >
              <Text style={styles.distanceEmpty}>Set your home location to start tracking this.</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Regional breakdown */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Regional Breakdown</Text>
          {breakdown.map(c => (
            <ContinentBar
              key={c.continent}
              continent={c.continent}
              visited={c.visited}
              want={c.want}
              total={c.total}
              showPercentage={regionPercentages[c.continent] ?? false}
              onTogglePercentage={() => setRegionPercentages(previous => ({
                ...previous,
                [c.continent]: !previous[c.continent],
              }))}
              colors={colors}
              styles={styles}
            />
          ))}
        </View>

        {/* Trophy room */}
        <View style={styles.section}>
          <View style={styles.trophyHeader}>
            <Text style={styles.sectionLabel}>
              {trophyMode === 'contacts'
                ? `Contacts Abroad · ${contactCountryCount}/${geoData.features.length}`
                : `Unlocked Passports · ${visited}/${geoData.features.length}`}
            </Text>

            <View style={styles.trophyActions}>
              <TouchableOpacity
                style={[styles.modeBtn, trophyMode === 'contacts' && styles.modeBtnActive]}
                onPress={() =>
                  setTrophyMode(previous => (previous === 'contacts' ? 'visited' : 'contacts'))
                }
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityState={{ selected: trophyMode === 'contacts' }}
                accessibilityLabel={
                  trophyMode === 'contacts'
                    ? 'Showing where contacts live. Switch back to visited countries.'
                    : 'Show where contacts live instead of visited countries.'
                }
              >
                <Ionicons
                  name="people"
                  size={13}
                  color={trophyMode === 'contacts' ? colors.contacts : colors.textMuted}
                />
              </TouchableOpacity>

              {/* Not advertised anywhere else — the trophy wall is the one place
                  someone is already looking at every flag in the world, which
                  makes it the right door for a guessing game. */}
              <TouchableOpacity
                style={styles.playBtn}
                onPress={() => router.push('/game')}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Play the geography game"
              >
                <Text style={styles.playBtnText}>▶</Text>
              </TouchableOpacity>
            </View>
          </View>
          <View style={styles.flagGrid}>
            {sortedCountries.map(f => {
              const code = getCountryCode(f);
              const name = getCountryName(f);
              const status = effective[code] ?? 'none';
              const isVisited = status === 'visited';
              const isWant = status === 'want';
              const hasContact = contactCountryNames.has(name.trim().toLowerCase());
              const flagUrl = getFlagUrl(getFlagCode(f), 'w40');
              const borderColor =
                trophyMode === 'contacts'
                  ? hasContact ? colors.contacts : colors.hairline
                  : isVisited ? colors.visited : isWant ? colors.want : colors.hairline;
              const isLocked = trophyMode === 'contacts' ? !hasContact : status === 'none';
              const label =
                trophyMode === 'contacts'
                  ? `${name}: ${hasContact ? 'a contact lives here' : 'no contacts here'}`
                  : `${name}: ${status === 'none' ? 'not visited' : status}`;
              return (
                <TouchableOpacity
                  key={code}
                  style={[
                    styles.flagBadge,
                    { borderColor },
                    isLocked && styles.flagBadgeLocked,
                  ]}
                  onPress={() => setSelectedFlag({ code, name, flagUrl })}
                  activeOpacity={0.7}
                  hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                >
                  {flagUrl ? (
                    <Image
                      source={{ uri: flagUrl }}
                      style={styles.flagImage}
                      accessibilityLabel={name}
                    />
                  ) : (
                    <Text style={{ fontSize: 12 }}>🌐</Text>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <TabBarSpacer />
      </Animated.ScrollView>


      {showWantList && (
        <CountryListSheet
          title="Want to Go"
          countries={wantCountries}
          accentColor={colors.want}
          emptyMessage="No countries marked yet. Tap a country on the map and choose “Want to go”."
          onClose={() => setShowWantList(false)}
        />
      )}

      {selectedFlag && (
        <CountryDetailSheet
          countryCode={selectedFlag.code}
          countryName={selectedFlag.name}
          flagUrl={selectedFlag.flagUrl}
          status={effective[selectedFlag.code] ?? 'none'}
          people={people}
          trips={trips}
          onStatusChange={status =>
            setCountryData(prev => ({ ...prev, [selectedFlag.code]: status }))
          }
          onClose={() => setSelectedFlag(null)}
        />
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    scroll: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: 48 },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: spacing.xl,
    },
    title: { flex: 1, fontSize: 20, fontWeight: '700', color: colors.textPrimary, letterSpacing: -0.3, marginRight: spacing.sm },
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    headerBtn: {
      width: 38,
      height: 38,
      borderRadius: radius.md,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    statGrid: { gap: spacing.md, marginBottom: spacing.xl },
    statRow: { flexDirection: 'row', gap: spacing.md },
    statCard: {
      flex: 1,
      minHeight: 80,
      justifyContent: 'space-between',
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      padding: spacing.md,
    },
    statCardPressable: {
      backgroundColor: colors.glassLight,
      borderColor: colors.glassBorder,
    },
    statLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.xs,
    },
    statLabelLeft: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    statIcon: {
      marginRight: 6,
    },
    statLabel: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
    statChevron: { color: colors.textMuted },
    statValue: { fontSize: 26, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.5 },
    distanceCard: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      padding: spacing.md,
      marginBottom: spacing.xl,
    },
    distanceHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    distanceTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    distanceTitle: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
    distanceHome: { flex: 1, fontSize: 11, color: colors.textMuted, textAlign: 'right' },
    distanceValue: { fontSize: 26, fontWeight: '700', color: colors.contacts, marginTop: spacing.sm, fontVariant: ['tabular-nums'] },
    distanceMeta: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
    distanceEmpty: { fontSize: 13, color: colors.contacts, marginTop: spacing.sm, lineHeight: 19 },
    section: { marginBottom: spacing.xl },
    sectionLabel: {
      fontSize: 11, fontWeight: '600', color: colors.textMuted,
      textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: spacing.md,
      fontVariant: ['tabular-nums'],
    },
    trophyHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    trophyActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    // Toggles the trophy wall to highlight where contacts live instead of
    // visited/want status.
    modeBtn: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      marginBottom: spacing.md,
    },
    modeBtnActive: {
      backgroundColor: colors.contactsTint,
      borderColor: colors.contacts,
    },
    // Small and unlabelled on purpose: a discreet way in, not a banner.
    playBtn: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts,
      marginBottom: spacing.md,
    },
    playBtnText: { fontSize: 11, color: colors.contacts, marginLeft: 2 },
    barRow: {
      marginBottom: 14,
    },
    barMeta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
    barName: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
    barCount: { fontSize: 12, color: colors.textMuted, fontVariant: ['tabular-nums'] },
    barTrack: {
      height: 6,
      backgroundColor: colors.wash,
      borderRadius: 3,
      flexDirection: 'row',
      overflow: 'hidden',
    },
    barFill: { height: '100%', borderRadius: 3 },
    flagGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    flagBadge: {
      width: 36,
      height: 36,
      borderRadius: 18,
      borderWidth: 1.5,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.wash,
    },
    flagBadgeLocked: {
      opacity: 0.3,
      borderColor: colors.hairline,
    },
    flagImage: { width: '100%', height: '100%' },
  });
}

