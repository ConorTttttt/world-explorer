import { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { getJetlagProfile, useUserSettings } from '../../hooks/useExpenses';
import { useStorage } from '../../hooks/useStorage';
import { useTheme } from '../../hooks/useTheme';
import {
  JetlagDay, JetlagPlan, JetlagRecommendation, JetlagUserProfile, RecommendationType,
  Trip, TripPlace,
} from '../../shared/types';
import { formatWeekdayDate } from '../../shared/utils/calendar';
import { getCountryOptions } from '../../shared/utils/countries';
import { generateJetlagPlan, loadJetlagPlan, saveJetlagPlan } from '../../shared/utils/jetlag';
import { todayString } from '../../shared/utils/tripStatus';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

/**
 * How long a generated plan is reused before being rebuilt. A day, because the
 * plan is anchored to today: the "TODAY" marker and which days are still ahead
 * both go stale at midnight, and rebuilding costs nothing.
 */
const PLAN_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const PRE_TRIP_OPTIONS: JetlagUserProfile['preTripDays'][] = [3, 4, 5];

type Styles = ReturnType<typeof createStyles>;

/** What the screen has settled on after trying to build a plan. */
type Status = 'loading' | 'ready' | 'not_needed' | 'no_destination' | 'no_trip';

/* -------------------------------------------------------------------------- */
/* Plan inputs                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * The ADM0_A3 code for a country the user named in settings. Matched on the
 * same ADMIN field the pickers list, so whatever they chose there resolves
 * here; null when it doesn't match anything, which the summary card owns up to
 * rather than quietly planning against UTC.
 */
function findCountryCode(countryName: string): string | null {
  const wanted = countryName.trim().toLowerCase();
  if (!wanted) return null;
  return getCountryOptions().find(c => c.name.toLowerCase() === wanted)?.code ?? null;
}

/**
 * Which stop the plan is built for: the first country stop still ahead, else
 * the first stop of the trip. A multi-country trip only gets one plan, and the
 * flight that actually causes the jetlag is the one out to the first stop —
 * later hops are usually short enough not to need their own schedule.
 */
function pickDestination(trip: Trip, today: string): TripPlace | null {
  const upcoming = trip.places.find(p => p.type === 'country' && !!p.date && p.date >= today);
  return upcoming ?? trip.places[0] ?? null;
}

/**
 * Whether a saved plan was built from the sleep schedule now in settings.
 *
 * Age alone isn't enough to decide a stored plan is still usable: changing the
 * profile has to invalidate it immediately, and this is also what stops a
 * just-changed pre-trip length being overwritten by the plan still sitting in
 * storage from a second earlier.
 */
function matchesProfile(plan: JetlagPlan, profile: JetlagUserProfile): boolean {
  const saved = plan.profile;
  return (
    !!saved &&
    saved.usualWakeTime === profile.usualWakeTime &&
    saved.usualSleepTime === profile.usualSleepTime &&
    saved.chronotype === profile.chronotype &&
    saved.melatoninAvailable === profile.melatoninAvailable &&
    saved.preTripDays === profile.preTripDays
  );
}

/* -------------------------------------------------------------------------- */
/* Colour mapping                                                              */
/* -------------------------------------------------------------------------- */

function severityColor(severity: JetlagPlan['severity'], colors: ColorTokens): string {
  if (severity === 'mild') return colors.visited;
  if (severity === 'moderate') return colors.want;
  return colors.danger;
}

const PHASE_LABELS: Record<JetlagDay['phase'], string> = {
  pre_trip: 'PREP',
  departure: 'DEPART',
  in_flight: 'FLIGHT',
  arrival: 'ARRIVE',
  recovery: 'RECOVER',
};

/** Recovery is the same green as arrival, dimmed — it's the tail of one phase. */
function phaseStyle(
  phase: JetlagDay['phase'],
  colors: ColorTokens
): { color: string; opacity: number } {
  switch (phase) {
    case 'departure':
      return { color: colors.want, opacity: 1 };
    case 'in_flight':
      return { color: colors.contacts, opacity: 1 };
    case 'arrival':
      return { color: colors.visited, opacity: 1 };
    case 'recovery':
      return { color: colors.visited, opacity: 0.7 };
    default:
      return { color: colors.textMuted, opacity: 1 };
  }
}

/**
 * The wash behind each step's glyph. Grouped by what the step does rather than
 * by its name: anything about being awake or bright is amber, anything about
 * sleep is blue, and the two "keep it dark" types take the neutral wash so they
 * read as the absence of light.
 */
function tintFor(type: RecommendationType, colors: ColorTokens): string {
  switch (type) {
    case 'seek_light':
    case 'avoid_caffeine':
    case 'on_plane_awake':
    case 'wake':
      return colors.wantTint;
    case 'sleep':
    case 'on_plane_sleep':
      return colors.contactsTint;
    case 'melatonin':
      return colors.routeTint;
    default:
      return colors.wash;
  }
}

/** Times on the plane are already stated on the destination clock. */
const TIMEZONE_LABELS: Record<JetlagRecommendation['timezone'], string> = {
  home: 'home',
  destination: 'dest',
  plane: 'dest',
};

/* -------------------------------------------------------------------------- */
/* Pieces                                                                      */
/* -------------------------------------------------------------------------- */

function SummaryCard({ plan, homeCity, homeUnknown, styles, colors }: {
  plan: JetlagPlan;
  homeCity: string;
  homeUnknown: boolean;
  styles: Styles;
  colors: ColorTokens;
}) {
  const accent = severityColor(plan.severity, colors);
  const arrow = plan.direction === 'east' ? '→' : '←';

  return (
    <View style={styles.summary}>
      <Text style={styles.summaryRoute} numberOfLines={2}>
        {homeCity || 'Home'} {arrow} {plan.destinationName}
      </Text>

      <View style={styles.summaryShiftRow}>
        <Text style={styles.summaryShift}>
          {arrow} {plan.hoursToShift} hour{plan.hoursToShift === 1 ? '' : 's'} {plan.direction}
        </Text>
        <Text style={[styles.severityBadge, { color: accent, backgroundColor: `${accent}22` }]}>
          {plan.severity.toUpperCase()}
        </Text>
      </View>

      <Text style={styles.summaryMeta}>
        Est. recovery: {plan.estimatedRecoveryDays} day
        {plan.estimatedRecoveryDays === 1 ? '' : 's'}
      </Text>
      <Text style={styles.summaryMeta}>
        Your body clock minimum: {plan.temperatureMinimum} home time
      </Text>

      {homeUnknown && (
        <Text style={styles.summaryWarning}>
          Home timezone assumed UTC — set your home country in Settings for an accurate plan.
        </Text>
      )}
    </View>
  );
}

function PreTripPicker({ selected, onSelect, styles, colors }: {
  selected: JetlagUserProfile['preTripDays'];
  onSelect: (days: JetlagUserProfile['preTripDays']) => void;
  styles: Styles;
  colors: ColorTokens;
}) {
  return (
    <View style={styles.chipSection}>
      <Text style={styles.chipLabel}>Start plan</Text>
      <View style={styles.chipRow}>
        {PRE_TRIP_OPTIONS.map(days => {
          const active = days === selected;
          return (
            <TouchableOpacity
              key={days}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => onSelect(days)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Start ${days} days before departure`}
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.chipText, active && { color: colors.contacts }]}>
                {days} days before
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

function RecommendationRow({ rec, dayTimezone, styles, colors }: {
  rec: JetlagRecommendation;
  dayTimezone: JetlagDay['activeTimezone'];
  styles: Styles;
  colors: ColorTokens;
}) {
  // Only flagged when it differs from the clock the rest of the day is on —
  // departure day mixes the two, and an unlabelled 15:00 there is a trap.
  const zone = TIMEZONE_LABELS[rec.timezone];
  const showZone = zone !== TIMEZONE_LABELS[dayTimezone];

  return (
    <View style={[styles.rec, rec.priority === 'high' && styles.recHigh]}>
      <View style={styles.recTimeCol}>
        <Text style={styles.recTime}>{rec.time}</Text>
        {showZone && <Text style={styles.recZone}>{zone}</Text>}
      </View>

      <View style={[styles.recEmoji, { backgroundColor: tintFor(rec.type, colors) }]}>
        <Text style={styles.recEmojiText}>{rec.emoji}</Text>
      </View>

      <View style={styles.recText}>
        <Text style={styles.recTitle}>{rec.title}</Text>
        <Text style={styles.recDesc}>{rec.description}</Text>
      </View>
    </View>
  );
}

function DaySection({ day, isToday, styles, colors }: {
  day: JetlagDay;
  isToday: boolean;
  styles: Styles;
  colors: ColorTokens;
}) {
  const phase = phaseStyle(day.phase, colors);

  return (
    <View style={styles.day}>
      <View style={[styles.dayHeader, isToday && styles.dayHeaderToday]}>
        <View style={styles.dayHeaderText}>
          <View style={styles.dayDateRow}>
            <Text style={styles.dayDate}>{formatWeekdayDate(day.date)}</Text>
            {isToday && <Text style={styles.todayBadge}>TODAY</Text>}
          </View>
          <Text style={styles.dayLabel}>{day.label}</Text>
        </View>

        <Text style={[styles.phaseBadge, { color: phase.color, opacity: phase.opacity }]}>
          {PHASE_LABELS[day.phase]}
        </Text>
      </View>

      <Text style={styles.daySummary}>{day.summary}</Text>
      <Text style={styles.dayTargets}>
        😴 Sleep {day.sleepTarget} · ⏰ Wake {day.wakeTarget}
      </Text>

      <View style={styles.recs}>
        {day.recommendations.map((rec, index) => (
          <RecommendationRow
            key={`${rec.type}-${rec.time}-${index}`}
            rec={rec}
            dayTimezone={day.activeTimezone}
            styles={styles}
            colors={colors}
          />
        ))}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */

export default function JetlagPlanScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { tripId } = useLocalSearchParams<{ tripId?: string }>();
  const [trips, , tripsLoaded] = useStorage<Trip[]>('we_trips', []);
  const [settings, setSettings, settingsLoaded] = useUserSettings();

  const trip = tripId ? trips.find(t => t.id === tripId) ?? null : null;
  const profile = useMemo(() => getJetlagProfile(settings), [settings]);

  const [plan, setPlan] = useState<JetlagPlan | null>(null);
  const [status, setStatus] = useState<Status>('loading');

  const homeCode = useMemo(() => findCountryCode(settings.homeCountry ?? ''), [settings.homeCountry]);

  /**
   * Builds a plan from the trip and the current profile, with `preTripDays`
   * passed in so the chips can preview a different ramp without having to save
   * the profile first.
   */
  const buildPlan = useCallback(
    (preTripDays: JetlagUserProfile['preTripDays']): JetlagPlan | null => {
      if (!trip) return null;

      const today = todayString();
      const destination = pickDestination(trip, today);
      if (!destination) return null;

      // A trip with no dates still deserves a plan, so today stands in for the
      // departure — the shape of the schedule is the same either way.
      const departureDate = trip.startDate || destination.date || today;
      const arrivalDate = destination.date || departureDate;

      return generateJetlagPlan({
        tripId: trip.id,
        departureDate,
        arrivalDate,
        homeCountryCode: homeCode ?? '',
        destinationCountryCode: destination.countryCode,
        destinationName: destination.label || destination.countryName,
        profile: { ...profile, preTripDays },
      });
    },
    [homeCode, profile, trip]
  );

  /**
   * Shows the saved plan when there is a recent one, and builds one when there
   * isn't. Runs on every focus rather than once on mount: the settings screen
   * clears the saved plan when the profile changes, and coming back here is
   * what has to notice.
   */
  const resolvePlan = useCallback(
    async (isActive: () => boolean) => {
      if (!tripsLoaded || !settingsLoaded) return;
      if (!trip) {
        setStatus('no_trip');
        return;
      }

      // Separated from the null plan below so a trip with nowhere to go isn't
      // told its destination is in the same timezone.
      if (!pickDestination(trip, todayString())) {
        setStatus('no_destination');
        return;
      }

      const cached = await loadJetlagPlan(trip.id);
      if (!isActive()) return;

      const reusable =
        !!cached &&
        Date.now() - Date.parse(cached.generatedAt) < PLAN_MAX_AGE_MS &&
        matchesProfile(cached, profile);

      if (reusable && cached) {
        setPlan(cached);
        setStatus('ready');
        return;
      }

      const next = buildPlan(profile.preTripDays);
      if (!next) {
        setPlan(null);
        setStatus('not_needed');
        return;
      }

      setPlan(next);
      setStatus('ready');
      saveJetlagPlan(next).catch(console.error);
    },
    [buildPlan, profile, settingsLoaded, trip, tripsLoaded]
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      resolvePlan(() => active).catch(console.error);
      return () => {
        active = false;
      };
    }, [resolvePlan])
  );

  const handlePreTripDays = useCallback(
    (days: JetlagUserProfile['preTripDays']) => {
      setSettings(prev => ({
        ...prev,
        jetlagProfile: { ...getJetlagProfile(prev), preTripDays: days },
      }));

      const next = buildPlan(days);
      if (!next) {
        setPlan(null);
        setStatus('not_needed');
        return;
      }

      setPlan(next);
      setStatus('ready');
      saveJetlagPlan(next).catch(console.error);
    },
    [buildPlan, setSettings]
  );

  const today = todayString();

  const showPreTripPicker =
    !!plan && today < plan.departureDate && plan.days.some(d => d.phase === 'pre_trip');

  const header = (
    <ScreenHeader
      title="Jetlag Plan"
      onBack={() => router.back()}
      right={
        <TouchableOpacity
          onPress={() =>
            router.push({ pathname: '/trip/jetlag-settings', params: { tripId: tripId ?? '' } })
          }
          hitSlop={8}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Jetlag profile settings"
        >
          <Text style={styles.gear}>⚙️</Text>
        </TouchableOpacity>
      }
    />
  );

  if (status === 'loading') {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {header}
        <View style={styles.centre}>
          <ActivityIndicator color={colors.textMuted} />
          <Text style={styles.centreText}>Working out your plan…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (status === 'no_trip') {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {header}
        <View style={styles.centre}>
          <Text style={styles.stateEmoji}>🧭</Text>
          <Text style={styles.stateTitle}>Trip not found</Text>
          <Text style={styles.stateBody}>
            This trip may have been deleted. Go back and pick another one.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (status === 'no_destination') {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {header}
        <View style={styles.centre}>
          <Text style={styles.stateEmoji}>📍</Text>
          <Text style={styles.stateTitle}>No destination yet</Text>
          <Text style={styles.stateBody}>
            Add a stop to this trip and the plan can work out the timezone shift.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (status === 'not_needed' || !plan) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {header}
        <View style={styles.centre}>
          <Text style={styles.stateEmoji}>✅</Text>
          <Text style={styles.stateTitle}>No jetlag plan needed</Text>
          <Text style={styles.stateBody}>
            Your destination is in the same or a very similar timezone. No clock adjustment is
            required.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {header}

      <ScrollView contentContainerStyle={styles.scroll}>
        <SummaryCard
          plan={plan}
          homeCity={settings.homeCity}
          homeUnknown={!homeCode}
          styles={styles}
          colors={colors}
        />

        {showPreTripPicker && (
          <PreTripPicker
            selected={profile.preTripDays}
            onSelect={handlePreTripDays}
            styles={styles}
            colors={colors}
          />
        )}

        {plan.days.map((day, index) => (
          <View key={`${day.date}-${day.phase}-${index}`}>
            {index > 0 && <View style={styles.divider} />}
            <DaySection
              day={day}
              isToday={day.date === today}
              styles={styles}
              colors={colors}
            />
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    scroll: { padding: spacing.xl, paddingBottom: 48 },
    gear: { fontSize: 18, lineHeight: 22 },

    centre: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.md,
      padding: spacing.xxl,
    },
    centreText: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },
    // Android clips tall glyphs without an explicit lineHeight.
    stateEmoji: { fontSize: 44, lineHeight: 52 },
    stateTitle: { fontFamily: fonts.heading, fontSize: 18, color: colors.textPrimary },
    stateBody: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      textAlign: 'center',
    },

    summary: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.lg,
      padding: spacing.lg,
      gap: 6,
    },
    summaryRoute: { fontFamily: fonts.heading, fontSize: 17, color: colors.textPrimary },
    summaryShiftRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      marginTop: 2,
    },
    summaryShift: {
      flex: 1,
      minWidth: 0,
      fontFamily: fonts.headingMedium,
      fontSize: 15,
      color: colors.textSecondary,
      textTransform: 'capitalize',
    },
    severityBadge: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      letterSpacing: 0.6,
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 4,
      overflow: 'hidden',
    },
    summaryMeta: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
    summaryWarning: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 17,
      color: colors.want,
      marginTop: 2,
    },

    chipSection: { marginTop: spacing.xl, gap: spacing.sm },
    chipLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    chipRow: { flexDirection: 'row', gap: spacing.sm },
    chip: {
      flex: 1,
      alignItems: 'center',
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      paddingVertical: 9,
    },
    chipActive: { backgroundColor: colors.contactsTint, borderColor: colors.contacts },
    chipText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.textSecondary },

    divider: {
      height: 0.5,
      backgroundColor: colors.hairline,
      marginVertical: spacing.lg,
    },

    day: { marginTop: spacing.xl },
    dayHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    // The bar marks today down the whole header block, so it's findable when
    // the list is scrolled to an arbitrary point.
    dayHeaderToday: {
      borderLeftWidth: 3,
      borderLeftColor: colors.contacts,
      paddingLeft: spacing.md,
      marginLeft: -spacing.md + 3,
    },
    dayHeaderText: { flex: 1, minWidth: 0 },
    dayDateRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    dayDate: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
    todayBadge: {
      fontFamily: fonts.bodyBold,
      fontSize: 9,
      letterSpacing: 0.6,
      color: colors.contacts,
    },
    dayLabel: {
      fontFamily: fonts.headingMedium,
      fontSize: 15,
      color: colors.textPrimary,
      marginTop: 1,
    },
    phaseBadge: { fontFamily: fonts.bodyBold, fontSize: 9, letterSpacing: 0.6, marginTop: 3 },

    daySummary: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 19,
      fontStyle: 'italic',
      color: colors.textSecondary,
      marginTop: 6,
    },
    dayTargets: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 4 },

    recs: { marginTop: spacing.md, gap: spacing.sm },
    rec: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    // High-priority steps are the ones the plan actually turns on, so they get
    // a spine down the left rather than only a louder tint.
    recHigh: {
      borderLeftWidth: 3,
      borderLeftColor: colors.contacts,
      borderRadius: 2,
      paddingLeft: spacing.sm,
      marginLeft: -spacing.sm - 3,
    },
    recTimeCol: { width: 48 },
    recTime: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textMuted,
      // The app has no monospace face loaded, so tabular figures are what keeps
      // the column of times aligned.
      fontVariant: ['tabular-nums'],
      marginTop: 7,
    },
    recZone: { fontFamily: fonts.body, fontSize: 9, color: colors.textMuted, opacity: 0.8 },
    recEmoji: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    recEmojiText: { fontSize: 15, lineHeight: 19 },
    recText: { flex: 1, minWidth: 0, paddingTop: 2 },
    recTitle: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary },
    recDesc: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 17,
      color: colors.textMuted,
      marginTop: 2,
    },
  });
}
