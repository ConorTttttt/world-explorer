import { randomUUID } from 'expo-crypto';
import { getCities } from '../data/cities';
import {
  Country, ParsedAccommodation, ParsedFlight, ParsedFlightSegment, TripExpense, TripPlace,
  VaultDocument, VaultField, VaultFile,
} from '../types';
import { getCountryOptions } from './countries';
import { fold } from './search';

/**
 * Turning a parsed confirmation email into the things the app actually stores.
 *
 * Only the shapes are built here — nothing writes. The review screen owns every
 * write, because the whole point of that screen is that a booking read out of an
 * email is a suggestion until someone has looked at it.
 */

/**
 * Where a parsed booking waits between the paste sheet and the review screen.
 * A whole confirmation email travels with it in `rawText`, which is far past
 * what a navigation param can carry — those go through the URL.
 */
export const BOOKING_IMPORT_TEMP_KEY = 'we_booking_import_temp';

/**
 * The same handover, for flights. A separate key rather than a tagged union in
 * one: the two review screens read on mount, and a stale parse of the other
 * kind sitting in a shared key would open the wrong screen's empty state.
 */
export const FLIGHT_IMPORT_TEMP_KEY = 'we_flight_import_temp';

/**
 * Expenses for a booking imported without a trip. Shares the `we_expenses_`
 * prefix on purpose, so lifetime totals — which sweep every key with it — count
 * a hotel booked before the trip it belongs to exists.
 */
export const NO_TRIP_EXPENSES_KEY = 'we_expenses_notripid';

/** How much of the email is kept on the vault document. */
export const VAULT_NOTES_LIMIT = 2000;

/* -------------------------------------------------------------------------- */
/* Placing the booking                                                         */
/* -------------------------------------------------------------------------- */

/**
 * What a booking address is likely to say, against the country it means.
 *
 * The two datasets already cover the formal name ("United States of America")
 * and the everyday one ("United States"); these are the rest of what actually
 * turns up at the end of an English-language address block. Values are ADM0_A3
 * codes, matching the rest of the app.
 */
const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'USA',
  us: 'USA',
  uk: 'GBR',
  'great britain': 'GBR',
  england: 'GBR',
  scotland: 'GBR',
  wales: 'GBR',
  'northern ireland': 'GBR',
  uae: 'ARE',
  holland: 'NLD',
  korea: 'KOR',
  'czech republic': 'CZE',
};

let countryIndex: Map<string, Country> | null = null;

/**
 * A country by whatever an address called it, or null.
 *
 * Built lazily and once: the index walks the whole city dataset, and a booking
 * whose city was recognised outright never needs it.
 */
function countryByName(name: string): Country | null {
  if (!countryIndex) {
    const index = new Map<string, Country>();
    const options = getCountryOptions();
    const byCode = new Map(options.map(country => [country.code, country]));

    options.forEach(country => index.set(fold(country.name), country));

    // The city dataset names countries the way people write them — "United
    // States", "The Netherlands" — where the geo dataset is formal about it.
    // Both point at the same A3 code, so both can be looked up.
    getCities().forEach(city => {
      const known = byCode.get(city.countryCode);
      if (known) index.set(fold(city.countryName), known);
    });

    Object.entries(COUNTRY_ALIASES).forEach(([alias, code]) => {
      const known = byCode.get(code);
      if (known) index.set(alias, known);
    });

    countryIndex = index;
  }

  return countryIndex.get(fold(name.trim())) ?? null;
}

/**
 * A trip stop for a booking's city and country, or null when neither could be
 * placed on the map.
 *
 * Three outcomes, in descending order of how much is known:
 *
 * - The city is in the dataset, so the stop gets its real coordinates.
 * - The city is unknown but the country isn't: the stop keeps the name the email
 *   gave and sits at the country's centroid, flagged `isCustomCity` — the same
 *   fallback the trip form uses for a city nobody has heard of.
 * - Neither resolves, and there is no honest place to put a pin. The caller says
 *   so rather than dropping a stop into the Atlantic at 0,0.
 */
