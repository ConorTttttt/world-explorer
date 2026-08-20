import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import DateTimePicker from '@react-native-community/datetimepicker';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { getJetlagProfile, useUserSettings } from '../../hooks/useExpenses';
import { useTheme } from '../../hooks/useTheme';
import { Chronotype, JetlagUserProfile } from '../../shared/types';
import {
  clearJetlagPlan, minutesToTime, parseTimeToMinutes, roundToQuarterHour,
} from '../../shared/utils/jetlag';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

type Styles = ReturnType<typeof createStyles>;

/** Which time row the picker is currently editing. */
type PickerTarget = 'wake' | 'sleep';

const CHRONOTYPES: { value: Chronotype; emoji: string; label: string; hint: string }[] = [
  { value: 'early', emoji: '🌅', label: 'Early bird', hint: 'Wakes naturally before 6:30am' },
  { value: 'neutral', emoji: '🌤️', label: 'Neutral', hint: 'Wakes naturally 6:30–8am' },
  { value: 'late', emoji: '🌙', label: 'Night owl', hint: 'Wakes naturally after 8am' },
];

/** "07:00" → "7:00 AM", or "07:00" where the locale runs on a 24-hour clock. */
function formatClockLabel(time: string): string {
  const minutes = parseTimeToMinutes(time);
  return new Date(Date.UTC(2000, 0, 1, Math.floor(minutes / 60), minutes % 60))
    .toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
}

/** An HH:MM string as a Date the picker can open on. */
function toPickerTime(time: string): Date {
  const minutes = parseTimeToMinutes(time);
  const date = new Date();
  date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return date;
}

/* -------------------------------------------------------------------------- */

function Section({ label, children, styles }: {
  label: string;
  children: ReactNode;
  styles: Styles;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>{label}</Text>
      {children}
    </View>
  );
}

