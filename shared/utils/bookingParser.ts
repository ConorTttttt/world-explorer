import { BookingSource, ParsedAccommodation } from '../types';
import { CURRENCY_SYMBOLS } from './currency';

/**
 * Reading an accommodation confirmation email into something the app can use.
 *
 * Everything here is pure text work over something the user pasted in
 * themselves — no network, no upload. Booking.com, Agoda and Hostelworld each
 * word their emails differently, and none of those wordings are a format anyone
 * promised to keep, so every field is a list of patterns tried in order with a
 * `confidence` at the end saying how much of the result to believe. Nothing is
 * ever written anywhere on the strength of a parse alone: the review screen
 * decides, and `rawText` is carried along so it always can.
 */

/* -------------------------------------------------------------------------- */
/* Dates                                                                       */
/* -------------------------------------------------------------------------- */

/** Full and abbreviated month names, lowercased. */
const MONTHS: Record<string, number> = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sept: 9, sep: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
};

/**
 * Dates outside this span aren't dates. Confirmation emails are full of numbers
 * that read like one — an eight digit booking reference, a room count, a
 * postcode — and a "booking" in 1970 or 2140 is a misread, not a booking.
 */
const MIN_YEAR = 2020;
const MAX_YEAR = 2035;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** yyyy-mm-dd, or null when the three numbers aren't a plausible date. */
function toIsoDate(year: number, month: number, day: number): string | null {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

function monthNumber(name: string): number {
  return MONTHS[name.trim().toLowerCase()] ?? NaN;
}

/**
 * A date out of whatever a confirmation email calls a date, as yyyy-mm-dd.
 *
 * The patterns are tried in order and the first one that produces a *plausible*
 * date wins — a pattern that matches but yields nonsense (a "month" of 'from',
 * a year of 1200) falls through to the next rather than failing the whole
 * parse, because these regexes are loose by necessity and often match a line
 * that only looked like a date.
 */
export function parseBookingDate(raw: string): string | null {
  const text = (raw ?? '').trim();
  if (!text) return null;

  // ISO: 2025-06-14
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) {
    const date = toIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (date) return date;
  }

  // Day first, with an optional day name in front — one pattern covers both
  // "Saturday, 14 June 2025" and a bare "14 Jun 2025", since the day name is
  // all that separates them.
  const dayFirst = /(?:\w+,?\s+)?(\d{1,2})\s+(\w+)\s+(\d{4})/.exec(text);
  if (dayFirst) {
    const date = toIsoDate(Number(dayFirst[3]), monthNumber(dayFirst[2]), Number(dayFirst[1]));
    if (date) return date;
  }

  // Month first: June 14, 2025 / Jun 14 2025
  const monthFirst = /(\w+)\s+(\d{1,2}),?\s+(\d{4})/.exec(text);
  if (monthFirst) {
    const date = toIsoDate(Number(monthFirst[3]), monthNumber(monthFirst[1]), Number(monthFirst[2]));
    if (date) return date;
  }

  // All numeric: 14/06/2025 or 14-06-2025.
  //
  // Day first is the reading, because all three sites write European order and
  // reading 06/07 the American way would move a booking a month without ever
  // looking wrong. The American order is only tried when the day-first reading
  // is impossible — 06/14/2025 has no fourteenth month, so it can only be the
  // fourteenth of June. A date where both readings work stays European.
  const numeric = /(\d{2})[\/\-](\d{2})[\/\-](\d{4})/.exec(text);
  if (numeric) {
    const first = Number(numeric[1]);
    const second = Number(numeric[2]);
    const year = Number(numeric[3]);
    return toIsoDate(year, second, first) ?? toIsoDate(year, first, second);
  }

  return null;
}

const MS_PER_DAY = 86_400_000;
/** A stay longer than this is two bookings misread as one. */
const MAX_NIGHTS = 365;

/**
 * Midnight UTC for a yyyy-mm-dd string, or null when it isn't one.
 *
 * UTC on both sides so the difference is always an exact multiple of a day —
 * local parsing lands on 23- and 25-hour gaps across a DST boundary and rounds
 * a stay to the wrong number of nights. Date.parse rejects out-of-range fields
 * in this format, so an impossible "2025-02-31" is caught here too.
 */
