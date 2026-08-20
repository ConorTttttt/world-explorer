import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity, Switch, Alert, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DateTimePicker from '@react-native-community/datetimepicker';
import { CurrencyPickerSheet } from '../../components/sheets/CurrencyPickerSheet';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { expensesKey, useUserSettings } from '../../hooks/useExpenses';
import { refreshStorage, useStorage } from '../../hooks/useStorage';
import { useTheme } from '../../hooks/useTheme';
import { saveDocument, saveVaultFile } from '../../hooks/useVault';
import { BookingSource, ParsedAccommodation, Trip, TripExpense } from '../../shared/types';
import { formatISODate, parseISODate } from '../../shared/utils/calendar';
import {
  BOOKING_IMPORT_TEMP_KEY, NO_TRIP_EXPENSES_KEY, buildAccommodationExpense,
  buildBookingDocument, newTripId, newVaultDocumentId, resolveBookingPlace,
  tripNameFromBooking,
} from '../../shared/utils/bookingImport';
import { calculateNights } from '../../shared/utils/bookingParser';
import { formatAmount, getRatesWithCache } from '../../shared/utils/currency';
import { parseAmountInput } from '../../shared/utils/expenses';
import { todayString } from '../../shared/utils/tripStatus';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

type Styles = ReturnType<typeof createStyles>;

/** Which date field the picker is on, if any. */
type DateTarget = 'in' | 'out';

const SOURCE_LABELS: Record<BookingSource, string> = {
  booking: 'Detected: Booking.com',
  agoda: 'Detected: Agoda',
  hostelworld: 'Detected: Hostelworld',
  unknown: 'Source unknown',
};

const CONFIDENCE_NOTES: Record<'medium' | 'low', string> = {
  medium: '⚠️ Some details could not be found. Please review and fill in any missing fields.',
  low: '⚠️ Limited details were found. Please check and complete all fields before importing.',
};

/** yyyy-mm-dd → a local Date for the picker, falling back to today. */
function toPickerDate(value: string): Date {
  const parsed = parseISODate(value);
  return parsed ? new Date(parsed.year, parsed.month - 1, parsed.day) : new Date();
}

function formatTripRange(trip: Trip): string {
  if (!trip.startDate && !trip.endDate) return 'No dates set';
  const short = (d: string) => {
    const parsed = parseISODate(d);
    if (!parsed) return d;
    return new Date(parsed.year, parsed.month - 1, parsed.day).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  };
  if (trip.startDate && trip.endDate) return `${short(trip.startDate)} – ${short(trip.endDate)}`;
  return short(trip.startDate || trip.endDate);
}

/** Reads one expense key, appends, writes back. */
async function appendExpense(key: string, expense: TripExpense): Promise<void> {
  const raw = await AsyncStorage.getItem(key);
  let existing: TripExpense[] = [];

  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) existing = parsed as TripExpense[];
    } catch (err) {
      // An unreadable key would otherwise be silently replaced by this one
      // expense, taking a trip's whole spend history with it.
      console.error(err);
      throw err;
    }
  }

  await AsyncStorage.setItem(key, JSON.stringify([...existing, expense]));
  // useStorage caches per key, so a direct write has to be pushed back into
  // that cache or mounted screens keep rendering the pre-write list.
  await refreshStorage([key]);
}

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

function Field({ label, required, children, styles }: {
  label: string;
  required?: boolean;
  children: ReactNode;
  styles: Styles;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>
        {label}
        {required && <Text style={styles.requiredMark}> *</Text>}
      </Text>
      {children}
    </View>
  );
}

function ToggleRow({ label, hint, value, disabled, onChange, styles, colors }: {
  label: string;
  hint?: string;
  value: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  styles: Styles;
  colors: ColorTokens;
}) {
  return (
    <View style={[styles.toggleRow, disabled && styles.toggleRowOff]}>
      <View style={styles.toggleText}>
        <Text style={styles.toggleLabel}>{label}</Text>
        {!!hint && <Text style={styles.toggleHint}>{hint}</Text>}
      </View>
      <Switch
        value={value && !disabled}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ false: colors.wash, true: colors.contactsTint }}
        thumbColor={value && !disabled ? colors.contacts : colors.textMuted}
        ios_backgroundColor={colors.wash}
        accessibilityLabel={label}
      />
    </View>
  );
}

