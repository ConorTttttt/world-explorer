export type CountryStatus = 'visited' | 'want' | 'none';

/**
 * How the map tab draws the world. Stored, so the choice survives a restart —
 * it's a preference about how someone likes to browse, not a transient view
 * state to be reset on every launch.
 */
export type MapProjection = 'globe' | 'flat';

export interface CityEntry {
  name: string;
  countryCode: string;
  countryName: string;
  lat: number;
  lng: number;
  pop: number;
  capital: boolean;
}

/**
 * A place from Nominatim — the fallback for somewhere too small to be in the
 * bundled GeoNames extract, like Hay-on-Wye.
 */
export interface NominatimResult {
  name: string;
  /** First two parts of OSM's display name, e.g. "Hay-on-Wye, Powys". */
  displayName: string;
  lat: number;
  lng: number;
  /** ADM0_A3 if resolvable, empty string if not. */
  countryCode: string;
  countryName: string;
  /** OSM place type, e.g. 'city', 'town', 'village'. */
  type: string;
  cachedAt: string; // ISO timestamp
}

/**
 * Query → results, persisted so a repeated search costs no request. Nominatim's
 * usage policy asks for exactly this.
 */
export interface NominatimCache {
  /** 'not_found' means we searched and found nothing — avoids re-fetching. */
  [query: string]: NominatimResult[] | 'not_found';
}

export interface CityMark {
  id: string; // `${countryCode}::${name.toLowerCase()}`
  name: string;
  countryCode: string;
  countryName: string;
  lat: number | null;
  lng: number | null;
  status: CountryStatus;
  isCustom: boolean;
}

export type TransportMode = '' | 'plane' | 'train' | 'bus' | 'car' | 'boat' | 'bike' | 'walk' | 'other';

/** A single day's journal entry within a trip stop. */
export interface TripDayEntry {
  id: string;
  date?: string; // yyyy-mm-dd
  notes: string;
}

export interface TripPlace {
  type: 'country' | 'city';
  label: string;
  countryCode: string;
  countryName: string;
  lat: number;
  lng: number;
  isCustomCity?: boolean;
  date?: string; // yyyy-mm-dd, when they arrived at this place
  /**
   * yyyy-mm-dd, when they left this place. Optional — a stop without one falls
   * back to the day before the next dated stop's arrival (or the trip's end
   * date, for the last stop), same as before this field existed.
   */
  leaveDate?: string;
  notes?: string; // overview notes specific to this place
  transportMode?: TransportMode; // how they arrived here from the previous stop
  /**
   * Contacts actually present at this specific stop — lets a companion who
   * only joined for one city in a multi-city trip be tracked accurately.
   * Undefined (rather than an empty array) means "not narrowed down yet",
   * which falls back to the trip's full personIds list.
   */
  personIds?: string[];
  /** Day-by-day journal entries for this stop, in addition to the overview notes. */
  days?: TripDayEntry[];
  /** Local file URIs of photos attached to this stop. */
  photos?: string[];
  /** Heading for the stop's journal write-up. */
  journalTitle?: string;
  /** Long-form journal write-up for this stop. */
  journalEntry?: string;
  /**
   * Link to an album hosted elsewhere (Google Photos, iCloud, Flickr…), for
   * the shots that aren't worth copying into the app's own storage. Separate
   * from `photos`, which holds local file URIs.
   */
  photoAlbumUrl?: string;
}

export type TripStatus = 'planned' | 'active' | 'completed';

export interface Trip {
  id: string;
  name: string;
  startDate: string; // yyyy-mm-dd, may be empty
  endDate: string;
  notes: string;
  places: TripPlace[];
  personIds: string[];
  createdAt: string;
  /**
   * Manual override of the status derived from the dates. Optional on purpose:
   * undefined means "follow the dates", which is the normal case and lets a
   * trip's status keep up with the calendar on its own. Setting it pins the
   * status until it's cleared again.
   */
  status?: TripStatus;
  /**
   * Pinned cover photo. Undefined (or null) means "surprise me" on the trip
   * card — it shows a photo picked from the trip's journal, rotating between
   * app loads. Setting it fixes one favourite in place.
   *
   * It also backs the detail screen's hero when `heroMode` is 'photo'. The two
   * uses share the field but not the source: a hero cover is chosen from the
   * photo library and copied into trip-covers/, while pickTripCover only
   * honours a URI still attached to a stop's journal. So a hero cover leads the
   * hero without also pinning the list card, which keeps rotating.
   */
  coverPhotoUri?: string | null;
  /**
   * Which hero the detail screen shows. Undefined means 'map': every trip with
   * plotted stops has a route to draw, but only some have a cover photo, so the
   * map is the state a trip can always fall back to.
   */
  heroMode?: 'photo' | 'map';
  /**
   * Total planned spend, in `budgetCurrency`. Null means "tracking spend but
   * not against a target"; undefined means the trip predates budgets entirely.
   * Optional like the fields above because trips already in storage don't carry
   * them and there is no migration step.
   */
  budget?: number | null;
  /** ISO 4217 the budget is stated in; falls back to the home currency. */
  budgetCurrency?: string;
  /** Per-category caps. Partial: most trips only budget a category or two. */
  categoryBudgets?: Partial<Record<ExpenseCategory, number>>;
}

