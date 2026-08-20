import AsyncStorage from '@react-native-async-storage/async-storage';

import baseOffsetsRaw from '../data/timezones.json';
import {
  Chronotype,
  JetlagDay,
  JetlagPlan,
  JetlagRecommendation,
  JetlagUserProfile,
  RecommendationType,
} from '../types';
import { isValidDateString } from './dates';

/**
 * The jetlag plan generator.
 *
 * Two ideas carry the whole file. The first is the circadian temperature
 * minimum: light in the hours *after* it advances the body clock (useful going
 * east) and light *before* it delays the clock (useful going west), which is
 * why every light recommendation here is placed relative to that point rather
 * than to a wall-clock hour. The second is that the clock only moves about an
 * hour and a half a day — so a plan is a ramp, not a switch, and the pre-trip
 * days exist to spend part of the shift while still at home.
 *
 * Everything is pure except the two AsyncStorage helpers at the end, and the
 * offsets are integer hours: the half-hour zones (India, Iran, Nepal) round to
 * the hour, which is well inside the precision a sleep schedule can act on.
 */

const BASE_OFFSETS = baseOffsetsRaw as Record<string, number>;

const MINUTES_PER_DAY = 1440;
const MS_PER_DAY = 86_400_000;

/**
 * Countries observing northern-hemisphere summer time. Kept as a flat list
 * rather than a full tz database because the app ships offline and the whole
 * point of the plan is a schedule accurate to the half hour, not the second.
 */
const NORTHERN_DST = new Set([
  'GBR', 'IRL', 'FRA', 'DEU', 'ESP', 'ITA', 'NLD', 'BEL', 'CHE', 'AUT', 'PRT',
  'POL', 'SWE', 'NOR', 'DNK', 'FIN', 'GRC', 'ROU', 'BGR', 'HRV', 'CZE', 'SVK',
  'HUN', 'SVN', 'USA', 'CAN',
]);

/** Southern hemisphere: the same rule, read upside down. */
const SOUTHERN_DST = new Set(['AUS', 'NZL']);

/**
 * The glyph each kind of step wears. Held here rather than in the screen so a
 * recommendation is self-describing wherever it ends up — the two in-flight
 * types share a plane and are told apart by their colour on the timeline.
 */
const RECOMMENDATION_EMOJI: Record<RecommendationType, string> = {
  seek_light: '☀️',
  avoid_light: '🌑',
  sleep: '😴',
  wake: '⏰',
  melatonin: '💊',
  avoid_caffeine: '☕',
  on_plane_sleep: '✈️',
  on_plane_awake: '✈️',
  info: 'ℹ️',
};

/**
 * How far before waking the temperature minimum falls, per chronotype. A night
 * owl's low point sits closer to their wake time than a morning person's, and
 * getting this wrong by an hour is enough to flip a light recommendation from
 * advancing the clock to delaying it.
 */
const TEMPERATURE_MINIMUM_LEAD_MINUTES: Record<Chronotype, number> = {
  early: 150,
  neutral: 120,
  late: 90,
};

/** Local bedtime and wake time the destination schedule aims at. */
const DESTINATION_BEDTIME = '23:00';
const DESTINATION_WAKE = '07:00';

/** The body clock's own pace, in minutes of shift per day. */
const ADAPTATION_MINUTES_PER_DAY = 90;

/** Granularity every time in a plan is reported at. See roundToQuarterHour. */
const ROUNDING_MINUTES = 15;

// ---------------------------------------------------------------------------
// Time and timezone arithmetic
// ---------------------------------------------------------------------------

/**
 * Extra hours on top of the base UTC offset for summer time, judged from the
 * month alone. Approximate at the edges by design — a trip on the changeover
 * weekend is an hour out for one day, which costs a traveller nothing, whereas
 * carrying a tz database would cost the bundle a great deal.
 */
export function getDSTOffset(countryCode: string, date: string): number {
  const code = (countryCode || '').toUpperCase();
  const month = Number((date || '').slice(5, 7));
  if (!code || !Number.isFinite(month) || month < 1 || month > 12) return 0;

  const northernSummer = month >= 4 && month <= 9;
  if (NORTHERN_DST.has(code)) return northernSummer ? 1 : 0;
  if (SOUTHERN_DST.has(code)) return northernSummer ? 0 : 1;
  return 0;
}

