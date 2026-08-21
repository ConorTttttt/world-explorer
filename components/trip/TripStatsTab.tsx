import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { View, Text, StyleSheet, Animated, Image } from 'react-native';
import { useStorage } from '../../hooks/useStorage';
import { useTheme } from '../../hooks/useTheme';
import { Person, Trip } from '../../shared/types';
import { getTripStatsDetail } from '../../shared/utils/tripStatsDetail';
import type { CountryStat, TransportStat } from '../../shared/utils/tripStatsDetail';
import { ColorTokens, fonts, spacing } from '../../theme';

interface TripStatsTabProps {
  trip: Trip;
  /** Reports scrolling to the trip screen's collapsing header. */
  onScroll?: (...args: unknown[]) => void;
  /** Clears the header, which floats over this tab rather than sitting above it. */
  contentPaddingTop?: number;
}

type Styles = ReturnType<typeof createStyles>;

/** Shared glass container, so every section sits on the same surface. */
function Section({ title, styles, children }: {
  title: string;
  styles: Styles;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Empty({ text, styles }: { text: string; styles: Styles }) {
  return <Text style={styles.empty}>{text}</Text>;
}

/**
 * A proportion of the trip, as a filled track. Clamped at both ends: a zero
 * denominator would render NaN%, and rounding on a long trip can push a share
 * a hair past 100.
 */
function Bar({ value, total, color, styles }: {
  value: number;
  total: number;
  color: string;
  styles: Styles;
}) {
  const share = total > 0 ? Math.min(100, Math.max(0, (value / total) * 100)) : 0;
  return (
    <View style={styles.barTrack}>
      <View style={[styles.barFill, { width: `${share}%`, backgroundColor: color }]} />
    </View>
  );
}

function OverviewCard({ value, label, styles, colors }: {
  value: number;
  label: string;
  styles: Styles;
  colors: ColorTokens;
}) {
  return (
    <View style={styles.overviewCard}>
      <Text style={[styles.overviewValue, { color: colors.contacts }]}>{value}</Text>
      <Text style={styles.overviewLabel}>{label}</Text>
    </View>
  );
}

function CountryRow({ country, totalDays, styles, colors }: {
  country: CountryStat;
  totalDays: number;
  styles: Styles;
  colors: ColorTokens;
}) {
  return (
    <View style={styles.row}>
      {country.flagUrl ? (
        <Image
          source={{ uri: country.flagUrl }}
          style={styles.flag}
          // Flags are 4:3; cropping fills the circle rather than squashing them.
          resizeMode="cover"
          accessibilityLabel={country.name}
        />
      ) : (
        <View style={[styles.flag, styles.flagFallback]}>
          <Text style={styles.flagFallbackText}>🌍</Text>
        </View>
      )}

      <Text style={styles.rowLabel} numberOfLines={1}>{country.name}</Text>

      {country.days === null ? (
        // Nothing dated in this country, so there's no length to draw.
        <Text style={styles.rowMeta}>—</Text>
      ) : (
        <View style={styles.rowTrailing}>
          <Bar value={country.days} total={totalDays} color={colors.visited} styles={styles} />
          <Text style={styles.rowMeta}>
            {country.days} {country.days === 1 ? 'day' : 'days'}
          </Text>
        </View>
      )}
    </View>
  );
}

function TransportRow({ stat, totalLegs, styles, colors }: {
  stat: TransportStat;
  totalLegs: number;
  styles: Styles;
  colors: ColorTokens;
}) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowIcon}>{stat.emoji}</Text>
      <Text style={styles.rowLabel} numberOfLines={1}>{stat.label}</Text>
      <View style={styles.rowTrailing}>
        <Bar value={stat.count} total={totalLegs} color={colors.contacts} styles={styles} />
        <Text style={styles.rowMeta}>
          {stat.count} {stat.count === 1 ? 'leg' : 'legs'}
        </Text>
      </View>
    </View>
  );
}

/**
 * Everything the trip's stops add up to: how long it ran, where it went, who
 * came along, and how it got around. All of it derived from the trip itself —
 * nothing here is stored.
 */