export function resolveBookingPlace(
  city: string | null,
  country: string | null,
  date: string | null
): TripPlace | null {
  const cityName = (city ?? '').trim();
  const countryName = (country ?? '').trim();
  if (!cityName && !countryName) return null;

  const dated = date ? { date } : {};

  if (cityName) {
    const key = fold(cityName);
    const countryKey = countryName ? fold(countryName) : null;
    const matches = getCities().filter(entry => entry.searchKey === key);

    // The dataset is population-descending, so with nothing to narrow it the
    // first match is the largest — the Paris a confirmation email means far
    // more often than the one in Texas.
    const match =
      (countryKey ? matches.find(entry => fold(entry.countryName) === countryKey) : null) ??
      matches[0] ??
      null;

    if (match) {
      return {
        type: 'city',
        label: match.name,
        countryCode: match.countryCode,
        countryName: match.countryName,
        lat: match.lat,
        lng: match.lng,
        ...dated,
      };
    }
  }

  const known = countryName ? countryByName(countryName) : null;
  if (!known) return null;

  if (cityName) {
    return {
      type: 'city',
      label: cityName,
      countryCode: known.code,
      countryName: known.name,
      lat: known.lat,
      lng: known.lng,
      isCustomCity: true,
      ...dated,
    };
  }

  return {
    type: 'country',
    label: known.name,
    countryCode: known.code,
    countryName: known.name,
    lat: known.lat,
    lng: known.lng,
    ...dated,
  };
}

/* -------------------------------------------------------------------------- */
/* The expense                                                                 */
/* -------------------------------------------------------------------------- */

interface AccommodationExpenseInput {
  /** '' for a booking not attached to a trip; see NO_TRIP_EXPENSES_KEY. */
  tripId: string;
  amount: number;
  currency: string;
  homeCurrency: string;
  propertyName: string;
  roomType: string | null;
  /** yyyy-mm-dd. The check-in, or today when the email never gave one. */
  date: string;
  /** The stop this belongs to, when one was added alongside it. */
  stopLabel?: string | null;
}

/**
 * The accommodation expense for a booking.
 *
 * `amountHome` is filled in only when no conversion is needed. A foreign one is
 * left null for useExpenseConversion to resolve at the rate of the day the stay
 * started — that rate isn't today's and isn't ours to invent — but withholding
 * the figure when the booking is *already* in the home currency would report the
 * whole import as nothing spent.
 */
export function buildAccommodationExpense({
  tripId, amount, currency, homeCurrency, propertyName, roomType, date, stopLabel = null,
}: AccommodationExpenseInput): TripExpense {
  const sameCurrency = currency === homeCurrency;

  return {
    id: randomUUID(),
    tripId,
    amount,
    currency,
    amountHome: sameCurrency ? amount : null,
    homeCurrency,
    exchangeRate: sameCurrency ? 1 : null,
    category: 'accommodation',
    notes: propertyName + (roomType ? ` · ${roomType}` : ''),
    date,
    stopLabel,
    personIds: [],
    payerId: null,
    createdAt: new Date().toISOString(),
  };
}

/* -------------------------------------------------------------------------- */
/* The vault document                                                          */
/* -------------------------------------------------------------------------- */

/** Everything the review screen holds that's worth filing. */
interface BookingDocumentInput {
  /**
   * Settled by the caller rather than generated here, because attachments are
   * stored under `vault/<documentId>/` and so have to be saved before the
   * document exists. See newVaultDocumentId().
   */
  id: string;
  /** The trip this was imported into, or null when it wasn't imported into one. */
  tripId: string | null;
  propertyName: string;
  checkInDate: string | null;
  checkOutDate: string | null;
  confirmationNumber: string | null;
  roomType: string | null;
  /** The email as it was pasted, truncated onto the document's notes. */
  rawText: string;
  /** Already copied into the document's folder by saveVaultFile(). */
  files?: VaultFile[];
}