export type ExpenseCategory =
  | 'accommodation'
  | 'food'
  | 'transport'
  | 'activities'
  | 'shopping'
  | 'health'
  | 'communication'
  | 'other';

/**
 * One thing paid for on a trip.
 *
 * Two amounts on purpose. `amount`/`currency` is what was actually spent and
 * never changes — a €12 lunch stays €12 forever. `amountHome` is that figure in
 * the home currency at the rate of the day, which is what totals, budgets and
 * settlements add up. It's null when no rate was available (offline, or an
 * unsupported currency), so every consumer has to decide what to do with an
 * expense it can't convert rather than silently counting it as zero.
 */
export interface TripExpense {
  id: string;
  tripId: string;
  /** In `currency`, the currency it was actually paid in. */
  amount: number;
  /** ISO 4217, e.g. 'EUR'. */
  currency: string;
  /** `amount` converted to `homeCurrency`, or null when no rate was available. */
  amountHome: number | null;
  homeCurrency: string;
  /** Rate used for the conversion, kept so the figure can be explained later. */
  exchangeRate: number | null;
  /**
   * Wise sometimes reports the exact amount charged to another currency
   * balance. Keep that original bank figure independently from the displayed
   * reporting currency, so changing a trip's budget currency and changing it
   * back never replaces the bank's actual charge with an ECB estimate.
   */
  bankAmountHome?: number | null;
  bankHomeCurrency?: string;
  bankExchangeRate?: number | null;
  category: ExpenseCategory;
  notes: string;
  date: string; // yyyy-mm-dd
  /** Which stop this was at; null when it isn't tied to one. */
  stopLabel: string | null;
  /** Contacts sharing this expense. Empty means it was the user's alone. */
  personIds: string[];
  /** Who paid; null means the user did. */
  payerId: string | null;
  createdAt: string; // ISO timestamp
}

/**
 * One row read out of a bank export, on its way to becoming a TripExpense.
 *
 * Everything the review screen needs to show and let the user correct before
 * anything is written: what the bank called it, what we think it is, whether
 * it looks like something already logged, and whether it's coming in.
 */
export interface ParsedTransaction {
  id: string;
  date: string; // yyyy-mm-dd
  /** Merchant or transaction name, as the bank wrote it. */
  description: string;
  /** Always positive, in `currency` — the sign is carried by the exclusion flags. */
  amount: number;
  currency: string; // ISO 4217
  /**
   * `amount` in the home currency, filled in by convertTransactions() before the
   * review screen sees the row. Null when no rate could be found — offline, or a
   * currency the ECB doesn't publish — which the review screen says out loud
   * rather than importing a figure it had to invent.
   */
  amountHome: number | null;
  homeCurrency: string;
  /** The rate `amountHome` was derived at, kept so the figure can be explained. */
  exchangeRate: number | null;
  /**
   * Where that rate came from. 'file' is the strongest: Wise states the rate it
   * actually charged, which beats any daily fixing we could look up. 'api' is a
   * fresh download, 'cache' one more than a day old, and null no rate at all.
   */
  rateSource: 'file' | 'api' | 'cache' | null;
  suggestedCategory: ExpenseCategory;
  /** The bank's own category or type string, kept so the row can explain itself. */
  originalCategory: string;
  /** Transfers, top-ups, refunds — money that isn't trip spend. */
  isExcludedType: boolean;
  /** The user's choice. Starts true for expenses, false for excluded types. */
  shouldImport: boolean;
  isDuplicate: boolean;
  duplicateExpenseId: string | null;
  source: 'monzo' | 'revolut' | 'wise';
}

