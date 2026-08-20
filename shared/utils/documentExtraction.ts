import { ParsedAccommodation, ParsedFlight, ParsedFlightSegment } from '../types';
import { calculateNights, parseBookingDate } from './bookingParser';

/**
 * Turning a language model's answer into a booking the review screens can show.
 *
 * Everything here is pure string and object work with no dependency on the
 * model runtime, which is deliberate: this is the part most likely to be wrong,
 * and it can be exercised in Node against a table of malformed answers without
 * a device, a build, or three gigabytes of weights. See the constraints in
 * docs/on-device-llm-integration.md §6 — every one of the defences below exists
 * because the corresponding failure is silent.
 *
 * Nothing here throws. A model that returns prose, half a JSON object, or a
 * reasoning monologue produces a null result, and the caller falls back.
 */

export type ScanKind = 'accommodation' | 'flight';

/* -------------------------------------------------------------------------- */
/* What the model is asked for                                                 */
/* -------------------------------------------------------------------------- */

/**
 * The JSON shape requested of the model, as a schema for `response_format`.
 *
 * Kept deliberately flat and shallow. A constrained decoder pays for every
 * level of nesting in tokens, and each optional branch is another way for a
 * small model to wander — so dates are plain strings validated afterwards
 * rather than schema-enforced formats the model would fight.
 */
export const ACCOMMODATION_SCHEMA = {
  type: 'object',
  properties: {
    propertyName: { type: 'string' },
    city: { type: 'string' },
    country: { type: 'string' },
    checkInDate: { type: 'string' },
    checkOutDate: { type: 'string' },
    roomType: { type: 'string' },
    confirmationNumber: { type: 'string' },
    totalPrice: { type: 'string' },
    currency: { type: 'string' },
  },
  required: ['propertyName'],
} as const;

export const FLIGHT_SCHEMA = {
  type: 'object',
  properties: {
    bookingReference: { type: 'string' },
    passengerName: { type: 'string' },
    totalPrice: { type: 'string' },
    currency: { type: 'string' },
    segments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          airline: { type: 'string' },
          flightNumber: { type: 'string' },
          departureAirport: { type: 'string' },
          departureCity: { type: 'string' },
          departureCountry: { type: 'string' },
          arrivalAirport: { type: 'string' },
          arrivalCity: { type: 'string' },
          arrivalCountry: { type: 'string' },
          departureDate: { type: 'string' },
          departureTime: { type: 'string' },
          arrivalDate: { type: 'string' },
          arrivalTime: { type: 'string' },
        },
      },
    },
  },
  required: ['segments'],
} as const;

/**
 * The instruction sent with the document.
 *
 * Says "leave it out" rather than "use null" because an empty string is one
 * token and a wrong guess is expensive — a hallucinated confirmation number is
 * worse than a blank field the user fills in at the desk.
 */
export function buildExtractionPrompt(kind: ScanKind): string {
  const shared =
    'You are reading a travel booking document. Extract only what is actually ' +
    'written in it. Do not guess, infer, or invent any value. Omit any field ' +
    'you cannot read. Reply with JSON only.';

  if (kind === 'flight') {
    return (
      `${shared} Include one entry in "segments" for every flight leg in the ` +
      'document, in the order flown, including return legs and connections. ' +
      'Give dates as YYYY-MM-DD and times as 24-hour HH:MM in the local time ' +
      'printed on the ticket.'
    );
  }

  return `${shared} Give dates as YYYY-MM-DD.`;
}

/* -------------------------------------------------------------------------- */
/* Getting to the JSON                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Removes a reasoning block the chat template emitted inline.
 *
 * A *closed* block is deliberation followed by the answer, so it is dropped and
 * what follows is kept. An *unclosed* one means the model never stopped
 * thinking, and everything present is deliberation — there is no answer in
 * there to find. See §5.3: with a thinking budget of zero this should not
 * happen, but "should not" is not a reason to render a monologue.
 */
export function stripReasoning(text: string): string {
  const openTag = /<(think|thinking|reasoning)>/i.exec(text);
  if (!openTag) return text;

  const closeTag = /<\/(think|thinking|reasoning)>/i.exec(text);
  if (!closeTag) return '';

  return text.slice(0, openTag.index) + text.slice(closeTag.index + closeTag[0].length);
}

