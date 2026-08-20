import { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import {
  MONTH_LABELS, describeMonth, getClimateWarnings, getMonth,
} from '../../shared/utils/climate';
import { parseISODate } from '../../shared/utils/calendar';
import { useClimate } from '../../hooks/useClimate';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

interface ExpectedWeatherProps {
  lat: number | null;
  lng: number | null;
  /** yyyy-mm-dd; only the month is used, since these are seasonal averages. */
  date: string;
}

/**
 * "Expected weather: 22°C, mostly dry" for a stop, plus a warning if that time
 * of year is a washout or dangerously hot.
 *
 * Historical averages for the month, not a forecast — a real forecast only
 * exists a couple of weeks out, and trips get planned much further ahead.
 */
export function ExpectedWeather({ lat, lng, date }: ExpectedWeatherProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const parsed = parseISODate(date);
  // Only look anything up once there's a date to look up for.
  const { normals, loading } = useClimate(parsed ? lat : null, parsed ? lng : null);

  if (!parsed || loading || !normals) return null;

  const month = getMonth(normals, parsed.month);
  if (!month) return null;

  const warnings = getClimateWarnings(month);

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Text style={styles.label}>Expected weather</Text>
        <Text style={styles.value}>{describeMonth(month)}</Text>
      </View>
      <Text style={styles.meta}>
        {MONTH_LABELS[parsed.month - 1]} average, from {normals.years} years of records
      </Text>

      {warnings.map(warning => (
        <View key={warning.kind} style={styles.warning}>
          <Text style={styles.warningText}>
            {warning.kind === 'rain' ? '🌧' : warning.kind === 'heat' ? '🥵' : '🥶'}{' '}
            {warning.message}
          </Text>
        </View>
      ))}
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    wrap: {
      marginBottom: spacing.md,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    label: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    value: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    meta: { fontFamily: fonts.body, fontSize: 10, color: colors.textMuted, marginTop: 2 },
    warning: {
      marginTop: 8,
      backgroundColor: colors.want + '18',
      borderWidth: 0.5,
      borderColor: colors.want + '55',
      borderRadius: radius.sm,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    warningText: { fontFamily: fonts.body, fontSize: 11, color: colors.textSecondary, lineHeight: 15 },
  });
}