/** Which site a confirmation email came from. See detectBookingSource(). */
export type BookingSource = 'booking' | 'agoda' | 'hostelworld' | 'unknown';

/**
 * One accommodation booking read out of a confirmation email.
 *
 * Almost every field is nullable because the three sites word their emails
 * differently and none of them promise a format. A parse that only found the
 * property name is still worth showing, so rather than failing outright the
 * parser says how much of itself to trust in `confidence` — the review screen
 * is what turns any of this into real data.
 *
 * `rawText` is the text exactly as it was handed in, kept so a bad parse can
 * always be read past rather than being the only copy of what was pasted.
 */
export interface ParsedAccommodation {
  source: BookingSource;
  propertyName: string;
  city: string | null;
  country: string | null;
  checkInDate: string | null; // yyyy-mm-dd
  checkOutDate: string | null; // yyyy-mm-dd
  nights: number | null; // calculated from dates
  roomType: string | null;
  confirmationNumber: string | null;
  totalPrice: number | null;
  currency: string | null;
  cancellationPolicy: string | null;
  rawText: string;
  confidence: 'high' | 'medium' | 'low'; // how confident the parser is
  /**
   * The photo or PDF this was read out of, when it came from a scan rather
   * than a pasted email. Still the picker's temporary URI at this point —
   * saveVaultFile() is what turns it into a permanent copy, and only if the
   * user chooses to file the booking.
   */
  sourceUri?: string | null;
}

/**
 * What the user chose to do with a parsed booking. The three destinations are
 * independent: one booking can become a trip stop, an expense and a vault
 * document at once, or none of them — which is why this is a set of flags
 * rather than one "import as" choice.
 */
export interface AccommodationImportResult {
  accommodation: ParsedAccommodation;
  addAsTripStop: boolean;
  addAsExpense: boolean;
  saveToVault: boolean;
  /** Which trip it lands in; null until one is picked. */
  selectedTripId: string | null;
}

/**
 * One leg of a flight booking.
 *
 * Airports carry both the code and the place separately because a confirmation
 * gives whichever it feels like — "LHR", "London Heathrow", or just "London".
 * The code is the reliable one when it's there, and the city is what
 * resolveBookingPlace() can actually put on a map.
 */
export interface ParsedFlightSegment {
  airline: string | null;
  flightNumber: string | null;
  /** IATA code, when the document gave one. */
  departureAirport: string | null;
  departureCity: string | null;
  departureCountry: string | null;
  arrivalAirport: string | null;
  arrivalCity: string | null;
  arrivalCountry: string | null;
  departureDate: string | null; // yyyy-mm-dd
  /** HH:MM in the airport's own local time, which is how tickets state it. */
  departureTime: string | null;
  arrivalDate: string | null;
  arrivalTime: string | null;
}

/**
 * A flight booking read out of a document.
 *
 * Segments rather than a single origin/destination: one confirmation routinely
 * covers a return, or an outbound with a connection, and collapsing that to two
 * airports would lose the stop in the middle — which for this app is often the
 * whole point, since each arrival city is a candidate trip stop.
 *
 * Everything else mirrors ParsedAccommodation: nullable throughout because no
 * airline promises a format, with `confidence` saying how much of the parse to
 * trust and `rawText` kept so a bad read can be looked past.
 */
export interface ParsedFlight {
  segments: ParsedFlightSegment[];
  /** The PNR / booking reference — the code that gets typed into check-in. */
  bookingReference: string | null;
  passengerName: string | null;
  totalPrice: number | null;
  currency: string | null;
  rawText: string;
  confidence: 'high' | 'medium' | 'low';
  /** See ParsedAccommodation.sourceUri. */
  sourceUri?: string | null;
}

/**
 * A downloaded set of exchange rates. `rates` maps ISO code to units per one
 * `baseCurrency` — the base itself is not in the map, so treat it as 1.
 * `fetchedAt` is what makes the cache expirable; see getCachedRates().
 */
export interface CurrencyCache {
  baseCurrency: string;
  rates: Record<string, number>;
  fetchedAt: string; // ISO timestamp
}

/** App-wide preferences. One record, so there's no id. */
export interface HomeLocation {
  label: string;
  countryName: string;
  lat: number;
  lng: number;
}

