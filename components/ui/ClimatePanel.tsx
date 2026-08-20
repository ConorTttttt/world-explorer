import { useMemo } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import {
  MONTH_LABELS, describeRainfall, driestMonth, getClimateWarnings, rankMonths, wettestMonth,
} from '../../shared/utils/climate';
import { useClimate } from '../../hooks/useClimate';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

interface ClimatePanelProps {
  lat: number | null;
  lng: number | null;
  /** Somewhere to hang the "for <place>" wording. */
  placeName?: string;
}

/**
 * Average weather for a location: a temperature bar per month, the wettest and
 * driest months, and a suggested time to visit.
 *
 * Figures are measured historical averages from Open-Meteo. The "best time"
 * line is the app's own reading of those numbers, so it's labelled as a
 * suggestion rather than stated as fact.
 */
export function ClimatePanel({ lat, lng, placeName }: ClimatePanelProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { normals, loading } = useClimate(lat, lng);

  if (loading) {
    return (
      <View style={styles.placeholder}>
        <ActivityIndicator size="small" color={colors.contacts} />
        <Text style={styles.placeholderText}>Loading average weather…</Text>
      </View>
    );
  }

  // No panel at all when the lookup failed — better than an empty chart or,
  // worse, invented numbers.
  if (!normals) return null;

  const wettest = wettestMonth(normals);
  const driest = driestMonth(normals);
  const best = rankMonths(normals).slice(0, 3);

  const temps = normals.months.map(m => m.tempMeanC);
  const min = Math.min(...temps);
  const max = Math.max(...temps);
  // Guard against a flat span dividing by zero somewhere near the equator.
  const span = Math.max(1, max - min);

  return (
    <View>
      <View style={styles.chart}>
        {normals.months.map(month => {
          const height = 8 + ((month.tempMeanC - min) / span) * 44;
          const warm = month.tempMeanC >= 24;
          const cold = month.tempMeanC <= 8;
          return (
            <View key={month.month} style={styles.barCol}>
              <Text style={styles.barValue}>{Math.round(month.tempMeanC)}</Text>
              <View
                style={[
                  styles.bar,
                  {
                    height,
                    backgroundColor: warm ? colors.want : cold ? colors.contacts : colors.visited,
                  },
                ]}
              />
              <Text style={styles.barLabel}>
                {MONTH_LABELS[month.month - 1].charAt(0)}
              </Text>
            </View>
          );
        })}
      </View>

      <Text style={styles.caption}>
        Average daily temperature (°C), from {normals.years} years of measurements
      </Text>

      <View style={styles.factRow}>
        {!!driest && (
          <View style={styles.fact}>
            <Text style={styles.factLabel}>Driest</Text>
            <Text style={styles.factValue}>{MONTH_LABELS[driest.month - 1]}</Text>
            <Text style={styles.factMeta}>{Math.round(driest.rainfallMm)}mm</Text>
          </View>
        )}
        {!!wettest && (
          <View style={styles.fact}>
            <Text style={styles.factLabel}>Wettest</Text>
            <Text style={styles.factValue}>{MONTH_LABELS[wettest.month - 1]}</Text>
            <Text style={styles.factMeta}>{Math.round(wettest.rainfallMm)}mm</Text>
          </View>
        )}
      </View>

      {best.length > 0 && (
        <View style={styles.bestBox}>
          <Text style={styles.bestLabel}>Best time to visit</Text>
          <Text style={styles.bestValue}>
            {best.map(m => MONTH_LABELS[m.month - 1]).join(' · ')}
          </Text>
          <Text style={styles.bestMeta}>
            {Math.round(best[0].tempMeanC)}°C and {describeRainfall(best[0].rainfallMm)} in{' '}
            {MONTH_LABELS[best[0].month - 1]}
            {placeName ? ` in ${placeName}` : ''} — suggested from temperature and rainfall only
          </Text>
        </View>
      )}

      {normals.months.flatMap(month =>
        getClimateWarnings(month).map(warning => (
          <View key={`${month.month}-${warning.kind}`} style={styles.warning}>
            <Text style={styles.warningText}>
              {warning.kind === 'rain' ? '🌧' : warning.kind === 'heat' ? '🥵' : '🥶'}{' '}
              {MONTH_LABELS[month.month - 1]}: {warning.message}
            </Text>
          </View>
        ))
      )}
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    placeholder: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: spacing.md },
    placeholderText: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },

    chart: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      gap: 2,
    },
    barCol: { flex: 1, alignItems: 'center', gap: 2 },
    barValue: { fontFamily: fonts.body, fontSize: 8, color: colors.textMuted },
    bar: { width: '100%', borderRadius: 3, minHeight: 8 },
    barLabel: { fontFamily: fonts.body, fontSize: 9, color: colors.textMuted },

    caption: {
      fontFamily: fonts.body,
      fontSize: 10,
      color: colors.textMuted,
      marginTop: 6,
    },

    factRow: { flexDirection: 'row', gap: 8, marginTop: spacing.md },
    fact: {
      flex: 1,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    factLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 9,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    factValue: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    factMeta: { fontFamily: fonts.body, fontSize: 10, color: colors.textMuted },

    bestBox: {
      marginTop: 8,
      backgroundColor: colors.visitedTint,
      borderWidth: 0.5,
      borderColor: colors.visited + '55',
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    bestLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 9,
      color: colors.visited,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    bestValue: { fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary, marginTop: 1 },
    bestMeta: { fontFamily: fonts.body, fontSize: 10, color: colors.textMuted, marginTop: 2, lineHeight: 14 },

    warning: {
      marginTop: 6,
      backgroundColor: colors.want + '18',
      borderWidth: 0.5,
      borderColor: colors.want + '55',
      borderRadius: radius.md,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    warningText: { fontFamily: fonts.body, fontSize: 11, color: colors.textSecondary, lineHeight: 15 },
  });
}