/**
 * A country's offset from UTC in hours on `date`, summer time included.
 *
 * Returns 0 for a code that isn't in the table. That's a real risk of silently
 * planning against the wrong clock, so callers that can tell the difference
 * between "UTC" and "unknown" should check membership themselves — but a plan
 * built on a wrong-by-a-few-hours guess is still better than no plan, and the
 * table covers every country in the app's own dataset.
 */
export function getUTCOffset(countryCode: string, date: string): number {
  const code = (countryCode || '').toUpperCase();
  const base = BASE_OFFSETS[code];
  if (typeof base !== 'number') return 0;
  return base + getDSTOffset(code, date);
}

/** "07:30" → 450. Returns 0 for anything that isn't an HH:MM string. */
export function parseTimeToMinutes(time: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time || '');
  if (!match) return 0;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return 0;
  return hours * 60 + minutes;
}

/**
 * Minutes since midnight → "HH:MM", wrapping in both directions so that
 * negative totals (an hour before midnight) and totals past a full day land on
 * a real clock time rather than "-1:00" or "25:00".
 */
export function minutesToTime(minutes: number): string {
  const safe = Number.isFinite(minutes) ? Math.round(minutes) : 0;
  const wrapped = ((safe % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = Math.floor(wrapped / 60);
  const mins = wrapped % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

/** "23:30" + 60 → "00:30". Negative minutes go backwards. */
export function addMinutesToTime(time: string, minutes: number): string {
  return minutesToTime(parseTimeToMinutes(time) + minutes);
}

/**
 * An HH:MM time snapped to the nearest quarter hour.
 *
 * Spreading a shift over a handful of days lands on times like 04:37, which
 * reads as a stopwatch rather than a schedule and is a precision nobody can act
 * on — "seek light at 06:10" is answered by going outside at some point in the
 * next ten minutes either way.
 *
 * Applied where a time is minted for a plan rather than inside the helpers
 * above, so the arithmetic itself stays exact: rounding mid-calculation would
 * let a ramp built day by day drift a quarter hour at a time.
 */
export function roundToQuarterHour(time: string): string {
  const minutes = parseTimeToMinutes(time);
  return minutesToTime(Math.round(minutes / ROUNDING_MINUTES) * ROUNDING_MINUTES);
}

/** A home local time restated on the destination clock, e.g. 07:00 UTC+0 → 16:00 UTC+9. */
export function timeToDestination(
  homeTime: string,
  utcOffsetHome: number,
  utcOffsetDestination: number
): string {
  return addMinutesToTime(homeTime, (utcOffsetDestination - utcOffsetHome) * 60);
}

/**
 * The body clock's low point, in the same timezone `wakeTime` is stated in.
 * Roughly two hours before waking, moved by chronotype — this is the hinge every
 * light recommendation in the plan is placed against.
 */
export function getTemperatureMinimum(wakeTime: string, chronotype: Chronotype): string {
  const lead = TEMPERATURE_MINIMUM_LEAD_MINUTES[chronotype] ?? TEMPERATURE_MINIMUM_LEAD_MINUTES.neutral;
  return roundToQuarterHour(addMinutesToTime(wakeTime, -lead));
}

/** yyyy-mm-dd shifted by whole days, parsed as UTC so DST can't move the date. */
function addDays(date: string, delta: number): string {
  if (!isValidDateString(date)) return date;
  return new Date(Date.parse(`${date}T00:00:00Z`) + delta * MS_PER_DAY)
    .toISOString()
    .slice(0, 10);
}

/** 1.5 → "1.5 hours", 1 → "1 hour" — for summaries that read as a sentence. */
function formatHoursPhrase(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  const value = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${value} ${rounded === 1 ? 'hour' : 'hours'}`;
}

function rec(
  type: RecommendationType,
  time: string,
  timezone: JetlagRecommendation['timezone'],
  title: string,
  description: string,
  priority: JetlagRecommendation['priority']
): JetlagRecommendation {
  return {
    type,
    time: roundToQuarterHour(time),
    timezone,
    title,
    description,
    emoji: RECOMMENDATION_EMOJI[type],
    priority,
  };
}

// ---------------------------------------------------------------------------
// Direction and severity
// ---------------------------------------------------------------------------

/**
 * Which way the body clock has to move, and by how much.
 *
 * The shift is never more than twelve hours: past that, going the other way
 * round the clock is shorter, so a fifteen-hour raw gap is really a nine-hour
 * shift in the opposite direction. Getting this wrong would send a traveller
 * chasing light at exactly the wrong end of the day.
 */
export function calculateJetlagDirection(
  utcOffsetHome: number,
  utcOffsetDestination: number
): { direction: 'east' | 'west' | 'none'; hoursToShift: number } {
  const raw = utcOffsetDestination - utcOffsetHome;
  if (raw === 0) return { direction: 'none', hoursToShift: 0 };

  if (raw > 12) return { direction: 'west', hoursToShift: 24 - raw };
  if (raw < -12) return { direction: 'east', hoursToShift: 24 + raw };
  if (raw > 0) return { direction: 'east', hoursToShift: raw };
  return { direction: 'west', hoursToShift: Math.abs(raw) };
}

/**
 * How bad it will be and how long it lasts.
 *
 * Recovery is the standard hour-and-a-half-a-day estimate, held inside the band
 * its severity implies: the raw formula alone would promise a six-hour shift in
 * four days, which is faster than a body clock actually moves.
 */
export function getJetlagSeverity(hoursToShift: number): {
  severity: 'mild' | 'moderate' | 'severe';
  estimatedRecoveryDays: number;
} {
  const hours = Math.max(0, hoursToShift);
  const estimate = Math.ceil(hours / 1.5);

  if (hours <= 2) {
    return { severity: 'mild', estimatedRecoveryDays: Math.min(2, Math.max(1, estimate)) };
  }
  if (hours <= 5) {
    return { severity: 'moderate', estimatedRecoveryDays: Math.min(4, Math.max(3, estimate)) };
  }
  return { severity: 'severe', estimatedRecoveryDays: Math.min(7, Math.max(5, estimate)) };
}

// ---------------------------------------------------------------------------
// Day generators
// ---------------------------------------------------------------------------

export interface PreTripDayParams {
  date: string;
  dayLabel: string;
  daysBeforeDeparture: number;
  direction: 'east' | 'west';
  hoursToShift: number;
  usualWakeTime: string;
  usualSleepTime: string;
  temperatureMinimum: string;
  melatoninAvailable: boolean;
  /** 1 on the first pre-trip day, rising to `totalPreTripDays` on the last. */
  preTripDayIndex: number;
  totalPreTripDays: number;
}

/**
 * One day of shifting the schedule while still at home.
 *
 * The daily step is the total shift spread over the pre-trip days *plus two* —
 * the plan deliberately doesn't try to arrive fully adapted. Asking someone to
 * move their bedtime four hours in three days at home is how a plan gets
 * abandoned; the last part of the shift is cheaper to spend at the destination,
 * where the local sun does the work.
 */
export function generatePreTripDay(params: PreTripDayParams): JetlagDay {
  const {
    date, dayLabel, direction, hoursToShift, usualWakeTime, usualSleepTime,
    melatoninAvailable, preTripDayIndex, totalPreTripDays,
  } = params;

  const shiftHours = (hoursToShift / (totalPreTripDays + 2)) * preTripDayIndex;
  const shiftMinutes = Math.round(shiftHours * 60);
  const recommendations: JetlagRecommendation[] = [];

  if (direction === 'east') {
    const wakeTarget = roundToQuarterHour(addMinutesToTime(usualWakeTime, -shiftMinutes));
    const sleepTarget = roundToQuarterHour(addMinutesToTime(usualSleepTime, -shiftMinutes));

    recommendations.push(rec(
      'seek_light',
      addMinutesToTime(wakeTarget, 30),
      'home',
      'Seek bright light',
      'Go outside or use a bright light therapy lamp for 30 minutes. This advances your body clock towards your destination timezone.',
      'high'
    ));
    recommendations.push(rec(
      'avoid_light',
      addMinutesToTime(sleepTarget, -120),
      'home',
      'Dim the lights',
      'Avoid bright light and screens. Use blue light blocking glasses or dim your phone screen.',
      'medium'
    ));
    if (melatoninAvailable) {
      recommendations.push(rec(
        'melatonin',
        addMinutesToTime(sleepTarget, -240),
        'home',
        'Take melatonin (0.5mg)',
        'Low-dose melatonin at this time helps advance your body clock. Take 0.5mg — higher doses are less effective for clock shifting.',
        'medium'
      ));
    }
    recommendations.push(rec(
      'avoid_caffeine',
      addMinutesToTime(sleepTarget, -360),
      'home',
      'Last caffeine',
      'Avoid caffeine after this time to ensure it does not interfere with your earlier sleep target.',
      'low'
    ));

    return {
      date,
      label: dayLabel,
      phase: 'pre_trip',
      activeTimezone: 'home',
      recommendations,
      sleepTarget,
      wakeTarget,
      summary: `Shift your routine ${formatHoursPhrase(shiftHours)} earlier. Seek morning light and avoid evening light.`,
    };
  }

  const wakeTarget = roundToQuarterHour(addMinutesToTime(usualWakeTime, shiftMinutes));
  const sleepTarget = roundToQuarterHour(addMinutesToTime(usualSleepTime, shiftMinutes));

  // Anchored to the *usual* bedtime, not the delayed one: evening light has to
  // land before the body clock's own evening for it to delay anything.
  recommendations.push(rec(
    'seek_light',
    addMinutesToTime(usualSleepTime, -120),
    'home',
    'Seek evening light',
    'Go outside in the evening or use bright indoor lighting. This delays your body clock towards your destination timezone.',
    'high'
  ));
  recommendations.push(rec(
    'avoid_light',
    wakeTarget,
    'home',
    'Avoid morning light',
    'Use blackout curtains or an eye mask in the early morning. Avoid going outside until after your new wake time.',
    'medium'
  ));
  if (melatoninAvailable) {
    recommendations.push(rec(
      'melatonin',
      wakeTarget,
      'home',
      'Take melatonin (0.5mg)',
      'Taking melatonin in the morning helps delay your body clock for westward travel. This feels counterintuitive but is scientifically supported.',
      'medium'
    ));
  }

  return {
    date,
    label: dayLabel,
    phase: 'pre_trip',
    activeTimezone: 'home',
    recommendations,
    sleepTarget,
    wakeTarget,
    summary: `Shift your routine ${formatHoursPhrase(shiftHours)} later. Seek evening light and sleep later than usual.`,
  };
}

export interface DepartureDayParams {
  date: string;
  direction: 'east' | 'west';
  utcOffsetHome: number;
  utcOffsetDestination: number;
  /** Carried over from the last pre-trip day, so the ramp doesn't reset. */
  wakeTarget: string;
  sleepTarget: string;
  melatoninAvailable: boolean;
  temperatureMinimum: string;
}

/**
 * Departure day: the last one lived on the home clock, and the one where the
 * traveller starts thinking in destination time.
 */
export function generateDepartureDay(params: DepartureDayParams): JetlagDay {
  const {
    date, direction, utcOffsetHome, utcOffsetDestination, wakeTarget, sleepTarget,
    melatoninAvailable,
  } = params;

  const recommendations: JetlagRecommendation[] = [];

  if (direction === 'east') {
    recommendations.push(rec(
      'seek_light',
      wakeTarget,
      'home',
      'Seek bright light',
      'Get outside as early as you can this morning. Morning light on departure day gives your clock one last push towards destination time.',
      'high'
    ));
    recommendations.push(rec(
      'avoid_light',
      '18:00',
      'home',
      'Dim the lights',
      'From now on keep the lights low and screens dim. Evening light today would undo the advance you have built up.',
      'medium'
    ));
    if (melatoninAvailable) {
      recommendations.push(rec(
        'melatonin',
        '15:00',
        'home',
        'Take melatonin (0.5mg)',
        'An afternoon dose on departure day continues advancing your clock while you travel.',
        'medium'
      ));
    }
  } else {
    recommendations.push(rec(
      'seek_light',
      '16:00',
      'home',
      'Seek evening light',
      'Get bright light in the late afternoon and evening to keep delaying your clock towards destination time.',
      'high'
    ));
    recommendations.push(rec(
      'avoid_light',
      wakeTarget,
      'home',
      'Avoid morning light',
      'Keep the morning dim — sunglasses outdoors, curtains closed indoors. Morning light today would pull your clock the wrong way.',
      'medium'
    ));
  }

  const wakeAt = roundToQuarterHour(wakeTarget);
  const arrivalClock = roundToQuarterHour(
    timeToDestination(wakeTarget, utcOffsetHome, utcOffsetDestination)
  );
  recommendations.push(rec(
    'info',
    wakeTarget,
    'destination',
    'Set your watch to destination time now',
    `Adopt the destination timezone mentally from this moment. Eat, sleep, and seek or avoid light based on destination time. When you wake at ${wakeAt} it is already ${arrivalClock} where you are going.`,
    'high'
  ));

  return {
    date,
    label: 'Departure Day',
    phase: 'departure',
    activeTimezone: 'home',
    recommendations,
    sleepTarget: roundToQuarterHour(sleepTarget),
    wakeTarget: wakeAt,
    summary: 'Today is critical. Set your mind to destination time from departure.',
  };
}

export interface InFlightDayParams {
  date: string;
  utcOffsetHome: number;
  utcOffsetDestination: number;
  direction: 'east' | 'west';
  hoursToShift: number;
  temperatureMinimumHome: string;
  melatoninAvailable: boolean;
}

/**
 * Nominal middle of the flight, in home local time.
 *
 * The plan has no flight times to work from — a Trip records dates, not
 * departure hours — so the day is anchored to a stand-in mid-afternoon
 * departure and reasons about what the destination clock says at that moment.
 * When real flight times arrive, this is the one constant to replace.
 */
const NOMINAL_FLIGHT_MIDPOINT_HOME = '14:00';

/**
 * The flight itself, judged entirely on the destination clock: sleep when it is
 * night where you are going, stay awake when it is day there, regardless of
 * what your body or the cabin lights think.
 */
export function generateInFlightDay(params: InFlightDayParams): JetlagDay {
  const {
    date, utcOffsetHome, utcOffsetDestination, direction, hoursToShift,
    temperatureMinimumHome, melatoninAvailable,
  } = params;

  const midFlightAtDestination = timeToDestination(
    NOMINAL_FLIGHT_MIDPOINT_HOME,
    utcOffsetHome,
    utcOffsetDestination
  );
  const midFlightMinutes = parseTimeToMinutes(midFlightAtDestination);
  const isNightAtDestination =
    midFlightMinutes >= parseTimeToMinutes('22:00') ||
    midFlightMinutes < parseTimeToMinutes('07:00');

  const temperatureMinimumAtDestination = roundToQuarterHour(
    timeToDestination(temperatureMinimumHome, utcOffsetHome, utcOffsetDestination)
  );

  const recommendations: JetlagRecommendation[] = [];

  if (isNightAtDestination) {
    recommendations.push(rec(
      'on_plane_sleep',
      midFlightAtDestination,
      'plane',
      'Sleep on the plane',
      'It is currently night at your destination. Sleeping now will help your body clock advance. Use an eye mask and earplugs.',
      'high'
    ));
    recommendations.push(rec(
      'avoid_caffeine',
      addMinutesToTime(midFlightAtDestination, -180),
      'plane',
      'No caffeine or alcohol',
      'Avoid caffeine and alcohol — both disrupt sleep quality.',
      'medium'
    ));
    if (melatoninAvailable) {
      recommendations.push(rec(
        'melatonin',
        midFlightAtDestination,
        'plane',
        'Take melatonin (0.5mg)',
        'Take 0.5mg melatonin now to help initiate sleep at the right phase for your destination.',
        'medium'
      ));
    }
  } else {
    recommendations.push(rec(
      'on_plane_awake',
      midFlightAtDestination,
      'plane',
      'Stay awake',
      'It is daytime at your destination. Try to stay awake and expose yourself to cabin light.',
      'high'
    ));
  }

  recommendations.push(rec(
    'info',
    temperatureMinimumAtDestination,
    'destination',
    'Your body clock low point',
    `Your body's lowest point today falls around ${temperatureMinimumAtDestination} destination time. Light before it delays your clock, light after it advances it — you have ${formatHoursPhrase(hoursToShift)} to make up.`,
    'low'
  ));

  return {
    date,
    label: 'In Flight',
    phase: 'in_flight',
    activeTimezone: 'destination',
    recommendations,
    sleepTarget: DESTINATION_BEDTIME,
    wakeTarget: DESTINATION_WAKE,
    summary: direction === 'east'
      ? 'Sleep during destination night hours'
      : 'Stay awake — it is daytime at your destination',
  };
}

export interface ArrivalDayParams {
  date: string;
  /** 0 is arrival day itself; every later index is a recovery day. */
  dayIndex: number;
  utcOffsetDestination: number;
  direction: 'east' | 'west';
  usualWakeTimeHome: string;
  temperatureMinimumHome: string;
  melatoninAvailable: boolean;
  hoursToShift: number;
}

/**
 * Where the body clock's low point has drifted to, read on the destination
 * clock, `dayIndex` days after landing.
 *
 * On arrival it sits a full `hoursToShift` away from where local time wants it,
 * then closes that gap at the body's own pace and stops — it never overshoots
 * the local position. This is what makes the morning light window move a little
 * later each day going east instead of being pinned to a fixed hour.
 */
function temperatureMinimumOnDay(
  temperatureMinimumHome: string,
  direction: 'east' | 'west',
  hoursToShift: number,
  dayIndex: number
): string {
  const gapMinutes = hoursToShift * 60;
  const onArrival = addMinutesToTime(
    temperatureMinimumHome,
    direction === 'east' ? gapMinutes : -gapMinutes
  );
  const adapted = Math.min(Math.max(dayIndex, 0) * ADAPTATION_MINUTES_PER_DAY, gapMinutes);
  return addMinutesToTime(onArrival, direction === 'east' ? -adapted : adapted);
}

/**
 * When to take the morning light, on the destination clock.
 *
 * Half an hour after the body clock's low point is the target, held between the
 * local wake time and 10am. On the first days of a big eastward shift the low
 * point still sits in the afternoon, and the honest reading of that is "as late
 * in the morning as you can manage" rather than "go outside at 3pm" — so the
 * window starts pinned at 10am and walks itself earlier as the clock catches
 * up, which is also the order a traveller can actually follow.
 */
function morningLightTime(temperatureMinimumAtDestination: string): string {
  const ideal = parseTimeToMinutes(temperatureMinimumAtDestination) + 30;
  const earliest = parseTimeToMinutes(DESTINATION_WAKE);
  const latest = parseTimeToMinutes('10:00');
  return minutesToTime(Math.min(Math.max(ideal, earliest), latest));
}

/**
 * A day at the destination — the arrival itself when `dayIndex` is 0, a
 * recovery day after that. Both run on local time; the difference is in how
 * hard the plan pushes and how far the body clock has already moved.
 */
export function generateArrivalDay(params: ArrivalDayParams): JetlagDay {
  const {
    date, dayIndex, direction, temperatureMinimumHome, melatoninAvailable, hoursToShift,
  } = params;

  const temperatureMinimumAtDestination = temperatureMinimumOnDay(
    temperatureMinimumHome,
    direction,
    hoursToShift,
    dayIndex
  );
  const recommendations: JetlagRecommendation[] = [];

  if (direction === 'east') {
    recommendations.push(rec(
      'seek_light',
      morningLightTime(temperatureMinimumAtDestination),
      'destination',
      'Get outside in the morning',
      'Morning light at your destination is the most powerful tool to advance your body clock. Aim for at least 30 minutes of natural light before 10am local time.',
      'high'
    ));
    recommendations.push(rec(
      'avoid_light',
      '20:00',
      'destination',
      'Dim the lights',
      'Avoid bright light in the evening. Your body clock still wants to be awake — resist it with dim lighting.',
      'medium'
    ));
    if (melatoninAvailable && dayIndex <= 1) {
      recommendations.push(rec(
        'melatonin',
        '21:00',
        'destination',
        'Take melatonin (0.5mg)',
        'Take 0.5mg melatonin to help initiate sleep at the local bedtime.',
        'medium'
      ));
    }
    recommendations.push(rec(
      'sleep',
      DESTINATION_BEDTIME,
      'destination',
      'Local bedtime',
      'Go to bed at local time even if you are not sleepy yet. Sleeping early is the one thing that will hold your clock back.',
      dayIndex === 0 ? 'high' : 'medium'
    ));
  } else {
    recommendations.push(rec(
      'seek_light',
      '17:00',
      'destination',
      'Seek evening light',
      'Seek light in the early evening to delay your body clock to the local schedule.',
      'high'
    ));
    recommendations.push(rec(
      'avoid_light',
      '06:00',
      'destination',
      'Avoid early morning light',
      'Keep it dark before 8am local time. Use an eye mask or blackout curtains and stay indoors until your local wake time.',
      'medium'
    ));
    if (melatoninAvailable && dayIndex <= 1) {
      recommendations.push(rec(
        'melatonin',
        DESTINATION_WAKE,
        'destination',
        'Take melatonin (0.5mg)',
        'A morning dose keeps delaying your clock towards local time — the opposite of what eastward travel needs.',
        'low'
      ));
    }
    recommendations.push(rec(
      'sleep',
      DESTINATION_BEDTIME,
      'destination',
      'Local bedtime',
      'You may feel tired earlier — resist sleeping until local bedtime.',
      dayIndex === 0 ? 'high' : 'medium'
    ));
  }

  if (dayIndex <= 1) {
    recommendations.push(rec(
      'wake',
      DESTINATION_WAKE,
      'destination',
      'Set an alarm',
      'Use an alarm for the first two mornings. A fixed wake time anchors everything else, and a lie-in now costs you a day of adaptation.',
      'high'
    ));
  }

  return {
    date,
    label: dayIndex === 0 ? 'Arrival Day' : `Day ${dayIndex + 1} at Destination`,
    phase: dayIndex === 0 ? 'arrival' : 'recovery',
    activeTimezone: 'destination',
    recommendations,
    sleepTarget: DESTINATION_BEDTIME,
    wakeTarget: DESTINATION_WAKE,
    summary: dayIndex === 0
      ? 'Get morning light as soon as possible. Stay awake until local bedtime no matter how tired you feel.'
      : 'Your body is adapting. Maintain the light and sleep schedule — consistency is key.',
  };
}

// ---------------------------------------------------------------------------
// Plan assembly
// ---------------------------------------------------------------------------

export interface JetlagPlanParams {
  tripId: string;
  departureDate: string;
  arrivalDate: string;
  homeCountryCode: string;
  destinationCountryCode: string;
  destinationName: string;
  profile: JetlagUserProfile;
}

/** "UTC+9", "UTC-5", "UTC+0" — how the offsets are shown back to the user. */
function formatOffsetLabel(offset: number): string {
  return `UTC${offset >= 0 ? '+' : '-'}${Math.abs(offset)}`;
}

function preTripLabel(daysBefore: number): string {
  return daysBefore === 1 ? '1 Day Before' : `${daysBefore} Days Before`;
}

/**
 * The full schedule for one trip, or null when there is nothing to plan.
 *
 * Null in two cases: the two timezones match, so there is no jetlag to reduce;
 * or the dates aren't real calendar dates, since every day in the plan is
 * counted off them and a bad date would produce a plan full of "Invalid Date".
 */
export function generateJetlagPlan(params: JetlagPlanParams): JetlagPlan | null {
  const {
    tripId, departureDate, arrivalDate, homeCountryCode, destinationCountryCode,
    destinationName, profile,
  } = params;

  if (!isValidDateString(departureDate) || !isValidDateString(arrivalDate)) return null;

  const utcOffsetHome = getUTCOffset(homeCountryCode, departureDate);
  const utcOffsetDestination = getUTCOffset(destinationCountryCode, arrivalDate);

  const { direction, hoursToShift } = calculateJetlagDirection(utcOffsetHome, utcOffsetDestination);
  if (direction === 'none' || hoursToShift === 0) return null;

  const { severity, estimatedRecoveryDays } = getJetlagSeverity(hoursToShift);
  const temperatureMinimum = getTemperatureMinimum(profile.usualWakeTime, profile.chronotype);

  const days: JetlagDay[] = [];
  const totalPreTripDays = profile.preTripDays;

  // The shift accumulates: each day starts from where the last one left off, so
  // the targets handed to departure day are the fully ramped ones.
  let wakeTarget = profile.usualWakeTime;
  let sleepTarget = profile.usualSleepTime;

  for (let daysBefore = totalPreTripDays; daysBefore >= 1; daysBefore--) {
    const preTripDayIndex = totalPreTripDays - daysBefore + 1;
    const day = generatePreTripDay({
      date: addDays(departureDate, -daysBefore),
      dayLabel: preTripLabel(daysBefore),
      daysBeforeDeparture: daysBefore,
      direction,
      hoursToShift,
      usualWakeTime: profile.usualWakeTime,
      usualSleepTime: profile.usualSleepTime,
      temperatureMinimum,
      melatoninAvailable: profile.melatoninAvailable,
      preTripDayIndex,
      totalPreTripDays,
    });
    days.push(day);
    wakeTarget = day.wakeTarget;
    sleepTarget = day.sleepTarget;
  }

  days.push(generateDepartureDay({
    date: departureDate,
    direction,
    utcOffsetHome,
    utcOffsetDestination,
    wakeTarget,
    sleepTarget,
    melatoninAvailable: profile.melatoninAvailable,
    temperatureMinimum,
  }));

  // An overnight flight lands on the arrival date, and the arrival day then
  // starts on that same date — they overlap in the calendar on purpose, because
  // that is how the traveller experiences it.
  days.push(generateInFlightDay({
    date: arrivalDate !== departureDate ? arrivalDate : departureDate,
    utcOffsetHome,
    utcOffsetDestination,
    direction,
    hoursToShift,
    temperatureMinimumHome: temperatureMinimum,
    melatoninAvailable: profile.melatoninAvailable,
  }));

  for (let dayIndex = 0; dayIndex <= estimatedRecoveryDays; dayIndex++) {
    days.push(generateArrivalDay({
      date: addDays(arrivalDate, dayIndex),
      dayIndex,
      utcOffsetDestination,
      direction,
      usualWakeTimeHome: profile.usualWakeTime,
      temperatureMinimumHome: temperatureMinimum,
      melatoninAvailable: profile.melatoninAvailable,
      hoursToShift,
    }));
  }

  return {
    tripId,
    homeTimezone: formatOffsetLabel(utcOffsetHome),
    destinationTimezone: formatOffsetLabel(utcOffsetDestination),
    utcOffsetHome,
    utcOffsetDestination,
    hoursToShift,
    direction,
    severity,
    estimatedRecoveryDays,
    temperatureMinimum,
    profile,
    days,
    generatedAt: new Date().toISOString(),
    departureDate,
    arrivalDate,
    destinationName,
  };
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const STORAGE_PREFIX = 'we_jetlag_';

function storageKey(tripId: string): string {
  return `${STORAGE_PREFIX}${tripId}`;
}

export async function saveJetlagPlan(plan: JetlagPlan): Promise<void> {
  await AsyncStorage.setItem(storageKey(plan.tripId), JSON.stringify(plan));
}

/**
 * Drops a trip's saved plan so the next view builds a fresh one. This is how a
 * profile change reaches an already-generated plan — the plan screen reuses
 * anything saved in the last 24 hours, and would otherwise keep showing a
 * schedule built from the old sleep times.
 */
export async function clearJetlagPlan(tripId: string): Promise<void> {
  await AsyncStorage.removeItem(storageKey(tripId));
}

/**
 * The stored plan, or null when there isn't one. A corrupt or half-written
 * entry reads as absent rather than throwing: a plan is regenerable from the
 * trip, so the cheap recovery is to make one again.
 */
export async function loadJetlagPlan(tripId: string): Promise<JetlagPlan | null> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(tripId));
    if (!raw) return null;

    const parsed = JSON.parse(raw) as JetlagPlan;
    if (!parsed?.days || !Array.isArray(parsed.days)) return null;
    return parsed;
  } catch {
    return null;
  }
}
