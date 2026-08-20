import { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, PanResponder, Pressable, ScrollView, TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  WEEKDAY_LABELS, formatDisplayDate, formatISODate, getMonthGrid, getMonthLabels,
  getMonthName, parseISODate, shiftMonth,
} from '../../shared/utils/calendar';
import { todayString } from '../../shared/utils/tripStatus';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

interface DateFieldProps {
  label: string;
  /** yyyy-mm-dd, or '' for unset. */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /**
   * yyyy-mm-dd whose month the calendar opens on while `value` is still unset.
   * An end date passed the start date opens alongside it rather than on today,
   * which for a trip booked months out is the difference between one tap and a
   * dozen presses of the next-month chevron.
   */
  defaultMonth?: string;
  /**
   * Overrides how the chosen date reads in the field. A birthday is a day and a
   * month, but the calendar still has to work in a real year — this is what
   * stops that stand-in being shown back as fact.
   */
  formatValue?: (value: string) => string;
  /**
   * Takes the year out of the picker entirely, for a date where it means
   * nothing: no year grid, no year in the title, and the chevrons stop at the
   * twelve months. The value handed back still carries the stand-in year, since
   * a calendar can't produce a date without one — it's the caller's to drop.
   */
  hideYear?: boolean;
}

/** Horizontal travel that counts as a month swipe rather than a stray drag. */
const SWIPE_THRESHOLD = 40;

/** How far back the year grid reaches — comfortably past any living birthday. */
const EARLIEST_YEAR = 1900;
/** And how far forward, for trips booked well ahead. */
const YEARS_AHEAD = 10;

/** Whether the calendar body is showing days, months, or the year grid. */
type PickerMode = 'days' | 'months' | 'years';

/**
 * Tap-to-pick date field. Replaces typing yyyy-mm-dd by hand, which was easy to
 * get wrong and needed validating after the fact — a calendar can only produce
 * real dates, so there's nothing left to validate.
 *
 * Months can be reached three ways, cheapest first: swipe the grid sideways,
 * tap the chevrons, or tap the title to jump straight to any month and year.
 */
