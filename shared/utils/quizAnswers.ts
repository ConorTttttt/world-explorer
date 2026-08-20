import { fold } from './fold';

/**
 * Deciding whether a typed country name is right.
 *
 * This is the whole game, really. A quiz that rejects "USA" for the United
 * States of America, or "Bosnia" for Bosnia and Herzegovina, is not testing
 * geography — it is testing whether you can guess which spelling the dataset
 * happens to use. So the matching is deliberately generous in three separate
 * ways, and each one is there for a different kind of near-miss:
 *
 * 1. **Normalising** — case, accents, punctuation and a leading "the" all go.
 * 2. **Aliases** — the everyday names, short forms and former names people
 *    actually type, which no amount of string cleverness would derive.
 * 3. **Edit distance** — a typo of one or two characters, scaled to the length
 *    of the word so "Chad" cannot be reached from "Chat" by accident.
 *
 * Pure string work: testable in Node against a table of real answers, which is
 * the only honest way to know whether it is generous enough without being so
 * loose that a wrong answer scores.
 */

/**
 * Words that carry no identifying weight on their own.
 *
 * Deliberately tiny. An earlier version also dropped "republic", "democratic"
 * and "states", which reduced both Congos to "congo" and made them score as
 * each other, and cut "United States" down to "United". Anything that
 * distinguishes two real countries is not filler, and that turns out to be
 * almost every word — so only the articles go.
 */
const FILLER = new Set(['the', 'of', 'and']);

/**
 * What people type, against the dataset's own name.
 *
 * Keys are already normalised. The values are matched against the normalised
 * dataset name, so this table does not need to know whether the GeoJSON says
 * "United States of America" or "United States" — only what a person types.
 */
const ALIASES: Record<string, string[]> = {
  usa: ['united states of america', 'united states'],
  us: ['united states of america', 'united states'],
  'united states': ['united states of america'],
  america: ['united states of america', 'united states'],
  uk: ['united kingdom'],
  britain: ['united kingdom'],
  'great britain': ['united kingdom'],
  england: ['united kingdom'],
  holland: ['netherlands'],
  uae: ['united arab emirates'],
  emirates: ['united arab emirates'],
  drc: ['democratic republic of the congo'],
  'dr congo': ['democratic republic of the congo'],
  'congo kinshasa': ['democratic republic of the congo'],
  'congo brazzaville': ['republic of the congo'],
  burma: ['myanmar'],
  swaziland: ['eswatini'],
  'ivory coast': ['cote divoire', "cote d'ivoire"],
  'cape verde': ['cabo verde'],
  czechia: ['czech republic', 'czechia'],
  'czech rep': ['czech republic'],
  macedonia: ['north macedonia'],
  'south korea': ['republic of korea', 'korea'],
  'north korea': ['democratic peoples republic of korea', 'dprk'],
  korea: ['south korea', 'republic of korea'],
  vatican: ['vatican city', 'holy see'],
  bosnia: ['bosnia and herzegovina'],
  'east timor': ['timor leste'],
  timor: ['timor leste'],
  png: ['papua new guinea'],
  car: ['central african republic'],
  russia: ['russian federation'],
  laos: ['lao pdr', 'lao peoples democratic republic'],
  syria: ['syrian arab republic'],
  iran: ['islamic republic of iran'],
  tanzania: ['united republic of tanzania'],
  moldova: ['republic of moldova'],
  venezuela: ['bolivarian republic of venezuela'],
  bolivia: ['plurinational state of bolivia'],
  brunei: ['brunei darussalam'],
  'st lucia': ['saint lucia'],
  'st kitts and nevis': ['saint kitts and nevis'],
  'st vincent': ['saint vincent and the grenadines'],
  'trinidad': ['trinidad and tobago'],
  'antigua': ['antigua and barbuda'],
  'gambia': ['the gambia'],
  'bahamas': ['the bahamas'],
};

/**
 * Case, accents, punctuation and the definite article, gone.
 *
 * Accent folding is shared with the app's search so that "Cote d'Ivoire" and
 * "Côte d'Ivoire" normalise the same way, which they must — a quiz that
 * demanded the circumflex would be unplayable on a phone keyboard.
 */