export interface UserSettings {
  /** ISO 4217 code every expense total is reported in. Defaults to 'GBP'. */
  homeCurrency: string;
  /** The point distance milestones are measured from; unset until the user chooses it. */
  homeLocation?: HomeLocation | null;
  /**
   * Where flight searches depart from. Plain names rather than another
   * `HomeLocation` because Kiwi matches on names and nothing here needs
   * coordinates — see shared/utils/kiwi.ts.
   *
   * Settings written before these fields existed come back without them, so
   * every reader has to cope with an empty city rather than assume one.
   */
  homeCity: string;
  homeCountry: string;
  /**
   * Sleep habits the jetlag planner works from. Like the two fields above, this
   * arrived after settings were already in storage, so a stored record can come
   * back without it — read it through getJetlagProfile() rather than directly.
   */
  jetlagProfile: JetlagUserProfile;
}

/**
 * One line of "who owes whom" after a trip's shared expenses are netted off.
 * A null person id means the user — the same convention TripExpense.payerId
 * uses, since the user isn't in the contacts list.
 */
export interface Settlement {
  fromPersonId: string | null;
  toPersonId: string | null;
  /** Always positive: the direction lives in the two id fields. */
  amount: number;
  currency: string;
}

export interface Person {
  id: string;
  name: string;
  countryCode: string;
  countryName: string; // country where you met them
  city: string; // city where you met them
  nationality: string; // their nationality
  livesInCity: string; // city they currently live in
  livesInCountry: string; // country they currently live in
  notes: string;
  emoji: string;
  /** Local file URI of a profile photo. Falls back to the emoji when unset. */
  photoUri?: string;
  /**
   * The day and month they were born, as `--mm-dd` — ISO 8601's form for a
   * recurring date. No year: you meet someone on the road and learn the day
   * long before the year, and a field that insists on one would have people
   * inventing it. Contacts saved before the year was dropped may still hold
   * `yyyy-mm-dd`, which shared/utils/birthdays.ts reads past.
   */
  birthday?: string;
  createdAt: string;
}

export interface Country {
  code: string;
  name: string;
  lat: number;
  lng: number;
}

export interface CountryData {
  [countryCode: string]: CountryStatus;
}

/**
 * One line on a reusable sub-list. Deliberately has no quantity: how many of
 * something you take depends on the trip, so quantity lives on
 * TripPackingItem instead of being baked into the reusable list.
 */
export interface PackingSubListItem {
  id: string;
  label: string;
  notes?: string;
}

/** A reusable checklist — "Camera kit", "Toiletries" — to draw trips from. */
export interface PackingSubList {
  id: string;
  name: string;
  emoji: string;
  items: PackingSubListItem[];
  /** ISO timestamps. */
  createdAt: string;
  updatedAt: string;
}

/**
 * A saved combination of sub-lists — "Beach week", "Ski trip" — plus any
 * one-off items that don't warrant a sub-list of their own.
 */
export interface PackingPreset {
  id: string;
  name: string;
  emoji: string;
  subListIds: string[];
  extraItems: PackingSubListItem[];
  createdAt: string;
}

/** One line on a trip's own packing list. */
export interface TripPackingItem {
  id: string;
  label: string;
  /** New items start at 1. */
  quantity: number;
  notes?: string;
  isChecked: boolean;
  /** When it was ticked; null while unchecked. */
  checkedAt: string | null;
  /**
   * Where the line came from, or null when it was added straight to the trip.
   * Kept so a trip can show which sub-list a line originated in.
   */
  sourceSubListId: string | null;
  sourceItemId: string | null;
  /**
   * The version of the source list this line was copied from. A trip's list is
   * a snapshot: editing a sub-list later must not silently rewrite the packing
   * list of a trip you've already been on, and this is what makes a drift
   * detectable.
   */
  snapshotVersion: string;
  /**
   * Which heading this line sits under on the trip's own list, or null/absent
   * for one that hasn't been filed under anything. Separate from
   * sourceSubListId on purpose: that field is only ever about where a line
   * was copied from, for drift detection, and must never change once set.
   * headingId is purely how the trip's own list is organised — copying from a
   * sub-list starts a line under a heading named after it, but from there the
   * heading can be renamed, the line moved to another one, or the heading
   * removed (which un-groups its lines rather than deleting them) without
   * touching what it drifts from.
   */
  headingId?: string | null;
}

