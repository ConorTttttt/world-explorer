import { TripPlace } from '../types';

/**
 * How a trip's route is drawn: the colour per transport mode, and where each
 * stop sits relative to today.
 *
 * The globe renders inside a WebView and can't import this module, so its copy
 * of the colour map is injected into the page as JSON and its copy of the state
 * rules is written out in plain JS. This file is the definition of record for
 * both — change a rule here and the mirror in GlobeView's page script has to
 * follow.
 */

/** Arc and marker colour, keyed by the transport mode arriving at a stop. */
export const TRANSPORT_COLORS: Record<string, string> = {
  plane: 'rgba(59,130,246,0.85)',
  train: 'rgba(16,185,129,0.85)',
  bus: 'rgba(245,158,11,0.85)',
  car: 'rgba(148,163,184,0.85)',
  boat: 'rgba(6,182,212,0.85)',
  bike: 'rgba(167,243,208,0.85)',
  walk: 'rgba(255,255,255,0.85)',
  other: 'rgba(236,72,153,0.85)',
  // Not set falls in with "other" rather than going invisible.
  '': 'rgba(236,72,153,0.85)',
};

export function transportColor(mode: string | undefined | null): string {
  return TRANSPORT_COLORS[mode || ''] ?? TRANSPORT_COLORS.other;
}

/**
 * Legs that never touch the ground, drawn as a dashed line on a flat map — the
 * same split the globe uses to decide how high an arc flies. An unset mode
 * stays solid: most stops added in a hurry have no mode, and dashing them all
 * by default would say something about the journey that isn't known.
 */
export function isAirborneLeg(mode: string | undefined | null): boolean {
  return mode === 'plane' || mode === 'boat';
}

export interface RoutePoint {
  latitude: number;
  longitude: number;
}

/** One drawn leg of a route: the curve, and how it should look. */
export interface RouteLeg {
  key: string;
  points: RoutePoint[];
  color: string;
  dashed: boolean;
}

/** How far a leg bows off the straight line, as a fraction of its length. */
const CURVATURE = 0.16;

/** Points sampled along each leg. Enough that the bow reads as a curve rather
 * than a series of chords, without flooding the map with geometry. */
const CURVE_SAMPLES = 32;

/**
 * A gentle arc from one stop to the next, as points a map can stroke.
 *
 * Every leg bows the same way round, so a multi-stop route reads as one flowing
 * line rather than a random scatter of bulges. The maths is plain Cartesian on
 * lat/lng — at the zoom a trip is framed at, a true great circle and this are
 * within a few pixels, and this stays cheap enough to recompute on every frame.
 */
export function curvedLeg(from: RoutePoint, to: RoutePoint): RoutePoint[] {
  // Cross the antimeridian the short way. Without this, Tokyo to Los Angeles
  // draws the long way back across Europe. Longitudes are allowed to run past
  // ±180 as a result, which is what map renderers expect for a wrapped line.
  let deltaLng = to.longitude - from.longitude;
  if (deltaLng > 180) deltaLng -= 360;
  if (deltaLng < -180) deltaLng += 360;

  const endLng = from.longitude + deltaLng;
  const deltaLat = to.latitude - from.latitude;

  // Control point: the midpoint pushed out along the leg's perpendicular.
  const controlLng = from.longitude + deltaLng / 2 - deltaLat * CURVATURE;
  const controlLat = from.latitude + deltaLat / 2 + deltaLng * CURVATURE;

  const points: RoutePoint[] = [];
  for (let i = 0; i <= CURVE_SAMPLES; i++) {
    const t = i / CURVE_SAMPLES;
    const inv = 1 - t;
    const a = inv * inv;
    const b = 2 * inv * t;
    const c = t * t;
    points.push({
      latitude: a * from.latitude + b * controlLat + c * to.latitude,
      longitude: a * from.longitude + b * controlLng + c * endLng,
    });
  }

  return points;
}

/**
 * The legs joining a run of stops, in travel order.
 *
 * A leg takes its colour and its dash from the mode that *arrives* at its
 * second stop, which is how transportMode is stored. Stops sharing coordinates
 * are skipped — two cities that both fell back to a country centroid would
 * otherwise draw a zero-length smudge.
 */
export function buildRouteLegs(
  stops: { latitude: number; longitude: number; transportMode?: string }[]
): RouteLeg[] {
  const legs: RouteLeg[] = [];

  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1];
    const to = stops[i];
    if (from.latitude === to.latitude && from.longitude === to.longitude) continue;

    legs.push({
      key: `leg-${i}`,
      points: curvedLeg(from, to),
      color: transportColor(to.transportMode),
      dashed: isAirborneLeg(to.transportMode),
    });
  }

  return legs;
}