function utcMidnight(date: string): number | null {
  const text = (date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const ms = Date.parse(`${text}T00:00:00Z`);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Nights between two yyyy-mm-dd dates, or null if either isn't a real date or
 * the pair doesn't describe a stay. A same-day check-in and check-out is zero
 * nights rather than an error: day rooms exist, and the parser shouldn't be the
 * one to argue.
 */
export function calculateNights(checkIn: string, checkOut: string): number | null {
  const start = utcMidnight(checkIn);
  const end = utcMidnight(checkOut);
  if (start === null || end === null) return null;

  const nights = Math.round((end - start) / MS_PER_DAY);
  if (nights < 0 || nights > MAX_NIGHTS) return null;
  return nights;
}

/* -------------------------------------------------------------------------- */
/* Money                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Symbols as confirmation emails actually write them, mapped to ISO codes.
 *
 * Two of these are genuinely ambiguous: '$' belongs to a dozen countries and
 * 'kr' to four Nordic ones. They resolve to the most likely of each and the
 * review screen lets the currency be corrected — an ISO code sitting next to
 * the amount settles it outright, which is why codes are looked for first.
 */
const CURRENCY_TOKENS: { token: string; code: string }[] = [
  { token: '£', code: 'GBP' },
  { token: '€', code: 'EUR' },
  { token: '¥', code: 'JPY' },
  { token: '₹', code: 'INR' },
  { token: '฿', code: 'THB' },
  { token: '₩', code: 'KRW' },
  { token: 'zł', code: 'PLN' },
  { token: 'RM', code: 'MYR' },
  { token: 'Rp', code: 'IDR' },
  { token: 'kr', code: 'SEK' },
  // Last of the symbols: 'RM' and 'Rp' would otherwise never be reached in the
  // Malaysian and Indonesian emails that also print a '$' conversion.
  { token: '$', code: 'USD' },
];

/**
 * A number with optional grouping and up to two decimals. Grouping is allowed
 * on spaces as well as commas and dots because French and Polish emails write
 * "1 234,56", and the separators are only told apart once the whole run is in
 * hand — see toAmount().
 */
const NUMBER_SOURCE = '\\d+(?:[ ,.\\u00A0]\\d{3})*(?:[.,]\\d{1,2})?';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A grouped number as a number, whichever way round its separators run.
 *
 * The last separator is the decimal point, except when it's grouping —
 * recognised by having exactly three digits after it and nothing else in the
 * string to say otherwise. Getting this backwards turns €120,00 into €12,000,
 * so it's worth the care.
 */
function toAmount(raw: string): number | null {
  // \s covers the non-breaking spaces a grouped number is often written with.
  const compact = raw.replace(/\s/g, '');
  if (!compact) return null;

  const lastComma = compact.lastIndexOf(',');
  const lastDot = compact.lastIndexOf('.');
  const separator = Math.max(lastComma, lastDot);

  let normalised = compact;
  if (separator !== -1) {
    const trailingDigits = compact.length - separator - 1;
    const bothKinds = lastComma !== -1 && lastDot !== -1;
    const repeated = compact.split(compact[separator]).length > 2;
    const isDecimalPoint = bothKinds || (!repeated && trailingDigits !== 3);

    normalised = isDecimalPoint
      ? `${compact.slice(0, separator).replace(/[.,]/g, '')}.${compact.slice(separator + 1)}`
      : compact.replace(/[.,]/g, '');
  }

  const value = Number(normalised);
  return Number.isFinite(value) ? value : null;
}

/**
 * The price out of a line like "Total: £1,234.56" or "Total charges 1 200 SEK".
 *
 * A number with no currency anywhere near it still comes back — knowing the
 * amount but not the currency is worth something, and the review screen can ask
 * for the missing half. Both are null only when there was no number at all.
 */
export function extractCurrency(priceString: string): { amount: number | null; currency: string | null } {
  const text = (priceString ?? '').trim();
  if (!text) return { amount: null, currency: null };

  // An ISO code next to the number, either side of it. Uppercase only, and only
  // codes the app knows: lowercase "for 120" would otherwise be read as a
  // currency called FOR, and "VAT 20" as one called VAT.
  const isoBefore = new RegExp(`\\b([A-Z]{3})\\s*(${NUMBER_SOURCE})`).exec(text);
  if (isoBefore && CURRENCY_SYMBOLS[isoBefore[1]] !== undefined) {
    return { amount: toAmount(isoBefore[2]), currency: isoBefore[1] };
  }

  const isoAfter = new RegExp(`(${NUMBER_SOURCE})\\s*([A-Z]{3})\\b`).exec(text);
  if (isoAfter && CURRENCY_SYMBOLS[isoAfter[2]] !== undefined) {
    return { amount: toAmount(isoAfter[1]), currency: isoAfter[2] };
  }

  // A symbol, which has to be touching the number to count — 'kr' and 'RM' are
  // ordinary letters and would otherwise be found in the middle of a word.
  for (const { token, code } of CURRENCY_TOKENS) {
    const symbol = escapeRegExp(token);

    const before = new RegExp(`${symbol}\\s*(${NUMBER_SOURCE})`, 'i').exec(text);
    if (before) return { amount: toAmount(before[1]), currency: code };

    const after = new RegExp(`(${NUMBER_SOURCE})\\s*${symbol}`, 'i').exec(text);
    if (after) return { amount: toAmount(after[1]), currency: code };
  }

  const bare = new RegExp(NUMBER_SOURCE).exec(text);
  if (bare) return { amount: toAmount(bare[0]), currency: null };

  return { amount: null, currency: null };
}

/* -------------------------------------------------------------------------- */
/* Which site it came from                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Which site sent the email, by the wording each one is recognisable by.
 *
 * Checked in this order, first hit winning. Booking.com goes first because it
 * is the one whose emails get forwarded, quoted and replied to most, and the
 * others rarely use its phrasing; 'agoda' is a single check because the domain
 * and the booking-id label both contain it.
 */
export function detectBookingSource(text: string): BookingSource {
  const body = (text ?? '').toLowerCase();

  if (
    body.includes('booking.com') ||
    body.includes('confirmation number:') ||
    (body.includes('booking confirmation') && body.includes('check-in'))
  ) {
    return 'booking';
  }

  if (body.includes('agoda')) return 'agoda';

  if (
    body.includes('hostelworld') ||
    body.includes('hostel world') ||
    (body.includes('booking number:') && body.includes('arrival:'))
  ) {
    return 'hostelworld';
  }

  return 'unknown';
}

/* -------------------------------------------------------------------------- */
/* Shared field extraction                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Line endings normalised, with a newline forced onto the end.
 *
 * Nearly every pattern below ends at a line break, so a field sitting on the
 * very last line of the text would never match — and a pasted email almost
 * never carries its final newline.
 */
function prepare(text: string): string {
  return `${(text ?? '').replace(/\r\n?/g, '\n')}\n`;
}

/** Collapses runs of whitespace and drops the punctuation a capture trails. */
function tidy(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[,;:|\-–—]+$/, '')
    .trim();
}

/** A pattern, and which group of it holds the value. Group 1 unless stated. */
type Pattern = RegExp | { re: RegExp; group: number };

/** The first pattern that matches with something in it, untouched. */
function capture(text: string, patterns: Pattern[]): string | null {
  for (const pattern of patterns) {
    const re = pattern instanceof RegExp ? pattern : pattern.re;
    const group = pattern instanceof RegExp ? 1 : pattern.group;

    const match = re.exec(text);
    const value = match?.[group]?.trim();
    if (value) return value;
  }
  return null;
}

/** As capture(), tidied up for display. */
function field(text: string, patterns: Pattern[]): string | null {
  const value = capture(text, patterns);
  if (value === null) return null;
  return tidy(value) || null;
}

/**
 * The first pattern whose capture reads as a date. Not simply the first pattern
 * that matches: "Check-in: from 15:00" matches the check-in pattern and holds
 * no date at all, and the next pattern along usually does.
 */
function firstDate(text: string, patterns: RegExp[]): string | null {
  for (const re of patterns) {
    const match = re.exec(text);
    if (!match) continue;

    const date = parseBookingDate(match[1] ?? '');
    if (date) return date;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Addresses                                                                   */
/* -------------------------------------------------------------------------- */

/** A postcode as the three sites write one — UK, US ZIP, or Continental. */
const POSTCODE = /\b(?:[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}|\d{4,6}(?:-\d{4})?)\b/i;

/**
 * An address block: everything up to a blank line or the next labelled field,
 * since an address runs to two or three lines as often as one.
 */
const ADDRESS_BLOCK = /(?:Property\s+address|Address)[:\s]+(.+?)(?:\n\s*\n|\n(?=[^\n:]{1,24}:)|$)/is;

/** The segment with its postcode taken out, or null if nothing readable is left. */
function stripPostcode(segment: string): string | null {
  const cleaned = tidy(segment.replace(POSTCODE, ' '));
  // A bare house number is a street line, not a city.
  if (!cleaned || !/[A-Za-zÀ-ÿ]/.test(cleaned)) return null;
  return cleaned;
}

/**
 * City and country out of a free-text address.
 *
 * Addresses run "street, postcode city, country" across most of Europe and
 * "street, city, state zip, country" in the US, so the two segments worth
 * having are the last two either way — with the postcode stripped off the city,
 * since it shares that segment as often as not. Line breaks count as separators
 * alongside commas, because a multi-line address uses them for the same job.
 *
 * A single segment is read as a city: the fields this gets handed ("Location:
 * Rome") hold one far more often than they hold a country.
 */
function parseAddress(address: string): { city: string | null; country: string | null } {
  const segments = address
    .split(/[,\n]/)
    .map(tidy)
    .filter(Boolean);

  if (segments.length === 0) return { city: null, country: null };
  if (segments.length === 1) return { city: stripPostcode(segments[0]), country: null };

  const country = segments[segments.length - 1];
  for (let i = segments.length - 2; i >= 0; i--) {
    const city = stripPostcode(segments[i]);
    if (city) return { city, country };
  }

  return { city: null, country };
}

/** Words that end a property name without naming a place. */
const NOT_A_CITY = new Set([
  'hostel', 'hostels', 'hotel', 'hotels', 'inn', 'lodge', 'house', 'rooms',
  'suites', 'apartments', 'apartment', 'backpackers', 'guesthouse', 'hostal',
  'residence', 'central', 'centre', 'center', 'downtown', 'station', 'beach',
  'park', 'plaza', 'palace', 'resort', 'camp', 'spa', 'bar',
]);

/**
 * The city out of a hostel's name — "Generator Rome", "Wombat's Vienna".
 *
 * Only the last word, and only when it reads like a place. This is a guess
 * standing in for an address the email never gave, and a confidently wrong city
 * would be pinned on a map; no city at all just asks the user.
 */
function cityFromPropertyName(name: string): string | null {
  const words = name.split(/\s+/).filter(Boolean);
  const last = (words[words.length - 1] ?? '').replace(/[^A-Za-zÀ-ÿ'-]+$/, '');

  if (last.length <= 3) return null;
  if (NOT_A_CITY.has(last.toLowerCase())) return null;
  if (!/^[A-ZÀ-Þ]/.test(last)) return null;

  return last;
}

/**
 * Where the property is. Every site labels this differently and half of them
 * don't label it at all, so this works down from what was stated outright to
 * what can be read out of the property's own name.
 */
function extractLocation(
  body: string,
  propertyName: string | null,
  useNameAsCityHint = false
): { city: string | null; country: string | null } {
  let city = field(body, [/\bCity[:\s]+(.+?)\n/i]);
  let country = field(body, [/\bCountry[:\s]+(.+?)\n/i]);

  if (!city || !country) {
    const address = capture(body, [ADDRESS_BLOCK, /\bLocation[:\s]+(.+?)\n/i]);
    if (address) {
      const parsed = parseAddress(address);
      city = city ?? parsed.city;
      country = country ?? parsed.country;
    }
  }

  // Property names carry the city surprisingly often: "Hotel Artemide, Rome"
  // and "Generator Rome" both name it, they just disagree about how.
  if (!city && propertyName) {
    const comma = propertyName.lastIndexOf(',');
    if (comma > 0) city = tidy(propertyName.slice(comma + 1)) || null;
    else if (useNameAsCityHint) city = cityFromPropertyName(propertyName);
  }

  return { city, country };
}

/* -------------------------------------------------------------------------- */
/* Assembling a result                                                         */
/* -------------------------------------------------------------------------- */

/**
 * How much of the parse to believe, from the two things that make a booking
 * usable: what was booked and when. Everything else can be filled in by hand
 * afterwards, but a stay with no name or no dates isn't a stay yet.
 */
function scoreConfidence(
  propertyName: string,
  checkInDate: string | null,
  checkOutDate: string | null
): ParsedAccommodation['confidence'] {
  if (!propertyName) return 'low';
  if (checkInDate && checkOutDate) return 'high';
  if (!checkInDate && !checkOutDate) return 'low';
  return 'medium';
}

/** Shared tail end of all three parsers: the derived night count and the score. */
function build(fields: Omit<ParsedAccommodation, 'nights' | 'confidence'>): ParsedAccommodation {
  const { propertyName, checkInDate, checkOutDate } = fields;

  return {
    ...fields,
    nights: checkInDate && checkOutDate ? calculateNights(checkInDate, checkOutDate) : null,
    confidence: scoreConfidence(propertyName, checkInDate, checkOutDate),
  };
}

/* -------------------------------------------------------------------------- */
/* Booking.com                                                                 */
/* -------------------------------------------------------------------------- */

export function parseBookingCom(text: string): ParsedAccommodation {
  const body = prepare(text);

  const propertyName = field(body, [
    /(?:Your booking at|You['’]re staying at|staying at)\s+(.+?)(?:\n|is confirmed|,)/i,
    /(?:Booking confirmation|Confirmed)\s*[-–:]\s*(.+?)\n/i,
    /booking at\s+(.+?)(?:\s+is|\s+has|\n)/i,
  ]);

  const checkInDate = firstDate(body, [
    /Check[\s-]?in[:\s]+(.+?)(?:\n|Check)/i,
    /Arrival[:\s]+(.+?)\n/i,
  ]);

  const checkOutDate = firstDate(body, [
    /Check[\s-]?out[:\s]+(.+?)\n/i,
    /Departure[:\s]+(.+?)\n/i,
  ]);

  const confirmationNumber = field(body, [
    /Confirmation\s+(?:number|no\.?)[:\s]+(\d{8,12})/i,
    /Booking\s+(?:number|no\.?|ID)[:\s]+([\w\d]+)/i,
  ]);

  const roomType = field(body, [
    /Room\s+type[:\s]+(.+?)\n/i,
    /(?:Room|Accommodation)[:\s]+(.+?)\n/i,
  ]);

  const price = extractCurrency(
    field(body, [
      /Total\s+(?:price|amount|cost)[:\s]+(.+?)\n/i,
      /(?:Grand\s+)?Total[:\s]+(.+?)\n/i,
    ]) ?? ''
  );

  const cancellationPolicy = field(body, [
    { re: /(?:Free cancellation|Cancel for free).+?(?:\n|\.)/i, group: 0 },
    { re: /Cancellation policy[:\s]+(.+?)(?:\n\s*\n|\n(?=[A-Z]))/is, group: 1 },
  ]);

  const { city, country } = extractLocation(body, propertyName);

  return build({
    source: 'booking',
    propertyName: propertyName ?? '',
    city,
    country,
    checkInDate,
    checkOutDate,
    roomType,
    confirmationNumber,
    totalPrice: price.amount,
    currency: price.currency,
    cancellationPolicy,
    rawText: text,
  });
}

/* -------------------------------------------------------------------------- */
/* Agoda                                                                       */
/* -------------------------------------------------------------------------- */

/** Agoda states a stay as a range as often as it labels the two ends. */
const AGODA_FROM = /\bFrom[:\s]+(.+?)(?:\n|\s+to\s)/i;

export function parseAgoda(text: string): ParsedAccommodation {
  const body = prepare(text);

  const propertyName = field(body, [
    /(?:Your booking at|\bat the|staying at|property:)\s+(.+?)(?:\n|is\s+confirmed)/i,
    /Agoda\s+booking\s+(?:at|for)\s+(.+?)(?:\n|\s+has)/i,
    /booking\s+(?:at|for|confirmed)[:\s]+(.+?)(?:\n|–|-)/i,
  ]);

  const labelledCheckIn: RegExp[] = [
    /Check[\s-]?in[:\s]+(.+?)(?:\n|Check)/i,
    /Arrival\s*(?:date)?[:\s]+(.+?)\n/i,
  ];
  const checkInDate = firstDate(body, [...labelledCheckIn, AGODA_FROM]);

  // "To: …" only means a check-out when the check-in came from the "From: …" it
  // pairs with. On its own that line is as likely to be a forwarded mail header
  // as a date.
  const usedRange = checkInDate !== null && firstDate(body, labelledCheckIn) === null;

  const checkOutDate = firstDate(body, [
    /Check[\s-]?out[:\s]+(.+?)\n/i,
    /Departure\s*(?:date)?[:\s]+(.+?)\n/i,
    ...(usedRange ? [/\bTo[:\s]+(.+?)\n/i] : []),
  ]);

  const confirmationNumber = field(body, [
    /(?:Agoda\s+)?Booking\s+(?:ID|number|no\.?)[:\s]+([\w\d-]+)/i,
  ]);

  // The specific label first: "Room: " would otherwise swallow the "type: " of
  // a "Room type: " line and hand back a value with the label still on it.
  const roomType = field(body, [
    /(?:Room|Bed)\s+type[:\s]+(.+?)\n/i,
    /Room[:\s]+(.+?)\n/i,
  ]);

  const price = extractCurrency(
    field(body, [
      /Total\s+(?:charges?|price|amount|cost)[:\s]+(.+?)\n/i,
      /Amount\s+(?:due|charged|paid)[:\s]+(.+?)\n/i,
    ]) ?? ''
  );

  const cancellationPolicy = field(body, [
    { re: /(?:Free cancellation|Cancel for free).+?(?:\n|\.)/i, group: 0 },
    { re: /Cancellation policy[:\s]+(.+?)(?:\n\s*\n|\n(?=[A-Z]))/is, group: 1 },
  ]);

  const { city, country } = extractLocation(body, propertyName);

  return build({
    source: 'agoda',
    propertyName: propertyName ?? '',
    city,
    country,
    checkInDate,
    checkOutDate,
    roomType,
    confirmationNumber,
    totalPrice: price.amount,
    currency: price.currency,
    cancellationPolicy,
    rawText: text,
  });
}

/* -------------------------------------------------------------------------- */
/* Hostelworld                                                                 */
/* -------------------------------------------------------------------------- */

export function parseHostelworld(text: string): ParsedAccommodation {
  const body = prepare(text);

  // The subject line, then the labelled name, and only then the loose "at X"
  // reading — that last one will happily match "for 3 nights", so it belongs
  // behind anything that names the property outright.
  const propertyName = field(body, [
    /Booking\s+Confirmation\s*[-–]\s*(.+?)\n/i,
    /(?:hostel|hotel)\s+name[:\s]+(.+?)\n/i,
    /\b(?:at|for)\s+(.+?)(?:\n|Hostel|Hotel)/i,
  ]);

  // Hostelworld says arrival and departure where the others say check-in and
  // check-out, but plenty of forwarded emails carry both wordings.
  const checkInDate = firstDate(body, [
    /Arrival[:\s]+(.+?)\n/i,
    /Check[\s-]?in[:\s]+(.+?)(?:\n|Check)/i,
    /\bFrom[:\s]+(.+?)(?:\n|\s+to\s)/i,
  ]);

  const checkOutDate = firstDate(body, [
    /Departure[:\s]+(.+?)\n/i,
    /Check[\s-]?out[:\s]+(.+?)\n/i,
  ]);

  const confirmationNumber = field(body, [
    /Booking\s+(?:Number|ID|Reference)[:\s]+([\w\d]+)/i,
    { re: /HW[\d]+/i, group: 0 },
  ]);

  const roomType = field(body, [
    /(?:Bed|Room|Dorm)\s+type[:\s]+(.+?)\n/i,
    // The way a dorm is described in a Hostelworld line item, label or not.
    { re: /(?:Mixed|Female|Male)\s+Dorm\s+\d+\s+Bed/i, group: 0 },
  ]);

  const price = extractCurrency(
    field(body, [
      /Total\s+(?:Amount|Price|Cost)[:\s]+(.+?)\n/i,
      /Amount\s+(?:due|paid)[:\s]+(.+?)\n/i,
      /(?:Grand\s+)?Total[:\s]+(.+?)\n/i,
    ]) ?? ''
  );

  const cancellationPolicy = field(body, [
    { re: /(?:Free cancellation|Cancel for free).+?(?:\n|\.)/i, group: 0 },
    { re: /Cancellation policy[:\s]+(.+?)(?:\n\s*\n|\n(?=[A-Z]))/is, group: 1 },
  ]);

  // Hostel names name their city more often than hostel emails give an address.
  const { city, country } = extractLocation(body, propertyName, true);

  return build({
    source: 'hostelworld',
    propertyName: propertyName ?? '',
    city,
    country,
    checkInDate,
    checkOutDate,
    roomType,
    confirmationNumber,
    totalPrice: price.amount,
    currency: price.currency,
    cancellationPolicy,
    rawText: text,
  });
}

/* -------------------------------------------------------------------------- */
/* The one to call                                                             */
/* -------------------------------------------------------------------------- */

const CONFIDENCE_RANK: Record<ParsedAccommodation['confidence'], number> = {
  high: 3,
  medium: 2,
  low: 1,
};

/**
 * A pasted confirmation email, whoever sent it.
 *
 * When the site is recognised this is just the right parser. When it isn't, all
 * three get a go and the most confident result wins: the parsers differ mostly
 * in which words they look for, so the one that finds a name and both dates has
 * almost certainly found the right ones.
 */
export function parseBookingConfirmation(text: string): ParsedAccommodation {
  switch (detectBookingSource(text)) {
    case 'booking':
      return parseBookingCom(text);
    case 'agoda':
      return parseAgoda(text);
    case 'hostelworld':
      return parseHostelworld(text);
  }

  const attempts = [parseBookingCom(text), parseAgoda(text), parseHostelworld(text)];
  const best = attempts.reduce((leader, attempt) =>
    CONFIDENCE_RANK[attempt.confidence] > CONFIDENCE_RANK[leader.confidence] ? attempt : leader
  );

  if (CONFIDENCE_RANK[best.confidence] > CONFIDENCE_RANK.low) return best;

  // None of them recognised it. Booking.com's wording is the most generic of
  // the three, so its result is the best of a bad lot — labelled honestly, so
  // nothing downstream claims to know where this came from.
  return { ...attempts[0], source: 'unknown' };
}

/**
 * One line for a notification or a list row: "Generator Rome · 2025-06-14 to
 * 2025-06-17 · 3 nights". Segments the parse didn't find are left out rather
 * than shown empty, so a thin result reads as a short line instead of a broken
 * one.
 */
export function formatParsedAccommodationSummary(acc: ParsedAccommodation): string {
  const parts: string[] = [];

  if (acc.propertyName) parts.push(acc.propertyName);

  if (acc.checkInDate && acc.checkOutDate) parts.push(`${acc.checkInDate} to ${acc.checkOutDate}`);
  else if (acc.checkInDate) parts.push(`from ${acc.checkInDate}`);
  else if (acc.checkOutDate) parts.push(`until ${acc.checkOutDate}`);

  if (acc.nights !== null) parts.push(`${acc.nights} ${acc.nights === 1 ? 'night' : 'nights'}`);

  return parts.join(' · ') || 'Accommodation booking';
}