export function TripStatsTab({ trip, onScroll, contentPaddingTop = 0 }: TripStatsTabProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [people] = useStorage<Person[]>('we_people', []);

  const stats = useMemo(() => getTripStatsDetail(trip), [trip]);

  // Kept in trip order rather than storage order, and silently skipping ids
  // whose contact has since been deleted.
  const companions = useMemo(
    () =>
      trip.personIds
        .map(id => people.find(person => person.id === id))
        .filter((person): person is Person => !!person),
    [trip.personIds, people]
  );

  /**
   * The headline numbers that are actually numbers.
   *
   * A zero says nothing here — an undated trip reporting "0 Days" is reporting
   * that it has no dates, which the card below already makes obvious. The cards
   * are flex:1, so one or two of them simply share the width.
   */
  const overview = useMemo(
    () =>
      [
        { label: 'Days', value: stats.overview.days },
        { label: 'Countries', value: stats.overview.countries },
        { label: 'Cities', value: stats.overview.cities },
      ].filter(card => card.value > 0),
    [stats.overview.days, stats.overview.countries, stats.overview.cities]
  );

  /** Nothing to summarise at all — not even one stop or one date. */
  const isEmpty =
    overview.length === 0 &&
    stats.countries.length === 0 &&
    stats.cities.length === 0 &&
    companions.length === 0 &&
    stats.transport.length === 0;

  return (
    <Animated.ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingTop: contentPaddingTop + spacing.lg }]}
      onScroll={onScroll}
      scrollEventThrottle={16}
    >
      {overview.length > 0 && (
        <View style={styles.overviewRow}>
          {overview.map(card => (
            <OverviewCard
              key={card.label}
              value={card.value}
              label={card.label}
              styles={styles}
              colors={colors}
            />
          ))}
        </View>
      )}

      {stats.countries.length > 0 && (
        <Section title="Countries Visited" styles={styles}>
          {stats.countries.map(country => (
            <CountryRow
              key={country.code}
              country={country}
              totalDays={stats.allocatedDays}
              styles={styles}
              colors={colors}
            />
          ))}
        </Section>
      )}

      {stats.cities.length > 0 && (
        <Section title="Cities" styles={styles}>
          {stats.cities.map((city, i) => (
            <View key={`${city.label}-${i}`} style={styles.row}>
              <Text style={styles.rowIcon}>📍</Text>
              <Text style={styles.rowLabel} numberOfLines={1}>{city.label}</Text>
              <Text style={styles.rowMeta} numberOfLines={1}>
                {city.countryName}
                {city.days !== null ? ` · ${city.days} ${city.days === 1 ? 'day' : 'days'}` : ''}
              </Text>
            </View>
          ))}
        </Section>
      )}

      {companions.length > 0 && (
        <Section title="People on this trip" styles={styles}>
          {companions.map(person => (
            <View key={person.id} style={styles.row}>
              {person.photoUri ? (
                <Image source={{ uri: person.photoUri }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback]}>
                  <Text style={styles.avatarEmoji}>{person.emoji}</Text>
                </View>
              )}
              <Text style={styles.rowLabel} numberOfLines={1}>{person.name}</Text>
              {!!person.city && !!person.countryName && (
                <Text style={styles.rowMeta} numberOfLines={1}>
                  Met in {person.city}, {person.countryName}
                </Text>
              )}
            </View>
          ))}
        </Section>
      )}

      {stats.transport.length > 0 && (
        <Section title="Transport Used" styles={styles}>
          {stats.transport.map(stat => (
            <TransportRow
              key={stat.mode}
              stat={stat}
              totalLegs={stats.totalLegs}
              styles={styles}
              colors={colors}
            />
          ))}
        </Section>
      )}

      {/* A trip with nothing filled in yet would otherwise be a blank scroll
          with no explanation of what it is waiting for. */}
      {isEmpty && (
        <Empty text="Add stops, dates and companions to this trip and they will be summarised here." styles={styles} />
      )}
    </Animated.ScrollView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    root: { flex: 1 },
    // Deep enough at the bottom that the last section can still be scrolled
    // clear of the map button floating over the corner.
    content: { padding: spacing.lg, paddingBottom: 96, gap: spacing.md },

    overviewRow: { flexDirection: 'row', gap: spacing.md },
    overviewCard: {
      flex: 1,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: 14,
      padding: 14,
      alignItems: 'center',
    },
    overviewValue: { fontFamily: fonts.bodyBold, fontSize: 24 },
    overviewLabel: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textMuted, marginTop: 2 },

    section: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: 14,
      padding: 14,
    },
    sectionTitle: {
      fontFamily: fonts.headingMedium,
      fontSize: 13,
      color: colors.textSecondary,
      marginBottom: spacing.md,
    },

    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
    rowIcon: { fontSize: 14, width: 20, textAlign: 'center' },
    // Shrinks before the trailing figures do, so a long name truncates rather
    // than pushing the day count off the row.
    rowLabel: { flex: 1, minWidth: 0, fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    rowTrailing: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    rowMeta: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },

    barTrack: {
      width: 56,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.wash,
      overflow: 'hidden',
    },
    barFill: { height: '100%', borderRadius: 2 },

    flag: { width: 28, height: 28, borderRadius: 14 },
    flagFallback: {
      backgroundColor: colors.glassLight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    flagFallbackText: { fontSize: 13 },

    avatar: { width: 28, height: 28, borderRadius: 14 },
    avatarFallback: {
      backgroundColor: colors.contactsTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarEmoji: { fontSize: 14 },

    empty: {
      fontFamily: fonts.body,
      fontSize: 13,
      color: colors.textMuted,
      textAlign: 'center',
      paddingVertical: spacing.sm,
    },
  });
}