/**
 * Confirms what a pasted confirmation email is about to add.
 *
 * The parse arrives from the temporary key the import sheet left it in and lives
 * in component state while it's corrected — every field on this screen is
 * editable, because a regex reading someone's email is a first draft. Nothing is
 * written until Import is tapped, and backing out writes nothing at all.
 */
export default function BookingReviewScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();

  const { preSelectedTripId } = useLocalSearchParams<{ preSelectedTripId?: string }>();

  const [trips, setTrips] = useStorage<Trip[]>('we_trips', []);
  const [settings] = useUserSettings();
  const homeCurrency = settings.homeCurrency;

  const [parsed, setParsed] = useState<ParsedAccommodation | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  const [propertyName, setPropertyName] = useState('');
  const [checkInDate, setCheckInDate] = useState('');
  const [checkOutDate, setCheckOutDate] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [roomType, setRoomType] = useState('');
  const [confirmationNumber, setConfirmationNumber] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(homeCurrency);

  const [selectedTripId, setSelectedTripId] = useState<string | null>(preSelectedTripId ?? null);
  /** Set once the user has confirmed it; the trip itself is created on import. */
  const [createNewTrip, setCreateNewTrip] = useState(false);

  const [addAsTripStop, setAddAsTripStop] = useState(!!preSelectedTripId);
  const [addAsExpense, setAddAsExpense] = useState(false);
  const [saveToVault, setSaveToVault] = useState(false);

  const [dateTarget, setDateTarget] = useState<DateTarget | null>(null);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [nameError, setNameError] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  // The handover key. Read once and cleared straight away, as the spec for this
  // flow asks — the parse lives in state from here on, so a stale booking can't
  // reappear behind a later import.
  useEffect(() => {
    let active = true;

    AsyncStorage.getItem(BOOKING_IMPORT_TEMP_KEY)
      .then(raw => {
        if (!active || !raw) return;

        const booking = JSON.parse(raw) as ParsedAccommodation;
        setParsed(booking);
        setPropertyName(booking.propertyName ?? '');
        setCheckInDate(booking.checkInDate ?? '');
        setCheckOutDate(booking.checkOutDate ?? '');
        setCity(booking.city ?? '');
        setCountry(booking.country ?? '');
        setRoomType(booking.roomType ?? '');
        setConfirmationNumber(booking.confirmationNumber ?? '');
        setAmount(booking.totalPrice === null ? '' : String(booking.totalPrice));
        setCurrency(booking.currency ?? homeCurrency);
        // A price the email actually gave is one the user meant to record.
        setAddAsExpense(booking.totalPrice !== null && booking.totalPrice > 0);
        // A scan arrives with the document itself attached, and filing that is
        // the point of scanning it — where a pasted email has nothing to file.
        setSaveToVault(!!booking.sourceUri);

        return AsyncStorage.removeItem(BOOKING_IMPORT_TEMP_KEY);
      })
      .catch(console.error)
      .finally(() => {
        if (active) setIsLoaded(true);
      });

    return () => {
      active = false;
    };
    // homeCurrency only seeds a field the user can change; re-running on a
    // settings change would overwrite what they picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lockedTrip = useMemo(
    () => (preSelectedTripId ? trips.find(t => t.id === preSelectedTripId) ?? null : null),
    [preSelectedTripId, trips]
  );
  const selectedTrip = useMemo(
    () => (selectedTripId ? trips.find(t => t.id === selectedTripId) ?? null : null),
    [selectedTripId, trips]
  );

  const parsedAmount = parseAmountInput(amount);
  const hasAmount = parsedAmount !== null && parsedAmount > 0;
  const nights = checkInDate && checkOutDate ? calculateNights(checkInDate, checkOutDate) : null;
  // Keyed off the resolved trip rather than the id: a booking opened from a trip
  // that has since been deleted has an id pointing at nothing, and a stop can't
  // be added to a trip that isn't there.
  const hasTripTarget = selectedTrip !== null || createNewTrip;

  // A stop needs somewhere to stand. Without a city or country there's no
  // honest place to put a pin, so the option says so rather than inventing one.
  const place = useMemo(
    () => resolveBookingPlace(city, country, checkInDate || null),
    [city, country, checkInDate]
  );
  const canAddStop = hasTripTarget && place !== null;

  // Nudge the two fields a stop is built from when the parse was unsure.
  const nudgeLocation = parsed !== null && parsed.confidence !== 'high';

  const somethingToDo = (addAsTripStop && canAddStop) || (addAsExpense && hasAmount) || saveToVault;

  const clearTemp = useCallback(() => {
    AsyncStorage.removeItem(BOOKING_IMPORT_TEMP_KEY).catch(console.error);
  }, []);

  const handleBack = useCallback(() => {
    Alert.alert('Cancel import?', 'Nothing will be added.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Confirm',
        style: 'destructive',
        onPress: () => {
          clearTemp();
          router.back();
        },
      },
    ]);
  }, [clearTemp, router]);

  const handleDateChange = useCallback(
    (event: { type: string }, selected?: Date) => {
      const target = dateTarget;
      // Android's dialog closes itself; leaving this to the caller keeps both
      // platforms on one code path.
      if (Platform.OS !== 'ios') setDateTarget(null);
      if (event.type !== 'set' || !selected || !target) return;

      const iso = formatISODate(
        selected.getFullYear(),
        selected.getMonth() + 1,
        selected.getDate()
      );

      if (target === 'in') {
        setCheckInDate(iso);
        // A check-out now before the check-in would report negative nights.
        setCheckOutDate(current => (current && current < iso ? '' : current));
      } else {
        setCheckOutDate(iso);
      }
    },
    [dateTarget]
  );

  const handleSelectNewTrip = useCallback(() => {
    const name = propertyName.trim() || tripNameFromBooking({ propertyName, city });

    Alert.alert(
      'Create a new trip?',
      `A trip called "${name}" will be created from this booking when you import.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Create',
          onPress: () => {
            setCreateNewTrip(true);
            setSelectedTripId(null);
            setAddAsTripStop(true);
          },
        },
      ]
    );
  }, [city, propertyName]);

  const handleSelectTrip = useCallback((id: string | null) => {
    setCreateNewTrip(false);
    setSelectedTripId(id);
    // Default the stop on whenever a trip is chosen, off when it isn't — a stop
    // with nowhere to go is the one option that can't apply.
    setAddAsTripStop(id !== null);
  }, []);

  const handleImport = useCallback(async () => {
    const name = propertyName.trim();
    if (!name) {
      setNameError(true);
      return;
    }
    if (isImporting) return;

    setNameError(false);
    setIsImporting(true);

    const summary: string[] = [];

    try {
      // The id is settled before anything is written, so the stop and the
      // expense can both name the same trip without waiting on a round trip.
      const tripId = createNewTrip ? newTripId() : selectedTrip?.id ?? null;
      const newTrip: Trip | null = createNewTrip
        ? {
            id: tripId as string,
            name,
            startDate: checkInDate,
            endDate: checkOutDate,
            notes: '',
            places: [],
            personIds: [],
            createdAt: new Date().toISOString(),
          }
        : null;

      const stop = addAsTripStop && canAddStop && tripId ? place : null;
      const tripName = newTrip?.name ?? selectedTrip?.name ?? '';

      if (newTrip || stop) {
        setTrips(prev => {
          const withNew = newTrip ? [...prev, newTrip] : prev;
          if (!stop || !tripId) return withNew;
          return withNew.map(t =>
            t.id === tripId ? { ...t, places: [...t.places, stop] } : t
          );
        });
      }

      // Creating a trip is a side effect worth naming, whether or not a stop
      // went onto it — the user shouldn't find a new trip they weren't told of.
      if (newTrip) summary.push(`· Created trip ${newTrip.name}`);
      if (stop) summary.push(`· Added ${name} to ${tripName}`);

      if (addAsExpense && hasAmount) {
        const expense = buildAccommodationExpense({
          tripId: tripId ?? '',
          amount: parsedAmount as number,
          currency,
          homeCurrency,
          propertyName: name,
          roomType: roomType.trim() || null,
          // Undated bookings still cost money; today is when it was logged.
          date: checkInDate || todayString(),
          stopLabel: stop?.label ?? null,
        });

        await appendExpense(tripId ? expensesKey(tripId) : NO_TRIP_EXPENSES_KEY, expense);
        summary.push(
          `· Added accommodation expense of ${formatAmount(parsedAmount as number, currency)}`
        );

        // Fire and forget: warms the rate cache so the conversion to the home
        // currency doesn't have to wait on the network later.
        getRatesWithCache(homeCurrency).catch(() => {
          // Offline is fine — the cache just stays cold.
        });
      }

      if (saveToVault && parsed) {
        // The id is settled first so the scan can be copied into the
        // document's folder before the document itself is written.
        const documentId = newVaultDocumentId();
        const files = parsed.sourceUri
          ? [await saveVaultFile(parsed.sourceUri, documentId)]
          : [];

        await saveDocument(
          buildBookingDocument({
            id: documentId,
            tripId,
            propertyName: name,
            checkInDate: checkInDate || null,
            checkOutDate: checkOutDate || null,
            confirmationNumber: confirmationNumber.trim() || null,
            roomType: roomType.trim() || null,
            rawText: parsed.rawText,
            files,
          })
        );
        summary.push('· Saved to document vault');
      }
    } catch (err) {
      console.error(err);
      setIsImporting(false);
      Alert.alert(
        "Couldn't finish the import",
        'Something went wrong saving this booking. Please try again.'
      );
      return;
    }

    clearTemp();

    Alert.alert('✅ Booking imported!', summary.join('\n'), [
      { text: 'OK', onPress: () => router.back() },
    ]);
  }, [
    addAsExpense, addAsTripStop, canAddStop, checkInDate, checkOutDate, clearTemp,
    confirmationNumber, createNewTrip, currency, hasAmount, homeCurrency, isImporting,
    parsed, parsedAmount, place, propertyName, roomType, router, saveToVault,
    selectedTrip, setTrips,
  ]);

  const dateValue = dateTarget === 'out' ? checkOutDate : checkInDate;

  const renderDateField = (target: DateTarget, label: string, value: string) => (
    <View style={styles.dateCol}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TouchableOpacity
        style={styles.dateBtn}
        onPress={() => setDateTarget(target)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value || 'not set'}. Change it.`}
      >
        <Text style={[styles.dateText, !value && styles.datePlaceholder]} numberOfLines={1}>
          {value || 'Select date'}
        </Text>
      </TouchableOpacity>
    </View>
  );

  return (
    // The currency picker is a @gorhom/bottom-sheet, which needs a provider
    // above whatever opens it.
    <BottomSheetModalProvider>
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <ScreenHeader
          title="Review Booking"
          onBack={handleBack}
          right={
            <TouchableOpacity
              onPress={handleImport}
              disabled={!somethingToDo || isImporting}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ disabled: !somethingToDo || isImporting }}
              accessibilityLabel="Import this booking"
              hitSlop={8}
            >
              <Text
                style={[
                  styles.importAction,
                  (!somethingToDo || isImporting) && styles.importActionOff,
                ]}
              >
                Import
              </Text>
            </TouchableOpacity>
          }
        />

        {!isLoaded ? (
          // Nothing until the handover key has been read, or the empty state
          // flashes up before the booking arrives.
          <View style={styles.centered} />
        ) : !parsed ? (
          <View style={styles.centered}>
            <Text style={styles.empty}>
              Nothing left to review. Head back and paste the confirmation again.
            </Text>
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {parsed.confidence !== 'high' && (
              <View style={styles.banner}>
                <Text style={styles.bannerText}>{CONFIDENCE_NOTES[parsed.confidence]}</Text>
              </View>
            )}

            <View style={styles.badgeRow}>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{SOURCE_LABELS[parsed.source]}</Text>
              </View>
            </View>

            <Section label="Booking" styles={styles}>
              <Field label="Property Name" required={!propertyName.trim()} styles={styles}>
                <TextInput
                  style={[styles.input, nameError && styles.inputError]}
                  value={propertyName}
                  onChangeText={next => {
                    setPropertyName(next);
                    if (nameError && next.trim()) setNameError(false);
                  }}
                  placeholder="Where you're staying"
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel="Property name"
                />
                {nameError && <Text style={styles.errorText}>Property name is required</Text>}
              </Field>

              <View style={styles.row}>
                {renderDateField('in', 'Check-in', checkInDate)}
                {renderDateField('out', 'Check-out', checkOutDate)}
              </View>

              {nights !== null && (
                <Text style={styles.nights}>
                  {nights} {nights === 1 ? 'night' : 'nights'}
                </Text>
              )}

              <View style={styles.row}>
                <View style={styles.dateCol}>
                  <Text style={styles.fieldLabel}>City</Text>
                  <TextInput
                    style={[
                      styles.input,
                      nudgeLocation && !city.trim() && styles.inputNudge,
                    ]}
                    value={city}
                    onChangeText={setCity}
                    placeholder="City"
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel="City"
                  />
                </View>
                <View style={styles.dateCol}>
                  <Text style={styles.fieldLabel}>Country</Text>
                  <TextInput
                    style={[
                      styles.input,
                      nudgeLocation && !country.trim() && styles.inputNudge,
                    ]}
                    value={country}
                    onChangeText={setCountry}
                    placeholder="Country"
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel="Country"
                  />
                </View>
              </View>

              <Field label="Room Type" styles={styles}>
                <TextInput
                  style={styles.input}
                  value={roomType}
                  onChangeText={setRoomType}
                  placeholder="Optional"
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel="Room type"
                />
              </Field>

              <Field label="Confirmation Number" styles={styles}>
                <TextInput
                  style={styles.input}
                  value={confirmationNumber}
                  onChangeText={setConfirmationNumber}
                  placeholder="Optional"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  accessibilityLabel="Confirmation number"
                />
              </Field>
            </Section>

            <Section label="Price" styles={styles}>
              <View style={styles.row}>
                <View style={styles.amountCol}>
                  <Text style={styles.fieldLabel}>Amount</Text>
                  <TextInput
                    style={styles.input}
                    value={amount}
                    onChangeText={setAmount}
                    placeholder="0.00"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="decimal-pad"
                    accessibilityLabel="Total price"
                  />
                </View>
                <View style={styles.currencyCol}>
                  <Text style={styles.fieldLabel}>Currency</Text>
                  <TouchableOpacity
                    style={styles.currencyBtn}
                    onPress={() => setCurrencyOpen(true)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Currency: ${currency}. Change it.`}
                  >
                    <Text style={styles.currencyText}>{currency}</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <Text style={styles.priceNote}>
                {hasAmount
                  ? `An accommodation expense of ${formatAmount(parsedAmount as number, currency)} will be added automatically.`
                  : 'Amount not found — enter manually to add as an expense'}
              </Text>
            </Section>

            <Section label="Add to Trip" styles={styles}>
              {lockedTrip ? (
                <View style={styles.lockedTrip}>
                  <Text style={styles.lockedTripName} numberOfLines={1}>{lockedTrip.name}</Text>
                  <Text style={styles.lockedTripMeta}>{formatTripRange(lockedTrip)}</Text>
                </View>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={styles.tripRow}
                >
                  <TouchableOpacity
                    style={[
                      styles.tripChip,
                      !selectedTripId && !createNewTrip && styles.tripChipActive,
                    ]}
                    onPress={() => handleSelectTrip(null)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: !selectedTripId && !createNewTrip }}
                  >
                    <Text
                      style={[
                        styles.tripChipName,
                        !selectedTripId && !createNewTrip && styles.tripChipNameActive,
                      ]}
                    >
                      No trip
                    </Text>
                    <Text style={styles.tripChipMeta}>Save details only</Text>
                  </TouchableOpacity>

                  {trips.map(trip => {
                    const active = selectedTripId === trip.id;
                    return (
                      <TouchableOpacity
                        key={trip.id}
                        style={[styles.tripChip, active && styles.tripChipActive]}
                        onPress={() => handleSelectTrip(trip.id)}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`${trip.name}, ${formatTripRange(trip)}`}
                      >
                        <Text
                          style={[styles.tripChipName, active && styles.tripChipNameActive]}
                          numberOfLines={1}
                        >
                          {trip.name}
                        </Text>
                        <Text style={styles.tripChipMeta} numberOfLines={1}>
                          {formatTripRange(trip)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}

                  <TouchableOpacity
                    style={[styles.tripChip, createNewTrip && styles.tripChipActive]}
                    onPress={handleSelectNewTrip}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: createNewTrip }}
                  >
                    <Text
                      style={[styles.tripChipName, createNewTrip && styles.tripChipNameActive]}
                      numberOfLines={1}
                    >
                      {createNewTrip ? propertyName.trim() || 'New trip' : '+ New trip'}
                    </Text>
                    <Text style={styles.tripChipMeta} numberOfLines={1}>
                      {createNewTrip ? 'Created on import' : 'From this booking'}
                    </Text>
                  </TouchableOpacity>
                </ScrollView>
              )}
            </Section>

            <Section label="Import Options" styles={styles}>
              <ToggleRow
                label="📍 Add as trip stop"
                hint={
                  !hasTripTarget
                    ? 'Pick a trip first'
                    : place
                      ? undefined
                      : 'Needs a city or country to place it'
                }
                value={addAsTripStop}
                disabled={!canAddStop}
                onChange={setAddAsTripStop}
                styles={styles}
                colors={colors}
              />
              <ToggleRow
                label="💰 Add as expense"
                hint={hasAmount ? undefined : 'Needs an amount'}
                value={addAsExpense}
                disabled={!hasAmount}
                onChange={setAddAsExpense}
                styles={styles}
                colors={colors}
              />
              <ToggleRow
                label="🔒 Save to document vault"
                hint="Files the booking under Current Trip"
                value={saveToVault}
                onChange={setSaveToVault}
                styles={styles}
                colors={colors}
              />

              {!somethingToDo && (
                <Text style={styles.optionsHint}>
                  Choose at least one thing to do with this booking.
                </Text>
              )}
            </Section>
          </ScrollView>
        )}

        {currencyOpen && (
          <CurrencyPickerSheet
            value={currency}
            onSelect={next => {
              setCurrency(next);
              setCurrencyOpen(false);
            }}
            onClose={() => setCurrencyOpen(false)}
          />
        )}

        {/* Native dialog on Android, inline spinner on iOS. */}
        {dateTarget !== null && (
          <DateTimePicker
            value={toPickerDate(dateValue)}
            mode="date"
            display="default"
            // A stay can't end before it starts, so the check-out picker won't
            // open on a day the check-in has already ruled out.
            minimumDate={
              dateTarget === 'out' && checkInDate ? toPickerDate(checkInDate) : undefined
            }
            onChange={handleDateChange}
          />
        )}
      </SafeAreaView>
    </BottomSheetModalProvider>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl },
    empty: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      textAlign: 'center',
    },

    importAction: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.contacts },
    importActionOff: { color: colors.textMuted },

    content: { padding: spacing.xl, paddingBottom: 60 },

    banner: {
      backgroundColor: colors.wantTint,
      borderWidth: 0.5,
      borderColor: colors.want,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 9,
    },
    bannerText: { fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.textPrimary },

    badgeRow: { flexDirection: 'row', marginTop: spacing.md },
    badge: {
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      paddingHorizontal: 12,
      paddingVertical: 4,
    },
    badgeText: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textMuted },

    section: { marginTop: spacing.xl },
    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.sm,
    },

    field: { marginBottom: spacing.md },
    fieldLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 12,
      color: colors.textSecondary,
      marginBottom: 6,
    },
    requiredMark: { color: colors.danger },

    input: {
      minHeight: 44,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      fontFamily: fonts.body,
      fontSize: 14,
      color: colors.textPrimary,
    },
    inputError: { borderColor: colors.danger },
    // A gentle amber rather than an error: an empty city is worth filling in,
    // not something the user has got wrong.
    inputNudge: { borderColor: colors.want },
    errorText: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.danger,
      marginTop: 4,
    },

    row: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
    dateCol: { flex: 1, minWidth: 0 },
    dateBtn: {
      minHeight: 44,
      justifyContent: 'center',
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
    },
    dateText: { fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    datePlaceholder: { color: colors.textMuted },
    nights: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textMuted,
      marginTop: -spacing.sm,
      marginBottom: spacing.md,
      fontVariant: ['tabular-nums'],
    },

    amountCol: { flex: 2, minWidth: 0 },
    currencyCol: { flex: 1, minWidth: 0 },
    currencyBtn: {
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glassLight,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
    },
    currencyText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textSecondary },
    priceNote: { fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.textMuted },

    lockedTrip: {
      backgroundColor: colors.contactsTint,
      borderWidth: 1,
      borderColor: colors.contacts,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    lockedTripName: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    lockedTripMeta: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 1 },

    // Padding on the content rather than the row, so the last chip scrolls
    // clear of the edge.
    tripRow: { flexDirection: 'row', gap: spacing.sm, paddingRight: spacing.xl },
    tripChip: {
      minWidth: 130,
      maxWidth: 200,
      justifyContent: 'center',
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
    },
    tripChipActive: { backgroundColor: colors.contactsTint, borderColor: colors.contacts },
    tripChipName: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textPrimary },
    tripChipNameActive: { color: colors.contacts },
    tripChipMeta: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 2 },

    toggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: 52,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      marginBottom: spacing.sm,
    },
    toggleRowOff: { opacity: 0.5 },
    toggleText: { flex: 1, minWidth: 0 },
    toggleLabel: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary },
    toggleHint: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 2 },

    optionsHint: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textMuted,
      marginTop: spacing.xs,
    },
  });
}