/**
 * An id for a document that isn't built yet.
 *
 * Attaching a scan needs somewhere to put it, and that folder is named after
 * the document — so the id has to exist before either does.
 */
export function newVaultDocumentId(): string {
  return randomUUID();
}

/**
 * The booking as a vault document, filed under Current Trip.
 *
 * Nothing on it is masked: a confirmation number is what gets read out at a
 * reception desk, not a secret. It expires on the check-out date, which is what
 * puts it in front of the user while the stay is still ahead of them and lets it
 * fall quiet afterwards.
 */
export function buildBookingDocument({
  id, tripId, propertyName, checkInDate, checkOutDate, confirmationNumber, roomType,
  rawText, files = [],
}: BookingDocumentInput): VaultDocument {
  const fields: VaultField[] = (
    [
      ['Check-in', checkInDate],
      ['Check-out', checkOutDate],
      ['Confirmation', confirmationNumber],
      ['Room Type', roomType],
    ] as const
  )
    .filter(([, value]) => !!(value ?? '').trim())
    .map(([label, value]) => ({
      id: randomUUID(),
      label,
      value: (value as string).trim(),
      isSensitive: false,
    }));

  const now = new Date().toISOString();

  return {
    id,
    categoryId: 'current_trip',
    tripId,
    documentType: 'booking',
    customExpiryThreshold: null,
    title: propertyName,
    fields,
    files,
    expiryDate: checkOutDate,
    emergencyNumber: null,
    notes: rawText.slice(0, VAULT_NOTES_LIMIT),
    isArchived: false,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  };
}

/* -------------------------------------------------------------------------- */
/* Flights                                                                     */
/* -------------------------------------------------------------------------- */

/** "BA2551", "British Airways", or "Flight" — whichever the document gave. */
export function segmentLabel(segment: ParsedFlightSegment): string {
  return segment.flightNumber ?? segment.airline ?? 'Flight';
}

/** "LGW → FCO", falling back to city names, or '' when neither end is known. */
export function segmentRoute(segment: ParsedFlightSegment): string {
  const from = segment.departureAirport ?? segment.departureCity;
  const to = segment.arrivalAirport ?? segment.arrivalCity;
  if (from && to) return `${from} → ${to}`;
  return to ?? from ?? '';
}

/**
 * Where a leg lands, as a trip stop — or null when the arrival can't be placed.
 *
 * Only arrivals become stops. A departure is somewhere you already were, and on
 * a multi-leg itinerary every departure bar the first duplicates the previous
 * arrival, so adding both would double every stop on the trip.
 *
 * Dated by arrival where the document said so, and by departure otherwise: a
 * red-eye lands the day after it leaves, and the arrival date is the one that
 * puts the stop in the right place on the timeline.
 */
export function resolveFlightStop(segment: ParsedFlightSegment): TripPlace | null {
  return resolveBookingPlace(
    segment.arrivalCity,
    segment.arrivalCountry,
    segment.arrivalDate ?? segment.departureDate
  );
}

interface FlightExpenseInput {
  /** '' for a booking not attached to a trip; see NO_TRIP_EXPENSES_KEY. */
  tripId: string;
  amount: number;
  currency: string;
  homeCurrency: string;
  /** What the expense is called — see flightExpenseNotes(). */
  notes: string;
  /** yyyy-mm-dd. The first departure, or today when the document gave none. */
  date: string;
  stopLabel?: string | null;
}

/** "British Airways · LGW → FCO", from whichever halves are known. */
export function flightExpenseNotes(flight: ParsedFlight): string {
  const first = flight.segments[0];
  if (!first) return 'Flight';

  const route = segmentRoute(first);
  const airline = first.airline ?? segmentLabel(first);
  return route ? `${airline} · ${route}` : airline;
}

/**
 * The transport expense for a flight booking. `amountHome` follows the same
 * rule as accommodation — see buildAccommodationExpense().
 */