export function normaliseAnswer(raw: string): string {
  return fold(raw ?? '')
    .replace(/[.,'`’\-_()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the /, '');
}

/**
 * The name with its filler words removed — "kingdom of eswatini" → "eswatini".
 *
 * Only ever compared against another reduced form, and only after the alias
 * table has had its say, because reducing is lossy in exactly the way the two
 * Congos demonstrate.
 */
export function reducedForm(normalised: string): string {
  const kept = normalised.split(' ').filter(word => word && !FILLER.has(word));
  // Everything was filler ("republic of the union"): fall back to the whole
  // string rather than returning nothing, which would match everything.
  return kept.length > 0 ? kept.join(' ') : normalised;
}

/**
 * Damerau-Levenshtein distance, capped.
 *
 * Damerau rather than plain Levenshtein because a swapped pair of adjacent
 * letters — "Portgual" for "Portugal" — is the most common typing mistake
 * there is, and plain Levenshtein charges two edits for it, which is the whole
 * budget for a name that length.
 *
 * Capped because the answer is either close or it is wrong: once a guess is
 * three edits away there is no score to be had, and stopping early keeps this
 * cheap enough to run against every country on every question.
 */
export function editDistance(a: string, b: string, cap = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > cap) return cap + 1;

  // Three rows, because a transposition looks back two.
  let twoBack: number[] | null = null;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let rowMin = i;

    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + cost
      );

      if (
        twoBack &&
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        value = Math.min(value, twoBack[j - 2] + 1);
      }

      current.push(value);
      if (value < rowMin) rowMin = value;
    }

    // Every path through this row is already past the cap.
    if (rowMin > cap) return cap + 1;
    twoBack = previous;
    previous = current;
  }

  return previous[b.length];
}

/**
 * How many characters of typo to forgive, by length of the answer.
 *
 * Short names get no slack: Chad, Cuba, Iran, Iraq, Mali, Oman, Peru and Togo
 * are each one edit from another real country or an ordinary word, and a free
 * edit there scores answers that are simply wrong.
 *
 * The budget can be reasonably generous above that only because isCorrectAnswer
 * refuses an ambiguous fuzzy match outright — see the `others` argument. Length
 * alone was not enough: Gambia and Zambia are one edit apart at six characters,
 * as are Ireland and Iceland at seven.
 */
export function allowedTypos(answerLength: number): number {
  if (answerLength <= 5) return 0;
  if (answerLength <= 9) return 1;
  return 2;
}

/** The closest any of `names` gets to the guess, capped at `cap`. */
function bestDistance(typed: string, names: string[], cap: number): number {
  return names.reduce(
    (best, name) => Math.min(best, editDistance(typed, name, cap)),
    cap + 1
  );
}

/**
 * Whether a typed guess counts as naming this country.
 *
 * `acceptedNames` is the dataset's name plus any others it is legitimately
 * known by — pass both ADMIN and NAME from the GeoJSON, since they differ for
 * a good number of countries.
 *
 * `others` is every *other* country's names. It is what makes the typo
 * forgiveness safe: a near-miss is only credited when it is nearer to this
 * country than to any other. Without it, "Gambia" scores as Zambia and
 * "Ireland" as Iceland, which is worse than being strict. Omitting it disables
 * the check, which is fine for a one-off comparison but never for scoring.
 */
export function isCorrectAnswer(
  guess: string,
  acceptedNames: string[],
  others: string[][] = []
): boolean {
  const typed = normaliseAnswer(guess);
  if (!typed) return false;

  const accepted = acceptedNames
    .map(normaliseAnswer)
    .filter(name => name.length > 0);

  if (accepted.length === 0) return false;

  // 1. Straight match on any accepted spelling.
  if (accepted.includes(typed)) return true;

  // 2. An alias the player typed, pointing at one of the accepted names.
  const aliasTargets = ALIASES[typed];
  if (aliasTargets) {
    const targets = aliasTargets.map(normaliseAnswer);
    if (accepted.some(name => targets.includes(name))) return true;
    // Aliases are also checked reduced, so "usa" reaches "united states of
    // america" whichever of the two spellings the dataset carries.
    const reducedTargets = targets.map(reducedForm);
    if (accepted.some(name => reducedTargets.includes(reducedForm(name)))) return true;
  }

  // 3. Filler-stripped comparison, for "Republic of X" typed as "X".
  const typedReduced = reducedForm(typed);
  if (accepted.some(name => reducedForm(name) === typedReduced)) return true;

  // 4. A typo — but only one that points at this country and no other.
  const budget = Math.max(...accepted.map(name => allowedTypos(name.length)));
  if (budget === 0) return false;

  const distance = bestDistance(typed, accepted, budget);
  if (distance > budget) return false;

  // An equally close rival means the guess does not identify anything. Scoring
  // it would be a coin flip dressed up as knowledge.
  const ambiguous = others.some(rivalNames => {
    const rivals = rivalNames.map(normaliseAnswer).filter(Boolean);
    return rivals.length > 0 && bestDistance(typed, rivals, distance) <= distance;
  });

  return !ambiguous;
}
