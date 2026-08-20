import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity, Switch, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CurrencyPickerSheet } from '../../components/sheets/CurrencyPickerSheet';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { expensesKey, useUserSettings } from '../../hooks/useExpenses';
import { refreshStorage, useStorage } from '../../hooks/useStorage';
import { useTheme } from '../../hooks/useTheme';
import { saveDocument, saveVaultFile } from '../../hooks/useVault';
import {
  ParsedFlight, ParsedFlightSegment, Trip, TripExpense, TripPlace,
} from '../../shared/types';
import { parseISODate } from '../../shared/utils/calendar';
import {
  FLIGHT_IMPORT_TEMP_KEY, NO_TRIP_EXPENSES_KEY, buildFlightDocument, buildFlightExpense,
  flightExpenseNotes, flightTitle, newTripId, newVaultDocumentId, resolveFlightStop,
  segmentLabel, segmentRoute,
} from '../../shared/utils/bookingImport';
import { formatAmount, getRatesWithCache } from '../../shared/utils/currency';
import { parseAmountInput } from '../../shared/utils/expenses';
import { todayString } from '../../shared/utils/tripStatus';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

type Styles = ReturnType<typeof createStyles>;

const CONFIDENCE_NOTES: Record<'medium' | 'low', string> = {
  medium: '⚠️ Some legs are missing dates. Please check them before importing.',
  low: '⚠️ Limited details were found. Please check every leg before importing.',
};

/**
 * One leg, as the user can correct it.
 *
 * The arrival city and country are editable because they are the two fields a
 * stop is built from — everything else on a leg is reference material that goes
 * onto the vault document as written.
 */
interface LegDraft {
  segment: ParsedFlightSegment;
  arrivalCity: string;
  arrivalCountry: string;
  /** Whether this leg's arrival becomes a trip stop. */
  addAsStop: boolean;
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

/* -------------------------------------------------------------------------- */

/**
 * Confirms what a scanned flight booking is about to add.
 *
 * The sibling of booking-review for the other half of what turns up in a travel
 * document. Same contract: the parse arrives through a temporary key, lives in
 * state while it's corrected, and nothing is written until Import is tapped.
 *
 * The one structural difference is that a flight has legs. Each one is offered
 * as its own trip stop, defaulting on where the arrival could be placed on the
 * map and off where it couldn't — which is also what stops the return leg home
 * from silently adding the airport you started at.
 */
export default function FlightReviewScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();

  const { preSelectedTripId } = useLocalSearchParams<{ preSelectedTripId?: string }>();

  const [trips, setTrips] = useStorage<Trip[]>('we_trips', []);
  const [settings] = useUserSettings();
  const homeCurrency = settings.homeCurrency;

  const [parsed, setParsed] = useState<ParsedFlight | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  const [title, setTitle] = useState('');
  const [bookingReference, setBookingReference] = useState('');
  const [passengerName, setPassengerName] = useState('');
  const [legs, setLegs] = useState<LegDraft[]>([]);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(homeCurrency);

  const [selectedTripId, setSelectedTripId] = useState<string | null>(preSelectedTripId ?? null);
  const [createNewTrip, setCreateNewTrip] = useState(false);

