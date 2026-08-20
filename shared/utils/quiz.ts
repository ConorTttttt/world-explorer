import { GeoFeature, GeoJSON } from '../types';
import geoDataRaw from '../data/countries.json';
import { getFlagCode } from './flags';
import { getCountryCode, getCountryName } from './geo';

/**
 * Building a round of the geography game.
 *
 * Two modes over the same question set: a flag to name, or a name to find on
 * the map. Both draw from the same pool and score the same way, so the only
 * thing that differs is how the question is put.
 *
 * Pure and deterministic given a shuffle function, which is what makes it
 * testable — the screens pass Math.random, the tests pass something they
 * control.
 */

const geoData = geoDataRaw as unknown as GeoJSON;

/**
 * Not countries, and not playable.
 *
 * Antarctica has no population to have a flag or a name worth guessing, and
 * "Seven seas (open ocean)" is a polygon for the sea itself.
 */
const NON_COUNTRY_CONTINENTS = new Set(['Antarctica', 'Seven seas (open ocean)']);

/** Playing the whole world, or one continent. */
export type QuizScope = 'world' | string;

export type QuizMode = 'flags' | 'map';

export interface QuizQuestion {
  /** The app's internal country code — matches what the globe reports on tap. */
  code: string;
  /** The name shown when revealing the answer. */
  name: string;
  /**
   * Every spelling that counts as correct. Both the dataset's names, since
   * ADMIN and NAME differ for a good number of countries.
   */
  acceptedNames: string[];
  /** Two-letter code for flagcdn, or null when the dataset has no ISO code. */
  flagCode: string | null;
  continent: string;
}

export interface QuizRound {
  mode: QuizMode;
  scope: QuizScope;
  questions: QuizQuestion[];
}

let playablePool: GeoFeature[] | null = null;

/** Every feature that is a country someone could reasonably be asked about. */
function playableFeatures(): GeoFeature[] {
  if (!playablePool) {
    playablePool = geoData.features.filter(
      feature => !NON_COUNTRY_CONTINENTS.has(feature.properties.CONTINENT)
    );
  }
  return playablePool;
}

function toQuestion(feature: GeoFeature): QuizQuestion {
  const admin = feature.properties.ADMIN;
  const name = feature.properties.NAME;

  return {
    code: getCountryCode(feature),
    name: getCountryName(feature),
    // Deduplicated: the two are the same string for most countries, and a
    // repeated name would make the ambiguity check compare it with itself.
    acceptedNames: Array.from(new Set([admin, name].filter(Boolean))),
    flagCode: getFlagCode(feature),
    continent: feature.properties.CONTINENT,
  };
}

/**
 * The countries a scope can ask about, in dataset order.
 *
 * Flags mode drops anything with no ISO code to fetch a flag for — Northern
 * Cyprus and Somaliland have no official one, and a question showing a blank
 * square is unanswerable. Map mode keeps them, because their borders are on the
 * map either way.
 */
export function questionPool(scope: QuizScope, mode: QuizMode): QuizQuestion[] {
  return playableFeatures()
    .filter(feature => scope === 'world' || feature.properties.CONTINENT === scope)
    .map(toQuestion)
    .filter(question => mode !== 'flags' || question.flagCode !== null);
}

/** Continents that have enough countries to make a round, largest first. */
export function availableScopes(mode: QuizMode): { scope: QuizScope; count: number }[] {
  const byContinent = new Map<string, number>();

  playableFeatures().forEach(feature => {
    const question = toQuestion(feature);
    if (mode === 'flags' && question.flagCode === null) return;
    const key = feature.properties.CONTINENT;
    byContinent.set(key, (byContinent.get(key) ?? 0) + 1);
  });

  const continents = Array.from(byContinent.entries())
    .map(([scope, count]) => ({ scope: scope as QuizScope, count }))
    .sort((a, b) => b.count - a.count);

  return [{ scope: 'world' as QuizScope, count: questionPool('world', mode).length }, ...continents];
}

/**
 * Fisher-Yates, on a copy.
 *
 * Takes its randomness as an argument so a test can hand it a sequence and get
 * a known order back — shuffling with Math.random directly would make every
 * assertion about round contents a coin toss.
 */
export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * A round of questions, shuffled.
 *
 * Every country in the scope, in random order, unless a length is given — which
 * only the tests do. 175 questions for the world is a long sitting, which is
 * the point: the game is a way through the whole map rather than a sample of
 * it. A round can be ended early from the screen, and the score is out of what
 * was actually asked, so a partial run still means something.
 */
export function buildRound(
  mode: QuizMode,
  scope: QuizScope,
  length?: number,
  random: () => number = Math.random
): QuizRound {
  const pool = questionPool(scope, mode);
  const asked = length === undefined ? pool.length : Math.min(length, pool.length);

  return {
    mode,
    scope,
    questions: shuffle(pool, random).slice(0, Math.max(0, asked)),
  };
}

/** Whole-number percentage. An empty round scores zero rather than NaN. */
export function scorePercent(correct: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((correct / total) * 100);
}

/**
 * What to say about a score.
 *
 * Deliberately kind at the bottom end: someone who got a fifth of the world has
 * just been shown the other four fifths, and the game is more fun if it treats
 * that as a start rather than a failure.
 */
export function scoreVerdict(percent: number): { title: string; emoji: string; body: string } {
  if (percent === 100) {
    return {
      title: 'Perfect',
      emoji: '🏆',
      body: 'Every single one. There is nothing left to teach you here.',
    };
  }
  if (percent >= 80) {
    return { title: 'Excellent', emoji: '🌟', body: 'You know your way around a map.' };
  }
  if (percent >= 60) {
    return { title: 'Solid', emoji: '👏', body: 'A good showing — a few more and you have it.' };
  }
  if (percent >= 40) {
    return { title: 'Getting there', emoji: '🧭', body: 'More than half a map is a lot of map.' };
  }
  if (percent >= 20) {
    return { title: 'Room to explore', emoji: '🗺️', body: 'Plenty of world left to learn.' };
  }
  return {
    title: 'A fresh start',
    emoji: '🌱',
    body: 'Everyone begins somewhere. Play again and watch it climb.',
  };
}

/** Human label for a scope, for headers and result screens. */
export function scopeLabel(scope: QuizScope): string {
  return scope === 'world' ? 'The World' : scope;
}