export function buildFlightExpense({
  tripId, amount, currency, homeCurrency, notes, date, stopLabel = null,
}: FlightExpenseInput): TripExpense {
  const sameCurrency = currency === homeCurrency;

  return {
    id: randomUUID(),
    tripId,
    amount,
    currency,
    amountHome: sameCurrency ? amount : null,
    homeCurrency,
    exchangeRate: sameCurrency ? 1 : null,
    category: 'transport',
    notes,
    date,
    stopLabel,
    personIds: [],
    payerId: null,
    createdAt: new Date().toISOString(),
  };
}

interface FlightDocumentInput {
  /** See BookingDocumentInput.id. */
  id: string;
  tripId: string | null;
  title: string;
  flight: ParsedFlight;
  rawText: string;
  files?: VaultFile[];
}

/**
 * The flight as a vault document, filed under Current Trip.
 *
 * Every leg gets its own field so a two-stop itinerary reads as two lines at a
 * gate rather than one run-on string. The booking reference is not masked, for
 * the same reason a hotel confirmation number isn't: it's what gets typed into
 * a check-in kiosk.
 *
 * It expires on the last departure — after that the ticket is spent, and the
 * document should stop competing for attention with the ones that haven't been.
 */
export function buildFlightDocument({
  id, tripId, title, flight, rawText, files = [],
}: FlightDocumentInput): VaultDocument {
  const fields: VaultField[] = [];

  const push = (label: string, value: string | null) => {
    const trimmed = (value ?? '').trim();
    if (trimmed) fields.push({ id: randomUUID(), label, value: trimmed, isSensitive: false });
  };

  push('Booking Reference', flight.bookingReference);
  push('Passenger', flight.passengerName);

  flight.segments.forEach((segment, index) => {
    const when = [segment.departureDate, segment.departureTime].filter(Boolean).join(' ');
    const detail = [segmentRoute(segment), when].filter(Boolean).join(' · ');
    push(
      flight.segments.length > 1 ? `Flight ${index + 1}` : 'Flight',
      [segmentLabel(segment), detail].filter(Boolean).join(' — ')
    );
  });

  // The last leg to have a date at all — an itinerary can arrive with the
  // return undated, and expiring on the outbound would file it away early.
  const lastDeparture = flight.segments
    .map(segment => segment.departureDate)
    .filter((date): date is string => !!date)
    .sort()
    .pop() ?? null;

  const now = new Date().toISOString();

  return {
    id,
    categoryId: 'current_trip',
    tripId,
    documentType: 'booking',
    customExpiryThreshold: null,
    title,
    fields,
    files,
    expiryDate: lastDeparture,
    emergencyNumber: null,
    notes: rawText.slice(0, VAULT_NOTES_LIMIT),
    isArchived: false,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * What to call a flight document, and a trip made from one. "Flight to Rome"
 * is what someone would call it themselves; the flight number is in the fields
 * for whoever needs it.
 */
export function flightTitle(flight: ParsedFlight): string {
  const destination = flight.segments
    .map(segment => segment.arrivalCity ?? segment.arrivalAirport)
    .filter(Boolean)[0];

  if (destination) return `Flight to ${destination}`;

  const first = flight.segments[0];
  return first ? segmentLabel(first) : 'Flight booking';
}

/* -------------------------------------------------------------------------- */
/* The new trip                                                                */
/* -------------------------------------------------------------------------- */

/**
 * A trip id in the form the trip form uses. Not randomUUID: trip ids are quoted
 * in navigation params and read in logs, and the short form is the one every
 * other trip in storage already has.
 */
export function newTripId(): string {
  return `t_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * What to call a trip created from a booking. The property name is the only
 * thing the email reliably gives that reads like a name — "Hotel Artemide" is a
 * middling trip name, but it's the user's to rename and it beats "Untitled".
 */
export function tripNameFromBooking(acc: Pick<ParsedAccommodation, 'propertyName' | 'city'>): string {
  return (acc.propertyName || acc.city || 'Imported booking').trim();
}