/**
 * A user-defined grouping within one trip's packing list — "Documents",
 * "Electronics" — so a long list can read as sections instead of one run of
 * lines. Independent of PackingSubList: a heading here is just an id and a
 * label, not a reusable checklist, and importing a sub-list only starts one
 * with a matching name as a convenience.
 */
export interface PackingHeading {
  id: string;
  label: string;
}

/** A trip's packing list, one per trip, keyed by the trip it belongs to. */
export interface TripPackingList {
  tripId: string;
  items: TripPackingItem[];
  /** Absent on a list saved before headings existed — treat as empty. */
  headings?: PackingHeading[];
  createdAt: string;
}

/**
 * A shelf in the Document Vault. The five that ship with the app have
 * `isDefault` set so the UI can stop them being deleted outright — hiding one
 * (`isHidden`) is the reversible alternative, which matters because documents
 * point at a category by id and a deleted category would strand them.
 */
export interface VaultCategory {
  id: string;
  label: string;
  emoji: string;
  isDefault: boolean;
  isHidden: boolean;
  sortOrder: number;
}

/**
 * One labelled line on a document — "Passport number", "Policy number".
 * Free-form rather than a fixed schema because what's worth recording differs
 * per document type. `isSensitive` marks the values to mask until revealed.
 */
export interface VaultField {
  id: string;
  label: string;
  value: string;
  isSensitive: boolean;
}

/**
 * A scan or photo attached to a document, already copied into the app's own
 * storage — `uri` always points at that permanent copy, never at the temporary
 * URI the picker handed back.
 *
 * PDFs sit alongside images because a booking arrives as whichever one the
 * airline chose to send. Anything reading `files` has to branch on `mimeType`
 * rather than assume an image: a PDF handed to `<Image>` renders as nothing at
 * all, with no error to notice.
 */
export interface VaultFile {
  id: string;
  filename: string;
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  uri: string;
  sizeBytes: number;
  createdAt: string; // ISO timestamp
}

/**
 * How much notice a document gives before it expires. Both are counts of days
 * back from the expiry date: amber from `warningDays` out, red from
 * `criticalDays`. `warningDays` is always the larger of the two.
 */
export interface ExpiryThreshold {
  warningDays: number;
  criticalDays: number;
}

/**
 * What a document *is*, as opposed to where it's filed. Expiry warnings key off
 * this rather than off `categoryId`: a passport is worth six months' notice and
 * a booking about a week, even when both sit in the same category — and
 * categories are the user's to rename, delete or invent.
 */
export type DocumentType =
  | 'passport'
  | 'visa'
  | 'insurance'
  | 'driving_licence'
  | 'id_card'
  | 'booking'
  | 'other';

export interface VaultDocument {
  id: string;
  categoryId: string;
  /**
   * The trip this belongs to, for the shortcut from a trip straight to its own
   * paperwork. Independent of `categoryId`: a category is the shelf the user
   * files something on and is theirs to rename or delete, while this is a hard
   * reference to one trip.
   *
   * Optional, and undefined on every document stored before the field existed —
   * like the late-added fields on Trip, there is no migration step. Undefined
   * and null both mean "not tied to a trip", so read it with a falsy check
   * rather than `=== null`.
   */
  tripId?: string | null;
  /** Which set of expiry thresholds applies. See resolveThreshold(). */
  documentType: DocumentType;
  /** Overrides the global threshold for this document; null uses the global one. */
  customExpiryThreshold: ExpiryThreshold | null;
  title: string;
  fields: VaultField[];
  files: VaultFile[];
  /** yyyy-mm-dd, or null for documents that don't expire. */
  expiryDate: string | null;
  /** Number to call if this document is lost — bank, insurer, embassy. */
  emergencyNumber: string | null;
  notes: string;
  /** Archived documents stay in storage but drop out of the normal lists. */
  isArchived: boolean;
  sortOrder: number;
  createdAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
}

/**
 * The at-a-glance medical and next-of-kin card. Every field is a string, and
 * blank means "not filled in" — there's only ever one card, so there is no id.
 */
export interface EmergencyCard {
  bloodType: string;
  allergies: string;
  medications: string;
  emergencyContactName: string;
  emergencyContactRelation: string;
  emergencyContactPhone: string;
  secondaryContactName: string;
  secondaryContactRelation: string;
  secondaryContactPhone: string;
  medicalNotes: string;
}