/**
 * The first balanced JSON object in a string, or null.
 *
 * Walks the text rather than matching a regex, because the brace that closes
 * the object cannot be found by pattern: a property value containing `}` — a
 * hotel called "The Brace}" is silly, but an address or a cancellation policy
 * with one is not — ends the match in the wrong place. Quotes and backslash
 * escapes are tracked so braces inside strings do not count.
 *
 * A truncated object (the model hit its token limit mid-value) is closed off
 * and returned rather than discarded: the fields that did arrive are still
 * worth showing on a review screen the user is going to check anyway.
 */
export function extractJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;

  // What it would take to close everything opened so far, innermost last.
  // A stack rather than a count because a flight's `segments` array has to be
  // closed with the right bracket, in the right order, when the answer is cut
  // off inside it.
  const closers: string[] = [];
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i += 1) {
    const char = text[i];

    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === '\\') {
      // Only meaningful inside a string; harmless anywhere else.
      escaped = inString;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (char === '{') closers.push('}');
    else if (char === '[') closers.push(']');
    else if (char === '}' || char === ']') {
      closers.pop();
      if (closers.length === 0) return text.slice(start, i + 1);
    }
  }

  // Ran out of text with the object still open — salvage it.
  let salvaged = text.slice(start);
  if (inString) salvaged += '"';
  // A value cut off mid-write leaves a dangling key or comma that no parser
  // will take; drop back to the last complete property.
  salvaged = salvaged.replace(/,\s*"[^"]*"\s*:\s*$/, '').replace(/,\s*$/, '');
  return salvaged + closers.reverse().join('');
}

/**
 * The model's answer as an object, or null if there isn't one in there.
 *
 * Tries the salvaged text first and then, if that fails to parse, the same text
 * with a trailing comma removed — the single most common way a truncated object
 * is malformed.
 */
export function readJsonObject(raw: string): Record<string, unknown> | null {
  const text = stripReasoning(raw ?? '').trim();
  if (!text) return null;

  const candidate = extractJsonObject(text);
  if (!candidate) return null;

  for (const attempt of [candidate, candidate.replace(/,(\s*[}\]])/g, '$1')]) {
    try {
      const parsed: unknown = JSON.parse(attempt);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try the next repair; a total failure returns null below.
    }
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/* Coercing the values                                                         */
/* -------------------------------------------------------------------------- */

/**
 * A trimmed string, or null.
 *
 * Numbers are accepted because a model asked for a string confirmation number
 * will sometimes hand back a bare number, and rejecting that would throw away a
 * value that is perfectly readable. Everything else — objects, arrays, booleans
 * — is a wrong answer rather than a formatting quirk, and becomes null.
 *
 * The placeholder words are what a model reaches for when told to omit a field
 * and it would rather fill one in. Stored verbatim they become a hotel called
 * "unknown".
 */
const PLACEHOLDERS = new Set([
  'null', 'n/a', 'na', 'none', 'unknown', 'not specified', 'not provided',
  'not available', 'undefined', '-', '--', 'tbd', 'string',
]);

export function readString(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value !== 'string') return null;

  const trimmed = value.trim();
  if (!trimmed || PLACEHOLDERS.has(trimmed.toLowerCase())) return null;
  return trimmed;
}

/** A date in whatever form the model wrote it, as yyyy-mm-dd. */
export function readDate(value: unknown): string | null {
  const text = readString(value);
  return text ? parseBookingDate(text) : null;
}

/**
 * A 24-hour HH:MM, or null.
 *
 * Accepts the 12-hour form as well, because a ticket printed as "7:05 PM" is
 * routinely copied through as written however firmly the prompt asked for 24.
 */
export function readTime(value: unknown): string | null {
  const text = readString(value);
  if (!text) return null;

  const match = /^(\d{1,2})[:.](\d{2})\s*(am|pm)?/i.exec(text);
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.toLowerCase();

  if (minutes > 59) return null;
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  if (hours > 23) return null;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * A price, or null. Strips the currency symbols, thousands separators and
 * stray words a model leaves attached to a number it was asked to give plainly.
 *
 * A comma is a decimal point in most of Europe, so "1.234,56" and "1,234.56"
 * are the same amount written two ways; whichever separator comes last is the
 * decimal one.
 */
export function readAmount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;

  const text = readString(value);
  if (!text) return null;

  const digits = text.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(digits)) return null;

  const lastComma = digits.lastIndexOf(',');
  const lastDot = digits.lastIndexOf('.');

  let normalised: string;
  if (lastComma > lastDot) {
    normalised = digits.replace(/\./g, '').replace(',', '.');
  } else {
    normalised = digits.replace(/,/g, '');
  }

  const amount = Number.parseFloat(normalised);
  return Number.isFinite(amount) ? amount : null;
}