export function DateField({
  label, value, onChange, placeholder = 'Pick a date', defaultMonth, formatValue,
  hideYear = false,
}: DateFieldProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<PickerMode>('days');

  const today = todayString();
  const monthLabels = useMemo(() => getMonthLabels(), []);

  /**
   * The month to show: whatever is already picked, else the month we were
   * pointed at, else today's. Kept as a function so opening the picker can
   * re-run it — `defaultMonth` often only arrives after the field is mounted,
   * when the start date it mirrors is filled in.
   */
  const resolveMonth = () =>
    parseISODate(value) ?? parseISODate(defaultMonth ?? '') ?? parseISODate(today)!;

  const [view, setView] = useState(() => {
    const start = resolveMonth();
    return { year: start.year, month: start.month };
  });

  const grid = useMemo(() => getMonthGrid(view.year, view.month), [view]);

  const openPicker = () => {
    // Re-sync on open, so reopening after a change starts on the right month.
    const current = resolveMonth();
    setView({ year: current.year, month: current.month });
    setMode('days');
    setOpen(true);
  };

  const select = (day: number) => {
    onChange(formatISODate(view.year, view.month, day));
    setOpen(false);
  };

  const step = (delta: number) => setView(v => shiftMonth(v.year, v.month, delta));

  /**
   * Claims the gesture only once it's clearly horizontal, so tapping a day and
   * scrolling the sheet underneath both still work — the day cells only lose
   * the touch after the finger has travelled sideways.
   */
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dx <= -SWIPE_THRESHOLD) setView(v => shiftMonth(v.year, v.month, 1));
          else if (gesture.dx >= SWIPE_THRESHOLD) setView(v => shiftMonth(v.year, v.month, -1));
        },
      }),
    []
  );

  const shownValue = formatValue ? formatValue(value) : formatDisplayDate(value);

  const showingMonths = mode === 'months';
  const showingYears = mode === 'years';
  // Nothing to step through in the year grid, and nothing a chevron could
  // usefully do to a month list with no year behind it.
  const steppable = !showingYears && !(hideYear && showingMonths);

  /**
   * Newest first, so this year and the last few are at the top where trips
   * live, and you scroll back for a birth year rather than hunting for the
   * present in the middle of a century.
   */
  const years = useMemo(() => {
    const newest = Number(today.slice(0, 4)) + YEARS_AHEAD;
    return Array.from({ length: newest - EARLIEST_YEAR + 1 }, (_, i) => newest - i);
  }, [today]);

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>

      <TouchableOpacity
        style={styles.input}
        onPress={openPicker}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={value ? `${label}: ${shownValue}. Change it.` : `Set ${label}`}
      >
        <Ionicons name="calendar-outline" size={16} color={colors.textMuted} />
        <Text style={[styles.value, !value && { color: colors.textMuted }]} numberOfLines={1}>
          {value ? shownValue : placeholder}
        </Text>
        {!!value && (
          <TouchableOpacity onPress={() => onChange('')} hitSlop={10}>
            <Text style={styles.clear}>✕</Text>
          </TouchableOpacity>
        )}
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} />

        <View style={styles.centerWrap} pointerEvents="box-none">
          <View style={styles.calendar}>
            <View style={styles.calHeader}>
              {/* The spacers keep the title in the same place in the modes that
                  have nothing for the chevrons to step. */}
              {!steppable ? (
                <View style={styles.chevronSpacer} />
              ) : (
                <TouchableOpacity
                  // In month mode the chevrons step a year at a time, so the same
                  // control keeps meaning "one unit of whatever is on show".
                  onPress={() => (showingMonths ? setView(v => ({ ...v, year: v.year - 1 })) : step(-1))}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={showingMonths ? 'Previous year' : 'Previous month'}
                >
                  <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.calTitleBtn}
                // Each tap goes one level out — days to months to years — and
                // from years straight back to the months of the year picked.
                // With the year hidden there are only the two levels to cross.
                onPress={() =>
                  setMode(
                    showingYears ? 'months'
                      : showingMonths ? (hideYear ? 'days' : 'years')
                        : 'months'
                  )
                }
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={
                  showingYears
                    ? 'Back to the months'
                    : showingMonths
                      ? hideYear ? 'Back to the days' : 'Pick a year'
                      : hideYear ? 'Pick a month' : 'Pick a month and year'
                }
                accessibilityState={{ expanded: showingMonths || showingYears }}
              >
                <Text style={styles.calTitle}>
                  {showingYears
                    ? 'Year'
                    : showingMonths
                      ? (hideYear ? 'Month' : view.year)
                      : hideYear ? getMonthName(view.month) : grid.label}
                </Text>
                <Ionicons
                  name={showingMonths || showingYears ? 'chevron-up' : 'chevron-down'}
                  size={13}
                  color={colors.textMuted}
                />
              </TouchableOpacity>

              {!steppable ? (
                <View style={styles.chevronSpacer} />
              ) : (
                <TouchableOpacity
                  onPress={() => (showingMonths ? setView(v => ({ ...v, year: v.year + 1 })) : step(1))}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={showingMonths ? 'Next year' : 'Next month'}
                >
                  <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>

            {showingYears ? (
              <ScrollView style={styles.yearScroll} contentContainerStyle={styles.monthGrid}>
                {years.map(year => {
                  const current = year === view.year;
                  return (
                    <TouchableOpacity
                      key={year}
                      style={[styles.monthCell, current && styles.monthCellActive]}
                      onPress={() => {
                        setView(v => ({ ...v, year }));
                        setMode('months');
                      }}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={String(year)}
                      accessibilityState={{ selected: current }}
                    >
                      <Text style={[styles.monthText, current && styles.monthTextActive]}>
                        {year}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : showingMonths ? (
              <View style={styles.monthGrid}>
                {monthLabels.map((name, i) => {
                  const month = i + 1;
                  const current = month === view.month;
                  return (
                    <TouchableOpacity
                      key={name}
                      style={[styles.monthCell, current && styles.monthCellActive]}
                      onPress={() => {
                        setView(v => ({ ...v, month }));
                        setMode('days');
                      }}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={hideYear ? name : `${name} ${view.year}`}
                      accessibilityState={{ selected: current }}
                    >
                      <Text style={[styles.monthText, current && styles.monthTextActive]}>
                        {name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : (
              <View {...swipe.panHandlers}>
                <View style={styles.weekRow}>
                  {WEEKDAY_LABELS.map((day, i) => (
                    <Text key={i} style={styles.weekday}>{day}</Text>
                  ))}
                </View>

                {grid.weeks.map((week, wi) => (
                  <View key={wi} style={styles.weekRow}>
                    {week.map((day, di) => {
                      if (day === null) return <View key={di} style={styles.cell} />;

                      const iso = formatISODate(view.year, view.month, day);
                      const selected = iso === value;
                      const isToday = iso === today;

                      return (
                        <TouchableOpacity
                          key={di}
                          style={[
                            styles.cell,
                            isToday && !selected && styles.cellToday,
                            selected && styles.cellSelected,
                          ]}
                          onPress={() => select(day)}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={
                            hideYear ? `${day} ${getMonthName(view.month)}` : formatDisplayDate(iso)
                          }
                          accessibilityState={{ selected }}
                        >
                          <Text
                            style={[
                              styles.cellText,
                              isToday && !selected && { color: colors.contacts },
                              selected && styles.cellTextSelected,
                            ]}
                          >
                            {day}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ))}
              </View>
            )}

            <View style={styles.calActions}>
              <TouchableOpacity
                style={styles.calAction}
                onPress={() => {
                  onChange(today);
                  setOpen(false);
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Text style={styles.calActionText}>Today</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.calAction}
                onPress={() => {
                  onChange('');
                  setOpen(false);
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Text style={styles.calActionText}>Clear</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.calAction}
                onPress={() => setOpen(false)}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Text style={[styles.calActionText, { color: colors.contacts }]}>Done</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    field: { marginBottom: spacing.md },
    fieldLabel: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textSecondary,
      marginBottom: 6,
    },
    input: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    value: { flex: 1, fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    clear: { color: colors.textMuted, fontSize: 14 },

    backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.scrim },
    centerWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
    calendar: {
      width: '100%',
      maxWidth: 340,
      backgroundColor: colors.modalBg,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.lg,
      padding: spacing.lg,
    },
    calHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.md,
    },
    calTitleBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      // Widens the target well past the text, since this is now a control
      // rather than a caption.
      paddingHorizontal: spacing.md,
      paddingVertical: 4,
    },
    calTitle: { fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary },
    weekRow: { flexDirection: 'row' },
    weekday: {
      flex: 1,
      textAlign: 'center',
      fontFamily: fonts.bodyMedium,
      fontSize: 10,
      color: colors.textMuted,
      marginBottom: 4,
    },
    // aspectRatio keeps the cells square at any screen width, so the grid can't
    // end up as squashed rectangles on a narrow phone.
    cell: {
      flex: 1,
      aspectRatio: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      margin: 1,
    },
    cellToday: { borderWidth: 0.5, borderColor: colors.contacts + '88' },
    cellSelected: { backgroundColor: colors.contacts },
    cellText: { fontFamily: fonts.body, fontSize: 13, color: colors.textPrimary },
    cellTextSelected: { color: '#fff', fontFamily: fonts.bodyBold },

    // Matches the width of the two chevrons it stands in for, so the title
    // doesn't shift when they're hidden.
    chevronSpacer: { width: 20 },

    // Four across, so the twelve months fill three rows the same width as the
    // day grid they replace.
    monthGrid: { flexDirection: 'row', flexWrap: 'wrap' },
    // Roughly the height of the day grid, so the calendar doesn't resize as the
    // modes change under it.
    yearScroll: { height: 232 },
    monthCell: {
      width: '25%',
      paddingVertical: 14,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
    },
    monthCellActive: { backgroundColor: colors.contactsTint },
    monthText: { fontFamily: fonts.body, fontSize: 13, color: colors.textPrimary },
    monthTextActive: { fontFamily: fonts.bodyBold, color: colors.contacts },

    calActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
    },
    calAction: { paddingHorizontal: 12, paddingVertical: 6 },
    calActionText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 13,
      color: colors.textSecondary,
    },
  });
}