export interface VaultSettings {
  biometricEnabled: boolean;
  /** ISO timestamp of the last successful unlock; null when never unlocked. */
  lastAuthTime: string | null;
  /** How long an unlock stays valid before the vault asks again. */
  authSessionDurationMinutes: number;
  /**
   * Warning thresholds per document type, keyed by DocumentType. Typed loosely
   * so a card stored before a type existed — or written by a later version that
   * knows more of them — still round-trips.
   */
  expiryThresholds: Record<string, ExpiryThreshold>;
}

/**
 * Where someone's body clock naturally sits. It shifts the one thing the plan
 * can't measure — the circadian temperature minimum — which is what decides
 * whether light at a given hour advances the clock or delays it.
 */
export type Chronotype = 'early' | 'neutral' | 'late';
// early = morning person, neutral = average, late = night owl

/**
 * The sleep habits a jetlag plan is built around. Everything here is stated in
 * the traveller's *home* local time, because the whole plan works by moving
 * these two anchors and then re-expressing them at the destination.
 */
export interface JetlagUserProfile {
  usualWakeTime: string; // "07:00" 24hr format
  usualSleepTime: string; // "23:00" 24hr format
  chronotype: Chronotype;
  /**
   * Whether they can actually get hold of melatonin — it's prescription-only in
   * some countries, so a plan that assumed it would be useless to half its
   * users. Every melatonin step is skipped when this is false.
   */
  melatoninAvailable: boolean;
  preTripDays: 3 | 4 | 5; // how many days before departure to start
}

export type RecommendationType =
  | 'seek_light'
  | 'avoid_light'
  | 'sleep'
  | 'wake'
  | 'melatonin'
  | 'avoid_caffeine'
  | 'on_plane_sleep'
  | 'on_plane_awake'
  | 'info';

/**
 * One thing to do at one time. `timezone` is not decoration: "07:00" means
 * nothing on its own once two clocks are in play, and the mid-trip days are
 * exactly where a traveller is most likely to read the wrong one.
 */
export interface JetlagRecommendation {
  type: RecommendationType;
  time: string; // local time in HH:MM format for that day
  timezone: 'home' | 'destination' | 'plane';
  title: string;
  description: string;
  emoji: string;
  priority: 'high' | 'medium' | 'low';
}

export interface JetlagDay {
  date: string; // yyyy-mm-dd
  label: string; // e.g. "3 Days Before", "Day of Departure", "Day 1 in Tokyo"
  phase: 'pre_trip' | 'departure' | 'in_flight' | 'arrival' | 'recovery';
  /** Which clock this day's targets are stated in. */
  activeTimezone: 'home' | 'destination';
  recommendations: JetlagRecommendation[];
  sleepTarget: string; // local time to aim to sleep
  wakeTarget: string; // local time to aim to wake
  summary: string; // one sentence summary of the day's goal
}

/**
 * A whole adaptation schedule for one trip.
 *
 * The offsets are snapshotted rather than recomputed on read: they're resolved
 * against the departure and arrival dates, so a plan made for a July flight
 * keeps its summer-time reasoning when it's opened again in November.
 */
export interface JetlagPlan {
  tripId: string;
  homeTimezone: string; // IANA or UTC offset string e.g. "UTC+0"
  destinationTimezone: string;
  utcOffsetHome: number; // hours e.g. 0 for UTC, 9 for JST
  utcOffsetDestination: number;
  hoursToShift: number; // absolute value
  direction: 'east' | 'west' | 'none';
  severity: 'mild' | 'moderate' | 'severe';
  estimatedRecoveryDays: number;
  /**
   * The body clock's low point, in home local time. Light before it delays the
   * clock and light after it advances it, so it's the hinge the whole plan
   * turns on rather than a stat to display.
   */
  temperatureMinimum: string; // HH:MM home time
  profile: JetlagUserProfile;
  days: JetlagDay[];
  generatedAt: string; // ISO timestamp
  departureDate: string; // yyyy-mm-dd
  arrivalDate: string; // yyyy-mm-dd
  destinationName: string;
}

export interface GeoFeature {
  type: string;
  properties: {
    ISO_A2: string;
    ISO_A3: string;
    ADM0_A3: string;
    ADMIN: string;
    NAME: string;
    CONTINENT: string;
    SUBREGION: string;
    POP_EST: number;
  };
  geometry: any;
}

export interface GeoJSON {
  type: string;
  features: GeoFeature[];
}