/** An ISO 4217 code, or null. Three letters is the whole test. */
export function readCurrency(value: unknown): string | null {
  const text = readString(value);
  if (!text) return null;

  const code = /\b([A-Za-z]{3})\b/.exec(text)?.[1];
  return code ? code.toUpperCase() : null;
}

/* -------------------------------------------------------------------------- */
/* Building the results                                                        */
/* -------------------------------------------------------------------------- */

/** Where the scan came from, carried onto whatever the read produces. */
export interface ScanSource {
  /** The document's own text, or a note of what was scanned when there is none. */
  rawText: string;
  /** The photo or PDF, for filing alongside the booking. */
  sourceUri?: string | null;
}

/**
 * An accommodation booking out of the model's answer, or null when there is no
 * usable object in it.
 *
 * A parse with no property name comes back null rather than as a low-confidence
 * result: it is the one field the review screen cannot open without, and the
 * caller's fallback is better than an empty form.
 */
export function readAccommodation(
  answer: string,
  { rawText, sourceUri = null }: ScanSource
): ParsedAccommodation | null {
  const json = readJsonObject(answer);
  if (!json) return null;

  const propertyName = readString(json.propertyName);
  if (!propertyName) return null;

  const checkInDate = readDate(json.checkInDate);
  const checkOutDate = readDate(json.checkOutDate);

  return {
    source: 'unknown',
    propertyName,
    city: readString(json.city),
    country: readString(json.country),
    checkInDate,
    checkOutDate,
    nights: checkInDate && checkOutDate ? calculateNights(checkInDate, checkOutDate) : null,
    roomType: readString(json.roomType),
    confirmationNumber: readString(json.confirmationNumber),
    totalPrice: readAmount(json.totalPrice),
    currency: readCurrency(json.currency),
    cancellationPolicy: null,
    rawText,
    // Same rule the email parsers score by: what was booked and when.
    confidence: checkInDate && checkOutDate ? 'high' : checkInDate || checkOutDate ? 'medium' : 'low',
    sourceUri,
  };
}

/** One leg, or null when it holds nothing worth showing as a leg. */
function readSegment(value: unknown): ParsedFlightSegment | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;

  const segment: ParsedFlightSegment = {
    airline: readString(raw.airline),
    flightNumber: readString(raw.flightNumber),
    departureAirport: readString(raw.departureAirport),
    departureCity: readString(raw.departureCity),
    departureCountry: readString(raw.departureCountry),
    arrivalAirport: readString(raw.arrivalAirport),
    arrivalCity: readString(raw.arrivalCity),
    arrivalCountry: readString(raw.arrivalCountry),
    departureDate: readDate(raw.departureDate),
    departureTime: readTime(raw.departureTime),
    arrivalDate: readDate(raw.arrivalDate),
    arrivalTime: readTime(raw.arrivalTime),
  };

  // A leg that named nowhere and no flight is the model padding the array out
  // to look complete. Dates alone don't make it real either.
  const identifies =
    segment.flightNumber ??
    segment.arrivalAirport ??
    segment.arrivalCity ??
    segment.departureAirport ??
    segment.departureCity;

  return identifies ? segment : null;
}

/**
 * A flight booking out of the model's answer, or null.
 *
 * Null when no leg survived: a flight with no legs is not a flight, and the
 * booking reference on its own has nowhere to go.
 */
export function readFlight(
  answer: string,
  { rawText, sourceUri = null }: ScanSource
): ParsedFlight | null {
  const json = readJsonObject(answer);
  if (!json) return null;

  const rawSegments = Array.isArray(json.segments) ? json.segments : [];
  const segments = rawSegments
    .map(readSegment)
    .filter((segment): segment is ParsedFlightSegment => segment !== null);

  if (segments.length === 0) return null;

  const dated = segments.filter(s => s.departureDate).length;

  return {
    segments,
    bookingReference: readString(json.bookingReference),
    passengerName: readString(json.passengerName),
    totalPrice: readAmount(json.totalPrice),
    currency: readCurrency(json.currency),
    rawText,
    // Every leg dated is the whole itinerary; some dated is workable; none
    // means the review screen is going to be doing the work.
    confidence: dated === segments.length ? 'high' : dated > 0 ? 'medium' : 'low',
    sourceUri,
  };
}
