import { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { MONTH_LABELS, describeMonth, describeRainfall, getMonth } from '../../shared/utils/climate';
import { parseISODate } from '../../shared/utils/calendar';
import { useActualWeather, useClimate } from '../../hooks/useClimate';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

interface StopWeatherProps {
  lat: number;
  lng: number;
  /** yyyy-mm-dd for the stop, or '' if undated. */
  date: string;
  /**
   * Look up what the weather actually did, rather than the seasonal average.
   * Only worth doing once a trip is over and the date is in the past.
   */
  useActual: boolean;
}

/**
 * Weather line under a stop on the trip timeline: what it actually did if the
 * trip has happened, otherwise what's typical for that time of year.
 */
export function StopWeather({ lat, lng, date, useActual }: StopWeatherProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const parsed = parseISODate(date);
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lng);

  // Actuals are per-day, so they need a date; normals only need the month.
  const actualState = useActualWeather(
    useActual && parsed && hasPoint ? lat : null,
    useActual && parsed && hasPoint ? lng : null,
    useActual && parsed ? date : null,
    useActual && parsed ? date : null
  );

  const climateState = useClimate(
    !useActual && parsed && hasPoint ? lat : null,
    !useActual && parsed && hasPoint ? lng : null
  );

  if (!parsed || !hasPoint) return null;

  if (useActual) {
    const { weather } = actualState;
    if (!weather) return null;
    return (
      <View style={styles.row}>
        <Text style={styles.badge}>Actual</Text>
        <Text style={styles.text}>
          {Math.round(weather.tempMeanC)}°C, high {Math.round(weather.tempMaxC)}°C
          {weather.rainfallMm >= 1 ? `, ${Math.round(weather.rainfallMm)}mm rain` : ', no rain'}
        </Text>
      </View>
    );
  }

  const { normals } = climateState;
  if (!normals) return null;
  const month = getMonth(normals, parsed.month);
  if (!month) return null;

  return (
    <View style={styles.row}>
      <Text style={[styles.badge, styles.badgeTypical]}>Typical</Text>
      <Text style={styles.text}>
        {describeMonth(month)} in {MONTH_LABELS[parsed.month - 1]}
      </Text>
    </View>
  );
}

/** Exported for the timeline's summary line. */
export { describeRainfall };

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
    badge: {
      fontFamily: fonts.bodyBold,
      fontSize: 8,
      letterSpacing: 0.5,
      textTransform: 'uppercase',
      color: colors.visited,
      backgroundColor: colors.visitedTint,
      borderRadius: radius.full,
      paddingHorizontal: 6,
      paddingVertical: 2,
      overflow: 'hidden',
    },
    badgeTypical: { color: colors.contacts, backgroundColor: colors.contactsTint },
    text: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, flexShrink: 1 },
  });
}