/**
 * The badge shown on a leg, keyed the same way as the colours.
 *
 * Deliberately not TRANSPORT_MODES' icons from ./transport: that set shows a
 * bare "·" for an unset mode, which reads as a rendering fault when it's
 * floating over the globe on its own. Here an unset leg gets the compass, the
 * same way it gets "other"'s colour.
 */
export const TRANSPORT_EMOJI: Record<string, string> = {
  plane: '✈️',
  train: '🚆',
  bus: '🚌',
  car: '🚗',
  boat: '⛴️',
  bike: '🚲',
  walk: '🚶',
  other: '🧭',
  '': '🧭',
};

export function transportEmoji(mode: string | undefined | null): string {
  return TRANSPORT_EMOJI[mode || ''] ?? TRANSPORT_EMOJI.other;
}

/** Where a stop sits relative to today. */
export type StopState = 'completed' | 'current' | 'future';

/** One stop as the globe page consumes it. */
export interface GlobeTripPlace {
  lat: number;
  lng: number;
  label: string;
  /** yyyy-mm-dd, or null when the stop was never dated. */
  date: string | null;
  transportMode: string;
  /**
   * Where this stop sits in the trip's own `places` array. Unplottable stops
   * are dropped on the way here, so the two lists don't line up — this is what
   * lets a pin tap find its way back to the stop it came from.
   */
  placeIndex: number;
  countryCode: string;
  countryName: string;
  /** Flag image for the pin callout, or null for a country with no ISO code. */
  flagUrl: string | null;
  /** The stop's first photo, as a local file URI, for the pin thumbnail. */
  photoUri: string | null;
  /** How long was spent here — "1 Oct – 3 Oct", or '' when it isn't dated. */
  when: string;
  /** Opening of the journal, for the synchronised preview card. */
  journalExcerpt: string;
  /** Contacts recorded at this stop, falling back to the trip's own list. */
  personIds: string[];
}

/**
 * Trims a trip's stops down to what the globe needs, dropping unplottable ones.
 *
 * `when` is passed in rather than worked out here: the spans a stop covers come
 * from tripSpine, which needs the whole trip to see where the next stop starts,
 * and importing it from a module the WebView page mirrors would drag the
 * timeline's maths into the globe's.
 */
export function toGlobePlaces(
  places: TripPlace[],
  options: {
    /** Date span per stop, keyed by its index in `places`. */
    when?: Map<number, string>;
    /** Contacts on the trip as a whole, for stops that don't narrow it down. */
    tripPersonIds?: string[];
    /** Resolves a country code to a flag image. */
    flagUrl?: (countryCode: string) => string | null;
  } = {}
): GlobeTripPlace[] {
  const out: GlobeTripPlace[] = [];

  places.forEach((p, placeIndex) => {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return;

    out.push({
      lat: p.lat,
      lng: p.lng,
      label: p.label,
      date: p.date || null,
      transportMode: p.transportMode || '',
      placeIndex,
      countryCode: p.countryCode || '',
      countryName: p.countryName || '',
      flagUrl: options.flagUrl?.(p.countryCode || '') ?? null,
      photoUri: p.photos?.[0] ?? null,
      when: options.when?.get(placeIndex) ?? '',
      journalExcerpt: (p.journalEntry || p.notes || '').trim(),
      personIds: p.personIds ?? options.tripPersonIds ?? [],
    });
  });

  return out;
}

/**
 * Each stop's state, given today as yyyy-mm-dd.
 *
 * Exactly one stop can be current: the last one whose date has arrived, and
 * only while the trip is still running. A trip with no dates at all is treated
 * as done — there's nothing to be partway through. Undated stops in a dated
 * trip take their state from their position around the current one.
 */
export function getStopStates(dates: (string | null)[], today: string): StopState[] {
  if (!dates.some(d => !!d)) return dates.map(() => 'completed');

  let lastDate: string | null = null;
  let currentIndex = -1;

  dates.forEach((date, i) => {
    if (!date) return;
    if (!lastDate || date > lastDate) lastDate = date;
    if (date <= today) currentIndex = i;
  });

  // The last dated stop is behind us, so the whole route is history.
  if (lastDate && today > lastDate) return dates.map(() => 'completed');
  // Nothing has come round yet.
  if (currentIndex === -1) return dates.map(() => 'future');

  return dates.map((_, i) => {
    if (i < currentIndex) return 'completed';
    if (i === currentIndex) return 'current';
    return 'future';
  });
}

/**
 * State of the arc arriving at each stop, indexed by its destination stop, so
 * arc i joins stop i-1 to stop i. Index 0 is always null — nothing arrives at
 * the first stop. An arc counts as travelled once you've reached the far end,
 * which is why a current stop's arc is already complete: there are no current
 * arcs, only current markers.
 */
export function getArcStates(stopStates: StopState[]): (StopState | null)[] {
  return stopStates.map((state, i) => (i === 0 ? null : state === 'future' ? 'future' : 'completed'));
}