function TimeRow({ label, value, onPress, styles }: {
  label: string;
  value: string;
  onPress: () => void;
  styles: Styles;
}) {
  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${formatClockLabel(value)}. Change it.`}
    >
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{formatClockLabel(value)}</Text>
    </TouchableOpacity>
  );
}

/* -------------------------------------------------------------------------- */

export default function JetlagSettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { tripId } = useLocalSearchParams<{ tripId?: string }>();
  const [settings, setSettings, settingsLoaded] = useUserSettings();

  const [draft, setDraft] = useState<JetlagUserProfile>(() => getJetlagProfile(settings));
  const [picker, setPicker] = useState<PickerTarget | null>(null);

  /**
   * Settings arrive from storage after the first paint, so the draft is seeded
   * again once they land — but only that first time, or every keystroke of an
   * edit would be overwritten by what is still saved.
   */
  const seededRef = useRef(false);
  useEffect(() => {
    if (seededRef.current || !settingsLoaded) return;
    seededRef.current = true;
    setDraft(getJetlagProfile(settings));
  }, [settings, settingsLoaded]);

  const handleTimeChange = useCallback(
    (event: { type: string }, selected?: Date) => {
      const target = picker;
      // Android's dialog closes itself; leaving this to the caller keeps both
      // platforms on one code path.
      setPicker(Platform.OS === 'ios' ? picker : null);
      if (event.type !== 'set' || !selected || !target) return;

      // Snapped here as well as in the plan, so the value stored and shown back
      // is the same one the schedule will be built from.
      const time = roundToQuarterHour(
        minutesToTime(selected.getHours() * 60 + selected.getMinutes())
      );
      setDraft(prev =>
        target === 'wake' ? { ...prev, usualWakeTime: time } : { ...prev, usualSleepTime: time }
      );
    },
    [picker]
  );

  const handleSave = useCallback(async () => {
    setSettings(prev => ({ ...prev, jetlagProfile: draft }));

    // The plan screen reuses anything saved in the last 24 hours, so the cached
    // plan has to go or the new profile wouldn't show up until tomorrow.
    if (tripId) await clearJetlagPlan(tripId);

    router.back();
  }, [draft, router, setSettings, tripId]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="Jetlag Profile"
        onBack={() => router.back()}
        right={
          <TouchableOpacity
            onPress={() => {
              handleSave().catch(console.error);
            }}
            hitSlop={8}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Save profile and regenerate the plan"
          >
            <Text style={styles.saveText}>Save & Regenerate</Text>
          </TouchableOpacity>
        }
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.intro}>
          These settings are used to personalise your jetlag plan based on your natural sleep
          schedule.
        </Text>

        <Section label="Sleep Schedule" styles={styles}>
          <View style={styles.rows}>
            <TimeRow
              label="Usual wake time"
              value={draft.usualWakeTime}
              onPress={() => setPicker('wake')}
              styles={styles}
            />
            <TimeRow
              label="Usual sleep time"
              value={draft.usualSleepTime}
              onPress={() => setPicker('sleep')}
              styles={styles}
            />
          </View>
        </Section>

        <Section label="I am a..." styles={styles}>
          <View style={styles.cardRow}>
            {CHRONOTYPES.map(option => {
              const active = draft.chronotype === option.value;
              return (
                <TouchableOpacity
                  key={option.value}
                  style={[styles.typeCard, active && styles.typeCardActive]}
                  onPress={() => setDraft(prev => ({ ...prev, chronotype: option.value }))}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`${option.label}. ${option.hint}`}
                  accessibilityState={{ selected: active }}
                >
                  <Text style={styles.typeEmoji}>{option.emoji}</Text>
                  <Text style={[styles.typeLabel, active && { color: colors.contacts }]}>
                    {option.label}
                  </Text>
                  <Text style={styles.typeHint}>{option.hint}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Section>

        <Section label="Melatonin" styles={styles}>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Include melatonin recommendations</Text>
            <Switch
              value={draft.melatoninAvailable}
              onValueChange={next => setDraft(prev => ({ ...prev, melatoninAvailable: next }))}
              trackColor={{ false: colors.wash, true: colors.contactsTint }}
              thumbColor={draft.melatoninAvailable ? colors.contacts : colors.textMuted}
              ios_backgroundColor={colors.wash}
              accessibilityLabel="Include melatonin recommendations"
            />
          </View>
          <Text style={styles.note}>
            Melatonin (0.5mg) can help shift your body clock. These are evidence-based
            recommendations but consult your doctor if you take other medications.
          </Text>
        </Section>

        <View style={styles.disclaimer}>
          <Text style={styles.disclaimerTitle}>⚕️ Medical Notice</Text>
          <Text style={styles.disclaimerBody}>
            This plan is based on published circadian rhythm research and is for informational
            purposes only. It is not medical advice. Consult a doctor before taking melatonin,
            especially if you are pregnant, take medications, or have a medical condition.
          </Text>
        </View>
      </ScrollView>

      {/* Native dialog on Android, inline spinner on iOS — outside the scroll
          view either way, so it isn't clipped by it. */}
      {!!picker && (
        <DateTimePicker
          value={toPickerTime(picker === 'wake' ? draft.usualWakeTime : draft.usualSleepTime)}
          mode="time"
          display="default"
          // Honoured by the iOS spinner; Android's clock dialog ignores it,
          // which is why the value is rounded on the way out regardless.
          minuteInterval={15}
          onChange={handleTimeChange}
        />
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    scroll: { padding: spacing.xl, paddingBottom: 48 },
    saveText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.contacts },

    intro: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 19,
      color: colors.textMuted,
      marginBottom: spacing.xl,
    },

    section: { marginBottom: spacing.xl },
    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.md,
    },
    rows: { gap: spacing.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: 15,
    },
    // flex:1 so the label takes the slack and pins the trailing control right.
    rowLabel: { flex: 1, fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    rowValue: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.contacts },

    cardRow: { flexDirection: 'row', gap: spacing.sm },
    typeCard: {
      flex: 1,
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.lg,
    },
    typeCardActive: { borderWidth: 1, borderColor: colors.contacts, backgroundColor: colors.contactsTint },
    // Android clips tall glyphs without an explicit lineHeight.
    typeEmoji: { fontSize: 24, lineHeight: 30 },
    typeLabel: {
      fontFamily: fonts.headingMedium,
      fontSize: 13,
      color: colors.textPrimary,
      textAlign: 'center',
    },
    typeHint: {
      fontFamily: fonts.body,
      fontSize: 11,
      lineHeight: 15,
      color: colors.textMuted,
      textAlign: 'center',
    },

    note: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textMuted,
      marginTop: spacing.md,
    },

    disclaimer: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.wantTint,
      borderRadius: radius.lg,
      padding: spacing.lg,
      gap: 6,
    },
    disclaimerTitle: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    disclaimerBody: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textMuted,
    },
  });
}
