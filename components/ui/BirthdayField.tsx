import { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import {
  daysUntilBirthday, formatBirthday, formatBirthdayCountdown, formatBirthdayValue,
  parseBirthday,
} from '../../shared/utils/birthdays';
import { daysInMonth, formatISODate, parseISODate } from '../../shared/utils/calendar';
import { todayString } from '../../shared/utils/tripStatus';
import { ColorTokens, fonts, spacing } from '../../theme';
import { DateField } from './DateField';

interface BirthdayFieldProps {
  /** '' when unset, otherwise `--mm-dd`. */
  value: string;
  onChange: (value: string) => void;
}

/**
 * A birthday: a day and a month, with no year anywhere.
 *
 * The calendar underneath can only work in real dates, so this stands the
 * current year in to drive it and strips it back out on the way to storage —
 * and overrides how the field reads, so the stand-in is never shown back as
 * though it were a fact.
 */
export function BirthdayField({ value, onChange }: BirthdayFieldProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const parsed = parseBirthday(value);

  const today = todayString();
  const standInYear = Number(today.slice(0, 4));

  // Clamped, because 29 February is a real birthday but not a real date in
  // three years out of four — and an impossible date would leave the calendar
  // with nothing to open on.
  const dateValue = parsed
    ? formatISODate(
        standInYear,
        parsed.month,
        Math.min(parsed.day, daysInMonth(standInYear, parsed.month))
      )
    : '';

  const handleDateChange = (next: string) => {
    const picked = parseISODate(next);
    onChange(picked ? formatBirthdayValue(picked.month, picked.day) : '');
  };

  const days = daysUntilBirthday(value, today);

  return (
    <View>
      <DateField
        label="Birthday"
        value={dateValue}
        onChange={handleDateChange}
        placeholder="Pick a day and month"
        hideYear
        // Reads from what's actually stored, so a birthday shows as "14 March"
        // rather than "14 March 2026" — the year the calendar underneath had to
        // be given to work at all.
        formatValue={() => formatBirthday(value)}
      />

      {days !== null && (
        <Text style={styles.hint}>🎂 {formatBirthdayCountdown(days).toLowerCase()}</Text>
      )}
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    // Pulled up under the field, whose own marginBottom would otherwise leave
    // the two reading as unrelated rows.
    hint: {
      fontFamily: fonts.body,
      fontSize: 11,
      color: colors.textMuted,
      marginTop: -spacing.sm,
      marginBottom: spacing.sm,
    },
  });
}