  const [addStops, setAddStops] = useState(!!preSelectedTripId);
  const [addAsExpense, setAddAsExpense] = useState(false);
  const [saveToVault, setSaveToVault] = useState(false);

  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [titleError, setTitleError] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  // The handover key. Read once and cleared straight away — the parse lives in
  // state from here on, so a stale flight can't reappear behind a later import.
  useEffect(() => {
    let active = true;

    AsyncStorage.getItem(FLIGHT_IMPORT_TEMP_KEY)
      .then(raw => {
        if (!active || !raw) return;

        const flight = JSON.parse(raw) as ParsedFlight;
        setParsed(flight);
        setTitle(flightTitle(flight));
        setBookingReference(flight.bookingReference ?? '');
        setPassengerName(flight.passengerName ?? '');
        setLegs(
          flight.segments.map(segment => ({
            segment,
            arrivalCity: segment.arrivalCity ?? '',
            arrivalCountry: segment.arrivalCountry ?? '',
            // On only where the arrival can actually be put on the map. A leg
            // the parser couldn't place is one the user should opt into.
            addAsStop: resolveFlightStop(segment) !== null,
          }))
        );
        setAmount(flight.totalPrice === null ? '' : String(flight.totalPrice));
        setCurrency(flight.currency ?? homeCurrency);
        // A price the document actually gave is one the user meant to record.
        setAddAsExpense(flight.totalPrice !== null && flight.totalPrice > 0);
        // A scan arrives with the document itself attached, and filing that is
        // the point of scanning it.
        setSaveToVault(!!flight.sourceUri);

        return AsyncStorage.removeItem(FLIGHT_IMPORT_TEMP_KEY);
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
  const hasTripTarget = selectedTrip !== null || createNewTrip;

  /**
   * The stops this import would add, in travel order.
   *
   * Recomputed from the drafts rather than from the parse, so correcting an
   * arrival city that couldn't be placed turns its leg into a real stop
   * immediately instead of at import time.
   */
  const stops = useMemo(
    () =>
      legs
        .filter(leg => leg.addAsStop)
        .map(leg =>
          resolveFlightStop({
            ...leg.segment,
            arrivalCity: leg.arrivalCity.trim() || null,
            arrivalCountry: leg.arrivalCountry.trim() || null,
          })
        )
        .filter((place): place is TripPlace => place !== null),
    [legs]
  );

  const canAddStops = hasTripTarget && stops.length > 0;
  const somethingToDo = (addStops && canAddStops) || (addAsExpense && hasAmount) || saveToVault;

  /** The first dated departure — what an expense with no date of its own uses. */
  const firstDeparture = useMemo(
    () =>
      legs
        .map(leg => leg.segment.departureDate)
        .filter((date): date is string => !!date)
        .sort()[0] ?? null,
    [legs]
  );

  const clearTemp = useCallback(() => {
    AsyncStorage.removeItem(FLIGHT_IMPORT_TEMP_KEY).catch(console.error);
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

  const updateLeg = useCallback((index: number, patch: Partial<LegDraft>) => {
    setLegs(prev => prev.map((leg, i) => (i === index ? { ...leg, ...patch } : leg)));
  }, []);

  const handleSelectNewTrip = useCallback(() => {
    const name = title.trim() || 'Imported flight';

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
            setAddStops(true);
          },
        },
      ]
    );
  }, [title]);

  const handleSelectTrip = useCallback((id: string | null) => {
    setCreateNewTrip(false);
    setSelectedTripId(id);
    setAddStops(id !== null);
  }, []);

  const handleImport = useCallback(async () => {
    const name = title.trim();
    if (!name) {
      setTitleError(true);
      return;
    }
    if (isImporting || !parsed) return;

    setTitleError(false);
    setIsImporting(true);

    const summary: string[] = [];

    try {
      // Settled before anything is written, so the stops and the expense can
      // both name the same trip without waiting on a round trip.
      const tripId = createNewTrip ? newTripId() : selectedTrip?.id ?? null;
      const addingStops = addStops && canAddStops && !!tripId;

      const newTrip: Trip | null = createNewTrip
        ? {
            id: tripId as string,
            name,
            // The itinerary's own span, which for a return flight is the trip.
            startDate: firstDeparture ?? '',
            endDate:
              legs
                .map(leg => leg.segment.departureDate)
                .filter((date): date is string => !!date)
                .sort()
                .pop() ?? '',
            notes: '',
            places: [],
            personIds: [],
            createdAt: new Date().toISOString(),
          }
        : null;

      const tripName = newTrip?.name ?? selectedTrip?.name ?? '';

      if (newTrip || addingStops) {
        setTrips(prev => {
          const withNew = newTrip ? [...prev, newTrip] : prev;
          if (!addingStops || !tripId) return withNew;
          return withNew.map(t =>
            t.id === tripId ? { ...t, places: [...t.places, ...stops] } : t
          );
        });
      }

      if (newTrip) summary.push(`· Created trip ${newTrip.name}`);
      if (addingStops) {
        summary.push(
          `· Added ${stops.length} ${stops.length === 1 ? 'stop' : 'stops'} to ${tripName}`
        );
      }

      if (addAsExpense && hasAmount) {
        const expense = buildFlightExpense({
          tripId: tripId ?? '',
          amount: parsedAmount as number,
          currency,
          homeCurrency,
          notes: flightExpenseNotes(parsed),
          // An undated ticket still cost money; today is when it was logged.
          date: firstDeparture ?? todayString(),
          stopLabel: addingStops ? stops[0]?.label ?? null : null,
        });

        await appendExpense(tripId ? expensesKey(tripId) : NO_TRIP_EXPENSES_KEY, expense);
        summary.push(
          `· Added transport expense of ${formatAmount(parsedAmount as number, currency)}`
        );

        // Fire and forget: warms the rate cache so the conversion to the home
        // currency doesn't have to wait on the network later.
        getRatesWithCache(homeCurrency).catch(() => {
          // Offline is fine — the cache just stays cold.
        });
      }

      if (saveToVault) {
        // The id is settled first so the scan can be copied into the
        // document's folder before the document itself is written.
        const documentId = newVaultDocumentId();
        const files = parsed.sourceUri
          ? [await saveVaultFile(parsed.sourceUri, documentId)]
          : [];

        await saveDocument(
          buildFlightDocument({
            id: documentId,
            tripId,
            title: name,
            flight: {
              ...parsed,
              bookingReference: bookingReference.trim() || null,
              passengerName: passengerName.trim() || null,
              segments: legs.map(leg => ({
                ...leg.segment,
                arrivalCity: leg.arrivalCity.trim() || null,
                arrivalCountry: leg.arrivalCountry.trim() || null,
              })),
            },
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

    Alert.alert('✅ Flight imported!', summary.join('\n'), [
      { text: 'OK', onPress: () => router.back() },
    ]);
  }, [
    addAsExpense, addStops, bookingReference, canAddStops, clearTemp, createNewTrip, currency,
    firstDeparture, hasAmount, homeCurrency, isImporting, legs, parsed, parsedAmount,
    passengerName, router, saveToVault, selectedTrip, setTrips, stops, title,
  ]);

  return (
    // The currency picker is a @gorhom/bottom-sheet, which needs a provider
    // above whatever opens it.
    <BottomSheetModalProvider>
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <ScreenHeader
          title="Review Flight"
          onBack={handleBack}
          right={
            <TouchableOpacity
              onPress={handleImport}
              disabled={!somethingToDo || isImporting}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ disabled: !somethingToDo || isImporting }}
              accessibilityLabel="Import this flight"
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
              Nothing left to review. Head back and scan the booking again.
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

            <Section label="Booking" styles={styles}>
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>
                  Title
                  {!title.trim() && <Text style={styles.requiredMark}> *</Text>}
                </Text>
                <TextInput
                  style={[styles.input, titleError && styles.inputError]}
                  value={title}
                  onChangeText={next => {
                    setTitle(next);
                    if (titleError && next.trim()) setTitleError(false);
                  }}
                  placeholder="What to call this booking"
                  placeholderTextColor={colors.textMuted}
                  accessibilityLabel="Booking title"
                />
                {titleError && <Text style={styles.errorText}>A title is required</Text>}
              </View>

              <View style={styles.row}>
                <View style={styles.col}>
                  <Text style={styles.fieldLabel}>Booking Reference</Text>
                  <TextInput
                    style={styles.input}
                    value={bookingReference}
                    onChangeText={setBookingReference}
                    placeholder="PNR"
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    accessibilityLabel="Booking reference"
                  />
                </View>
                <View style={styles.col}>
                  <Text style={styles.fieldLabel}>Passenger</Text>
                  <TextInput
                    style={styles.input}
                    value={passengerName}
                    onChangeText={setPassengerName}
                    placeholder="Name on the ticket"
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel="Passenger name"
                  />
                </View>
              </View>
            </Section>

            <Section
              label={legs.length === 1 ? 'Flight' : `Flights (${legs.length})`}
              styles={styles}
            >
              {legs.map((leg, index) => {
                const placed =
                  resolveFlightStop({
                    ...leg.segment,
                    arrivalCity: leg.arrivalCity.trim() || null,
                    arrivalCountry: leg.arrivalCountry.trim() || null,
                  }) !== null;

                const when = [leg.segment.departureDate, leg.segment.departureTime]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <View key={`${segmentLabel(leg.segment)}-${index}`} style={styles.legCard}>
                    <View style={styles.legTop}>
                      <Text style={styles.legName} numberOfLines={1}>
                        {segmentLabel(leg.segment)}
                      </Text>
                      {!!when && <Text style={styles.legWhen}>{when}</Text>}
                    </View>

                    {!!segmentRoute(leg.segment) && (
                      <Text style={styles.legRoute}>{segmentRoute(leg.segment)}</Text>
                    )}

                    <View style={styles.row}>
                      <View style={styles.col}>
                        <Text style={styles.fieldLabel}>Arrival City</Text>
                        <TextInput
                          style={[styles.input, !placed && styles.inputNudge]}
                          value={leg.arrivalCity}
                          onChangeText={next => updateLeg(index, { arrivalCity: next })}
                          placeholder="City"
                          placeholderTextColor={colors.textMuted}
                          accessibilityLabel={`Arrival city for leg ${index + 1}`}
                        />
                      </View>
                      <View style={styles.col}>
                        <Text style={styles.fieldLabel}>Country</Text>
                        <TextInput
                          style={[styles.input, !placed && styles.inputNudge]}
                          value={leg.arrivalCountry}
                          onChangeText={next => updateLeg(index, { arrivalCountry: next })}
                          placeholder="Country"
                          placeholderTextColor={colors.textMuted}
                          accessibilityLabel={`Arrival country for leg ${index + 1}`}
                        />
                      </View>
                    </View>

                    <ToggleRow
                      label="Add as a stop"
                      hint={
                        placed
                          ? undefined
                          : 'Not on the map yet — name the city to place it'
                      }
                      value={leg.addAsStop}
                      disabled={!placed}
                      onChange={next => updateLeg(index, { addAsStop: next })}
                      styles={styles}
                      colors={colors}
                    />
                  </View>
                );
              })}
            </Section>

            <Section label="Price" styles={styles}>
              <View style={styles.row}>
                <View style={styles.col}>
                  <Text style={styles.fieldLabel}>Total</Text>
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
                <View style={styles.col}>
                  <Text style={styles.fieldLabel}>Currency</Text>
                  <TouchableOpacity
                    style={styles.input}
                    onPress={() => setCurrencyOpen(true)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Currency: ${currency}. Change it.`}
                  >
                    <Text style={styles.currencyText}>{currency}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </Section>

            <Section label="Trip" styles={styles}>
              {lockedTrip ? (
                <View style={styles.tripPinned}>
                  <Text style={styles.tripPinnedName} numberOfLines={1}>{lockedTrip.name}</Text>
                  <Text style={styles.tripPinnedDates}>{formatTripRange(lockedTrip)}</Text>
                </View>
              ) : (
                <>
                  {trips.map(trip => {
                    const active = selectedTripId === trip.id && !createNewTrip;
                    return (
                      <TouchableOpacity
                        key={trip.id}
                        style={[styles.tripRow, active && styles.tripRowActive]}
                        onPress={() => handleSelectTrip(active ? null : trip.id)}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`${trip.name}, ${formatTripRange(trip)}`}
                      >
                        <View style={styles.tripRowText}>
                          <Text style={styles.tripRowName} numberOfLines={1}>{trip.name}</Text>
                          <Text style={styles.tripRowDates}>{formatTripRange(trip)}</Text>
                        </View>
                        {active && <Text style={styles.tripTick}>✓</Text>}
                      </TouchableOpacity>
                    );
                  })}

                  <TouchableOpacity
                    style={[styles.tripRow, createNewTrip && styles.tripRowActive]}
                    onPress={handleSelectNewTrip}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: createNewTrip }}
                    accessibilityLabel="Create a new trip from this booking"
                  >
                    <View style={styles.tripRowText}>
                      <Text style={styles.tripRowName}>+ New trip from this booking</Text>
                    </View>
                    {createNewTrip && <Text style={styles.tripTick}>✓</Text>}
                  </TouchableOpacity>
                </>
              )}
            </Section>

            <Section label="Add to" styles={styles}>
              <ToggleRow
                label="Trip stops"
                hint={
                  !hasTripTarget
                    ? 'Choose a trip first'
                    : stops.length === 0
                      ? 'No leg has somewhere to put a pin yet'
                      : `${stops.length} ${stops.length === 1 ? 'stop' : 'stops'}: ${stops
                          .map(stop => stop.label)
                          .join(', ')}`
                }
                value={addStops}
                disabled={!canAddStops}
                onChange={setAddStops}
                styles={styles}
                colors={colors}
              />
              <ToggleRow
                label="Expenses"
                hint={hasAmount ? undefined : 'Enter a total first'}
                value={addAsExpense}
                disabled={!hasAmount}
                onChange={setAddAsExpense}
                styles={styles}
                colors={colors}
              />
              <ToggleRow
                label="Document vault"
                hint="Files the booking, and the scan it came from"
                value={saveToVault}
                onChange={setSaveToVault}
                styles={styles}
                colors={colors}
              />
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
      </SafeAreaView>
    </BottomSheetModalProvider>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
    empty: {
      fontFamily: fonts.body,
      fontSize: 14,
      color: colors.textMuted,
      textAlign: 'center',
    },
    content: { padding: spacing.xl, paddingBottom: 60 },

    importAction: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.contacts },
    importActionOff: { color: colors.textMuted },

    banner: {
      backgroundColor: colors.wantTint,
      borderRadius: radius.md,
      padding: spacing.md,
      marginBottom: spacing.lg,
    },
    bannerText: { fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.textPrimary },

    section: { marginBottom: spacing.xl },
    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.md,
    },

    field: { marginBottom: spacing.md },
    fieldLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 12,
      color: colors.textSecondary,
      marginBottom: 6,
    },
    requiredMark: { color: colors.danger },
    row: { flexDirection: 'row', gap: spacing.md },
    col: { flex: 1, marginBottom: spacing.md },

    input: {
      minHeight: 44,
      justifyContent: 'center',
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      fontFamily: fonts.body,
      fontSize: 14,
      color: colors.textPrimary,
    },
    inputError: { borderColor: colors.danger },
    // Not an error — the field is simply the one worth filling in next.
    inputNudge: { borderColor: colors.want },
    errorText: { fontFamily: fonts.body, fontSize: 11, color: colors.danger, marginTop: 4 },
    currencyText: { fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },

    legCard: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      padding: spacing.md,
      marginBottom: spacing.md,
    },
    legTop: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    legName: { flex: 1, fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary },
    legWhen: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
    legRoute: {
      fontFamily: fonts.bodyMedium,
      fontSize: 13,
      color: colors.route,
      marginTop: 2,
      marginBottom: spacing.sm,
    },

    tripPinned: {
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts,
      borderRadius: radius.md,
      padding: spacing.md,
    },
    tripPinnedName: { fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary },
    tripPinnedDates: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 2 },

    tripRow: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 52,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      marginBottom: 6,
    },
    tripRowActive: { borderColor: colors.contacts, backgroundColor: colors.contactsTint },
    tripRowText: { flex: 1, minWidth: 0 },
    tripRowName: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary },
    tripRowDates: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 2 },
    tripTick: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.contacts },

    toggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: 52,
      paddingVertical: spacing.sm,
    },
    toggleRowOff: { opacity: 0.5 },
    toggleText: { flex: 1, minWidth: 0 },
    toggleLabel: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary },
    toggleHint: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 2 },
  });
}
