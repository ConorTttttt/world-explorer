import { useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView,
  Modal, KeyboardAvoidingView, Platform, Pressable, Image, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  CityEntry, CityMark, Country, Person, Trip, TransportMode, TripDayEntry, TripPlace,
} from '../../shared/types';
import { getTransportMeta, TRANSPORT_MODES } from '../../shared/utils/transport';
import { removeCompanion, unionStopCompanions } from '../../shared/utils/people';
import { getFlagUrlForCountryCode } from '../../shared/utils/flags';
import { getNextStopDefaultDate } from '../../shared/utils/tripSpine';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, radius, spacing } from '../../theme';
import { DateField } from '../ui/DateField';
import { ExpectedWeather } from '../ui/ExpectedWeather';
import { GradientButton } from '../ui/GradientButton';
import { PhotoGallery } from '../ui/PhotoGallery';
import {
  CityPicker, CountryField, CountryPicker, Field, SelectField, SheetHeader, useFormStyles,
} from './formControls';

interface TripFormSheetProps {
  /** Omit to create a new trip; pass one to edit it in place. */
  trip?: Trip;
  people: Person[];
  cities: CityMark[];
  onSave: (trip: Trip) => void;
  onClose: () => void;
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function formatDay(d: string): string {
  const date = new Date(d + 'T00:00:00');
  if (Number.isNaN(date.getTime())) return d;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Cities imported from the web app carry real coordinates, which beat the
 * country centroid we'd otherwise fall back to. The web and mobile datasets
 * don't agree on whether a city's countryCode is the A3 or ISO2 code, so match
 * on either that or the country name.
 */
function findKnownCity(cities: CityMark[], country: Country, cityName: string): CityMark | null {
  const target = cityName.trim().toLowerCase();
  if (!target) return null;
  return (
    cities.find(
      c =>
        c.name.toLowerCase() === target &&
        (c.countryCode === country.code ||
          c.countryName.toLowerCase() === country.name.toLowerCase())
    ) ?? null
  );
}

/**
 * A stop can span several days, each worth its own note — a single "notes"
 * field can't hold "museum day 1, beach day 2" separately. Entries are kept
 * sorted by date (undated ones last) so the log reads in order regardless of
 * entry order.
 */
function DayNotesEditor({
  days, onChange, styles, formStyles, colors,
}: {
  days: TripDayEntry[];
  onChange: (days: TripDayEntry[]) => void;
  styles: ReturnType<typeof createStyles>;
  formStyles: ReturnType<typeof useFormStyles>;
  colors: ColorTokens;
}) {
  const [draftDate, setDraftDate] = useState('');
  const [draftNotes, setDraftNotes] = useState('');

  const canAddDay = draftNotes.trim().length > 0;

  const addDay = () => {
    if (!canAddDay) return;
    const entry: TripDayEntry = {
      id: newId('d'),
      date: draftDate.trim() || undefined,
      notes: draftNotes.trim(),
    };
    onChange(
      [...days, entry].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
    );
    setDraftDate('');
    setDraftNotes('');
  };

  const removeDay = (id: string) => onChange(days.filter(d => d.id !== id));

  return (
    <View>
      {days.map(d => (
        <View key={d.id} style={styles.dayRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            {!!d.date && <Text style={styles.dayDate}>{formatDay(d.date)}</Text>}
            <Text style={styles.dayNotes}>{d.notes}</Text>
          </View>
          <TouchableOpacity onPress={() => removeDay(d.id)} hitSlop={8}>
            <Text style={styles.removeBtn}>✕</Text>
          </TouchableOpacity>
        </View>
      ))}

      <DateField
        label="Day (optional)"
        value={draftDate}
        onChange={setDraftDate}
      />
      <Field
        label="What did you do?"
        value={draftNotes}
        onChangeText={setDraftNotes}
        placeholder="Museums, dinner with..., the flight was delayed..."
        multiline
      />
      <TouchableOpacity
        style={[styles.addDayBtn, !canAddDay && styles.addDayBtnDisabled]}
        onPress={addDay}
        disabled={!canAddDay}
        activeOpacity={0.7}
      >
        <Text style={styles.addDayBtnText}>+ Add Day</Text>
      </TouchableOpacity>
    </View>
  );
}

/**
 * The stop editor on its own, for adding a stop to a trip that already exists.
 *
 * The trip form reaches the same editor through its stop list, but going the
 * long way round — open the whole trip, scroll to the stops, add one, save the
 * trip — is a lot of screen for one stop. This opens straight onto it and hands
 * the finished stop back for the caller to append.
 */
export function StopFormSheet({
  cities, people, tripPersonIds, previousStopEnd, place, onSave, onClose,
}: {
  cities: CityMark[];
  people: Person[];
  tripPersonIds: string[];
  /** yyyy-mm-dd the trip's last stop ended on, so a new stop's calendar opens
   *  where the previous one left off instead of on today's month. */
  previousStopEnd?: string;
  /** Omit to add a new stop; pass one to edit it in place. */
  place?: TripPlace;
  onSave: (place: TripPlace) => void;
  onClose: () => void;
}) {
  const formStyles = useFormStyles();

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      <KeyboardAvoidingView
        style={formStyles.sheetWrap}
        pointerEvents="box-none"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <PlaceEditor
            cities={cities}
            people={people}
            tripPersonIds={tripPersonIds}
            previousStopEnd={previousStopEnd}
            place={place}
            onSave={onSave}
            onCancel={onClose}
          />
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function PlaceEditor({
  cities, people, tripPersonIds, previousStopEnd, place, onSave, onCancel,
}: {
  cities: CityMark[];
  people: Person[];
  /** The trip's current "who came along" list — the fallback for an existing
   *  stop whose own companions were never narrowed down from it. */
  tripPersonIds: string[];
  /** yyyy-mm-dd the trip's last stop ended on, so a new stop's calendar opens
   *  where the previous one left off instead of on today's month. */
  previousStopEnd?: string;
  /** Omit to add a new stop; pass one to edit it in place. */
  place?: TripPlace;
  onSave: (place: TripPlace) => void;
  onCancel: () => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();
  const isEditing = !!place;

  const [country, setCountry] = useState<Country | null>(
    place ? { code: place.countryCode, name: place.countryName, lat: place.lat, lng: place.lng } : null
  );
  const [cityName, setCityName] = useState(place?.type === 'city' ? place.label : '');

  /**
   * Where the chosen city actually is. Set when one is picked from the list (or
   * tapped as a chip) and cleared when the name comes from anywhere else — a
   * name typed by hand has no coordinates to stand behind, and reusing the last
   * city's would put the pin somewhere the stop never was.
   */
  const [cityCoords, setCityCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [pickingCity, setPickingCity] = useState(false);
  const [date, setDate] = useState(place?.date ?? '');
  const [leaveDate, setLeaveDate] = useState(place?.leaveDate ?? '');
  const [transportMode, setTransportMode] = useState<TransportMode>(place?.transportMode ?? '');
  const [notes, setNotes] = useState(place?.notes ?? '');
  // A new stop starts with nobody tagged — pre-checking everyone on the trip
  // reads as "confirmed present" for people who may not have been at this
  // particular stop. Editing an existing stop still falls back to the trip's
  // full list when its own personIds was never narrowed down, per TripPlace.
  const [personIds, setPersonIds] = useState<string[]>(
    place ? place.personIds ?? tripPersonIds : []
  );
  const [days, setDays] = useState<TripDayEntry[]>(place?.days ?? []);
  const [photos, setPhotos] = useState<string[]>(place?.photos ?? []);
  const [pickingCountry, setPickingCountry] = useState(false);

  // Cities already known for this country, offered as one-tap suggestions.
  const suggestions = country
    ? cities
        .filter(
          c =>
            c.countryCode === country.code ||
            c.countryName.toLowerCase() === country.name.toLowerCase()
        )
        .slice(0, 12)
    : [];

  const togglePerson = (id: string) => {
    setPersonIds(prev =>
      prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id]
    );
  };

  // A leave date only means something once there's an arrival date to measure
  // it from, and it can't read as leaving before you got there.
  const leaveDateError =
    leaveDate.trim() && date.trim() && leaveDate.trim() < date.trim()
      ? 'Leave date is before the arrival date.'
      : null;

  const canSave = !!country && !leaveDateError;

  const handleSave = () => {
    if (!country || !canSave) return;
    const trimmedCity = cityName.trim();
    const isCity = trimmedCity.length > 0;
    const known = isCity ? findKnownCity(cities, country, trimmedCity) : null;

    // Best coordinates available, in descending order of confidence: the city
    // picked from the list, one the user has already marked on the map, then
    // the country's centroid as a last resort.
    // A mark can carry null coordinates (custom cities imported from the web
    // app do), which is no better placed than the centroid.
    const marked = known && known.lat !== null && known.lng !== null
      ? { lat: known.lat, lng: known.lng }
      : null;
    const placed = isCity ? cityCoords ?? marked : null;

    // Editing without actually changing the place keeps the original
    // coordinates instead of quietly recomputing them from a centroid.
    const sameAsOriginal = !!place &&
      place.countryCode === country.code &&
      place.label === (isCity ? trimmedCity : country.name);

    onSave({
      type: isCity ? 'city' : 'country',
      label: isCity ? trimmedCity : country.name,
      countryCode: country.code,
      countryName: country.name,
      lat: sameAsOriginal ? place!.lat : placed?.lat ?? country.lat,
      lng: sameAsOriginal ? place!.lng : placed?.lng ?? country.lng,
      ...(isCity ? { isCustomCity: sameAsOriginal ? place?.isCustomCity : !placed } : {}),
      date: date.trim() || undefined,
      leaveDate: leaveDate.trim() || undefined,
      notes: notes.trim() || undefined,
      transportMode: transportMode || undefined,
      personIds,
      days,
      photos,
      // Carried through untouched: the journal and album link are edited in the
      // stop list's inline panel, and rebuilding the stop here would drop them.
      journalTitle: place?.journalTitle,
      journalEntry: place?.journalEntry,
      photoAlbumUrl: place?.photoAlbumUrl,
    });
  };

  if (pickingCountry) {
    return (
      <CountryPicker
        onSelect={c => {
          // The city belonged to the old country; keeping its coordinates would
          // leave the stop pinned in the country the user just moved away from.
          if (c.code !== country?.code) {
            setCityName('');
            setCityCoords(null);
          }
          setCountry(c);
          setPickingCountry(false);
        }}
        onCancel={() => setPickingCountry(false)}
      />
    );
  }

  if (pickingCity && country) {
    return (
      <CityPicker
        countryCode={country.code}
        countryName={country.name}
        onSelect={(city: CityEntry | null, name: string) => {
          setCityName(name);
          setCityCoords(city ? { lat: city.lat, lng: city.lng } : null);
          setPickingCity(false);
        }}
        onCancel={() => setPickingCity(false)}
      />
    );
  }

  return (
    <>
      <SheetHeader title={isEditing ? 'Edit Stop' : 'Add Stop'} onClose={onCancel} />

      <ScrollView
        style={formStyles.body}
        contentContainerStyle={formStyles.bodyContent}
        keyboardShouldPersistTaps="handled"
      >
        <CountryField
          label="Country"
          country={country}
          onPress={() => setPickingCountry(true)}
          onClear={() => setCountry(null)}
        />

        <SelectField
          label="City (optional)"
          value={cityName}
          placeholder={
            country ? 'Leave empty to add the whole country' : 'Choose a country first'
          }
          onPress={() => setPickingCity(true)}
          onClear={() => {
            setCityName('');
            setCityCoords(null);
          }}
          disabled={!country}
        />

        {suggestions.length > 0 && (
          <View style={styles.suggestionWrap}>
            <Text style={styles.suggestionLabel}>Known cities</Text>
            <View style={styles.chipRow}>
              {suggestions.map(c => (
                <TouchableOpacity
                  key={c.id}
                  style={styles.suggestionChip}
                  onPress={() => {
                    setCityName(c.name);
                    // Marks carry the coordinates the city was marked at, so a
                    // chip places the stop as precisely as the picker does.
                    setCityCoords(
                      c.lat !== null && c.lng !== null ? { lat: c.lat, lng: c.lng } : null
                    );
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={styles.suggestionChipText}>📍 {c.name}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        <View style={styles.dateRow}>
          <View style={styles.dateCol}>
            <DateField
              label="Arrived (optional)"
              value={date}
              onChange={setDate}
              // A new stop most likely picks up where the last one left off, so
              // the calendar opens on that month instead of today's — for a trip
              // planned months out that's the difference between one tap and a
              // dozen presses of the next-month chevron. Editing an existing
              // stop has no "previous" to open on, so it keeps today's month.
              defaultMonth={place ? undefined : previousStopEnd}
            />
          </View>
          <View style={styles.dateCol}>
            <DateField
              label="Left (optional)"
              value={leaveDate}
              onChange={setLeaveDate}
              // Otherwise the calendar opens on today's month for a trip that
              // was dated months away, which is never the month being edited.
              defaultMonth={date}
            />
          </View>
        </View>
        {!!leaveDateError && <Text style={styles.dateError}>{leaveDateError}</Text>}

        {/* Uses the stop's own coordinates when it's an existing city, falling
            back to the country's centroid while one is still being picked. */}
        <ExpectedWeather
          lat={place?.lat ?? country?.lat ?? null}
          lng={place?.lng ?? country?.lng ?? null}
          date={date}
        />

        <Text style={formStyles.fieldLabel}>How you got here</Text>
        <View style={styles.chipRow}>
          {TRANSPORT_MODES.map(mode => (
            <TouchableOpacity
              key={mode.value || 'none'}
              style={[
                styles.transportChip,
                transportMode === mode.value && styles.transportChipActive,
              ]}
              onPress={() => setTransportMode(mode.value)}
              activeOpacity={0.7}
            >
              <Text style={styles.transportChipText}>
                {mode.icon} {mode.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={{ height: spacing.md }} />

        <Field
          label="Overview notes (optional)"
          value={notes}
          onChangeText={setNotes}
          placeholder="What this stop was about..."
          multiline
        />

        <Text style={formStyles.sectionLabel}>
          Photos{photos.length > 0 ? ` (${photos.length})` : ''}
        </Text>
        <PhotoGallery photos={photos} onChange={setPhotos} />

        <View style={{ height: spacing.md }} />

        <Text style={formStyles.sectionLabel}>Who was here</Text>
        {people.length === 0 ? (
          <Text style={styles.noPeople}>
            No contacts yet — add them on the Contacts tab to tag them here
          </Text>
        ) : (
          <View style={styles.chipRow}>
            {people.map(person => {
              const active = personIds.includes(person.id);
              return (
                <TouchableOpacity
                  key={person.id}
                  style={[styles.personChip, active && styles.personChipActive]}
                  onPress={() => togglePerson(person.id)}
                  activeOpacity={0.7}
                >
                  {person.photoUri ? (
                    <Image source={{ uri: person.photoUri }} style={styles.personChipAvatar} />
                  ) : null}
                  <Text
                    style={[styles.personChipText, active && styles.personChipTextActive]}
                  >
                    {person.photoUri ? person.name : `${person.emoji} ${person.name}`}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <Text style={formStyles.sectionLabel}>
          Daily notes{days.length > 0 ? ` (${days.length})` : ''}
        </Text>
        <DayNotesEditor
          days={days}
          onChange={setDays}
          styles={styles}
          formStyles={formStyles}
          colors={colors}
        />
      </ScrollView>

      <View style={formStyles.footer}>
        <GradientButton
          title={isEditing ? 'Save Stop' : 'Add Stop'}
          onPress={handleSave}
          disabled={!canSave}
          style={styles.saveBtn}
          textStyle={styles.saveBtnText}
        />
      </View>
    </>
  );
}

export function TripFormSheet({ trip, people, cities, onSave, onClose }: TripFormSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const isEditing = !!trip;

  const [name, setName] = useState(trip?.name ?? '');
  const [startDate, setStartDate] = useState(trip?.startDate ?? '');
  const [endDate, setEndDate] = useState(trip?.endDate ?? '');
  const [places, setPlaces] = useState<TripPlace[]>(trip?.places ?? []);
  const [personIds, setPersonIds] = useState<string[]>(trip?.personIds ?? []);
  const [notes, setNotes] = useState(trip?.notes ?? '');
  const [isAddingPlace, setIsAddingPlace] = useState(false);
  const [editingPlaceIndex, setEditingPlaceIndex] = useState<number | null>(null);
  /** Which stop's inline journal panel is open, if any. */
  const [expandedPlaceIndex, setExpandedPlaceIndex] = useState<number | null>(null);

  const start = startDate.trim();
  const end = endDate.trim();

  // The picker only emits real dates, so the one thing left to check is that
  // they're the right way round.
  const endError = start && end && end < start ? 'Ends before it starts' : undefined;

  const canSave = name.trim().length > 0 && !endError;

  const togglePerson = (id: string) => {
    if (!personIds.includes(id)) {
      setPersonIds(prev => [...prev, id]);
      return;
    }
    // Untagging someone from the trip has to untag them from its stops too,
    // otherwise the merge on save would immediately pull them back in.
    const next = removeCompanion(personIds, places, id);
    setPersonIds(next.personIds);
    setPlaces(next.places);
  };

  /** Writes a few fields of one stop, leaving the rest of it alone. */
  const updatePlace = (index: number, patch: Partial<TripPlace>) => {
    setPlaces(prev => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const removePlace = (index: number) => {
    setPlaces(prev => prev.filter((_, i) => i !== index));
    // The open panel is tracked by index, so it would silently retarget a
    // different stop once the list shifts underneath it.
    setExpandedPlaceIndex(null);
  };

  // Stops are stored in travel order — transportMode describes the hop from the
  // previous stop — so they need to be reorderable, not just removable.
  const movePlace = (index: number, direction: -1 | 1) => {
    setPlaces(prev => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setExpandedPlaceIndex(null);
  };

  const handleSavePlace = (place: TripPlace) => {
    if (editingPlaceIndex !== null) {
      setPlaces(prev => prev.map((p, i) => (i === editingPlaceIndex ? place : p)));
      setEditingPlaceIndex(null);
    } else {
      setPlaces(prev => [...prev, place]);
      setIsAddingPlace(false);
    }

    // Tagging someone at a single stop means they were on the trip, so they
    // join "Who came along" straight away rather than only once it's saved —
    // the chip lighting up is the feedback that the tag registered.
    setPersonIds(prev => unionStopCompanions(prev, [place]));
  };

  const handleCancelPlace = () => {
    setIsAddingPlace(false);
    setEditingPlaceIndex(null);
  };

  const handleSave = () => {
    if (!canSave) return;
    onSave({
      // Identity is preserved when editing so contacts that reference this
      // trip, and the list's sort order, both survive the edit.
      id: trip?.id ?? newId('t'),
      name: name.trim(),
      startDate: start,
      endDate: end,
      notes: notes.trim(),
      places,
      // Normalised on the way out as well, so a trip whose stops were tagged
      // elsewhere — imported web-app data, say — still saves self-consistent.
      personIds: unionStopCompanions(personIds, places),
      createdAt: trip?.createdAt ?? new Date().toISOString(),
      // Carried through untouched: these are set from the trips list and the
      // trip's hero, and rebuilding the trip here would otherwise silently
      // drop them.
      status: trip?.status,
      coverPhotoUri: trip?.coverPhotoUri,
      heroMode: trip?.heroMode,
    });
  };

  const placeEditorOpen = isAddingPlace || editingPlaceIndex !== null;
  const previousStopEnd = getNextStopDefaultDate(places, startDate);

  // Captured once, on mount, as what "unedited" looks like — an empty trip for
  // a new one, or the trip as it was opened for an edit. Comparing against a
  // live copy of the props would just track itself as never having changed.
  const initialSnapshot = useRef({
    name: trip?.name ?? '',
    startDate: trip?.startDate ?? '',
    endDate: trip?.endDate ?? '',
    notes: trip?.notes ?? '',
    places: trip?.places ?? [],
    personIds: trip?.personIds ?? [],
  }).current;

  const hasUnsavedChanges =
    name !== initialSnapshot.name ||
    startDate !== initialSnapshot.startDate ||
    endDate !== initialSnapshot.endDate ||
    notes !== initialSnapshot.notes ||
    JSON.stringify(places) !== JSON.stringify(initialSnapshot.places) ||
    JSON.stringify(personIds) !== JSON.stringify(initialSnapshot.personIds);

  /** Closing without saving loses real work silently, so it's confirmed first
   *  whenever there's something to lose — a blank form or an untouched edit
   *  can close straight away. */
  const requestClose = () => {
    if (!hasUnsavedChanges) {
      onClose();
      return;
    }
    Alert.alert(
      isEditing ? 'Discard changes?' : 'Discard this trip?',
      isEditing
        ? 'Your edits to this trip have not been saved.'
        : 'This trip has not been saved and will be lost.',
      [
        { text: 'Keep Editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: onClose },
      ]
    );
  };

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={placeEditorOpen ? handleCancelPlace : requestClose}
    >
      <Pressable
        style={formStyles.backdrop}
        onPress={placeEditorOpen ? handleCancelPlace : requestClose}
      />

      {/* box-none so taps on the empty area above the sheet reach the backdrop */}
      <KeyboardAvoidingView
        style={formStyles.sheetWrap}
        pointerEvents="box-none"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          {placeEditorOpen ? (
            <PlaceEditor
              cities={cities}
              people={people}
              tripPersonIds={personIds}
              previousStopEnd={previousStopEnd}
              place={editingPlaceIndex !== null ? places[editingPlaceIndex] : undefined}
              onSave={handleSavePlace}
              onCancel={handleCancelPlace}
            />
          ) : (
            <>
              <SheetHeader title={isEditing ? 'Edit Trip' : 'New Trip'} onClose={requestClose} />

              <ScrollView
                style={formStyles.body}
                contentContainerStyle={formStyles.bodyContent}
                keyboardShouldPersistTaps="handled"
              >
                <Field
                  label="Trip name"
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. Summer in Southeast Asia"
                />

                <View style={styles.dateRow}>
                  <View style={styles.dateCol}>
                    <DateField
                      label="Start date"
                      value={startDate}
                      onChange={setStartDate}
                      placeholder="Pick a date"
                    />
                  </View>
                  <View style={styles.dateCol}>
                    <DateField
                      label="End date"
                      value={endDate}
                      onChange={setEndDate}
                      placeholder="Pick a date"
                      // A trip ends in or near the month it starts, so that's
                      // where the calendar opens until an end date exists.
                      defaultMonth={startDate}
                    />
                  </View>
                </View>
                {!!endError && <Text style={styles.dateError}>{endError}</Text>}

                <Text style={formStyles.sectionLabel}>
                  Stops{places.length > 0 ? ` (${places.length})` : ''}
                </Text>
                {places.length > 0 && (
                  <Text style={styles.stopsHint}>
                    Tap a stop to write its journal or link a photo album.
                  </Text>
                )}

                {places.map((place, i) => {
                  const flagUrl = place.type === 'country'
                    ? getFlagUrlForCountryCode(place.countryCode, 'w40')
                    : null;
                  const dateRange = place.date
                    ? place.leaveDate && place.leaveDate !== place.date
                      ? `${formatDay(place.date)} – ${formatDay(place.leaveDate)}`
                      : place.date
                    : null;
                  const metaBits = [
                    place.type === 'city' ? place.countryName : null,
                    dateRange,
                    place.transportMode ? getTransportMeta(place.transportMode).icon : null,
                    place.days && place.days.length > 0
                      ? `${place.days.length} day${place.days.length === 1 ? '' : 's'} logged`
                      : null,
                    place.photos && place.photos.length > 0
                      ? `📷 ${place.photos.length}`
                      : null,
                  ].filter(Boolean);
                  const expanded = expandedPlaceIndex === i;
                  return (
                    <View key={`${place.label}-${i}`}>
                    <View style={[styles.placeRow, expanded && styles.placeRowExpanded]}>
                      <View style={styles.placeOrder}>
                        <TouchableOpacity
                          onPress={() => movePlace(i, -1)}
                          disabled={i === 0}
                          hitSlop={6}
                        >
                          <Text style={[styles.orderArrow, i === 0 && styles.orderArrowOff]}>
                            ▲
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => movePlace(i, 1)}
                          disabled={i === places.length - 1}
                          hitSlop={6}
                        >
                          <Text
                            style={[
                              styles.orderArrow,
                              i === places.length - 1 && styles.orderArrowOff,
                            ]}
                          >
                            ▼
                          </Text>
                        </TouchableOpacity>
                      </View>

                      <TouchableOpacity
                        style={styles.placeInfo}
                        onPress={() => setExpandedPlaceIndex(expanded ? null : i)}
                        activeOpacity={0.6}
                        accessibilityRole="button"
                        accessibilityState={{ expanded }}
                        accessibilityLabel={`${place.label}, journal and album`}
                      >
                        <View style={styles.placeLabelRow}>
                          {flagUrl ? (
                            <Image
                              source={{ uri: flagUrl }}
                              style={styles.placeFlag}
                              accessibilityLabel={place.countryName}
                            />
                          ) : (
                            <Text style={styles.placeLabelIcon}>
                              {place.type === 'country' ? '🌍' : '📍'}
                            </Text>
                          )}
                          <Text style={styles.placeLabel} numberOfLines={1}>
                            {place.label}
                          </Text>
                          {place.journalEntry ? (
                            <Text style={styles.placeBadgeIcon} accessibilityLabel="Has a journal entry">
                              📝
                            </Text>
                          ) : null}
                          {place.photoAlbumUrl ? (
                            <Text style={styles.placeBadgeIcon} accessibilityLabel="Has a photo album link">
                              📷
                            </Text>
                          ) : null}
                        </View>
                        <Text style={styles.placeMeta} numberOfLines={1}>
                          {metaBits.length > 0 ? metaBits.join(' · ') : 'No date set'}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity onPress={() => removePlace(i)} hitSlop={8}>
                        <Text style={styles.removeBtn}>✕</Text>
                      </TouchableOpacity>
                    </View>

                    {expanded && (
                      <View style={styles.placeDetails}>
                        <Field
                          label="Journal title"
                          value={place.journalTitle ?? ''}
                          onChangeText={t => updatePlace(i, { journalTitle: t })}
                          placeholder={`e.g. Three days in ${place.label}`}
                        />
                        <Field
                          label="Journal entry"
                          value={place.journalEntry ?? ''}
                          onChangeText={t => updatePlace(i, { journalEntry: t })}
                          placeholder="What happened here, what it felt like..."
                          autoCapitalize="sentences"
                          multiline
                        />
                        <Field
                          label="Photo album link"
                          value={place.photoAlbumUrl ?? ''}
                          onChangeText={t => updatePlace(i, { photoAlbumUrl: t })}
                          placeholder="https://photos.app.goo.gl/..."
                          autoCapitalize="none"
                        />

                        {/* Tapping the row used to open the full stop editor —
                            keep a way in, since date, transport, companions,
                            the daily log and local photos all still live there. */}
                        <TouchableOpacity
                          style={styles.placeDetailsMore}
                          onPress={() => setEditingPlaceIndex(i)}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                        >
                          <Text style={styles.placeDetailsMoreText}>
                            Edit dates, transport, people & photos ›
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}
                    </View>
                  );
                })}

                <TouchableOpacity
                  style={styles.addPlaceBtn}
                  onPress={() => setIsAddingPlace(true)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.addPlaceBtnText}>+ Add stop</Text>
                </TouchableOpacity>

                <Text style={formStyles.sectionLabel}>Who came along</Text>
                {people.length === 0 ? (
                  <Text style={styles.noPeople}>
                    No contacts yet — add them on the Contacts tab to tag them here
                  </Text>
                ) : (
                  <View style={styles.chipRow}>
                    {people.map(person => {
                      const active = personIds.includes(person.id);
                      return (
                        <TouchableOpacity
                          key={person.id}
                          style={[styles.personChip, active && styles.personChipActive]}
                          onPress={() => togglePerson(person.id)}
                          activeOpacity={0.7}
                        >
                          {person.photoUri ? (
                            <Image source={{ uri: person.photoUri }} style={styles.personChipAvatar} />
                          ) : null}
                          <Text
                            style={[
                              styles.personChipText,
                              active && styles.personChipTextActive,
                            ]}
                          >
                            {person.photoUri ? person.name : `${person.emoji} ${person.name}`}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                <View style={{ height: spacing.md }} />

                <Field
                  label="Notes"
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="Highlights, plans, anything worth remembering..."
                  multiline
                />
              </ScrollView>

              <View style={formStyles.footer}>
                <GradientButton
                  title={isEditing ? 'Save Changes' : 'Save Trip'}
                  onPress={handleSave}
                  disabled={!canSave}
                  style={styles.saveBtn}
                  textStyle={styles.saveBtnText}
                />
              </View>
            </>
          )}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    dateRow: { flexDirection: 'row', gap: spacing.md },
    dateCol: { flex: 1 },
    // The calendar can't produce a malformed date, so the only date error left
    // is the two of them being the wrong way round.
    dateError: { color: colors.danger, fontSize: 11, marginTop: -4, marginBottom: spacing.md, fontWeight: '500' },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    stopsHint: { fontSize: 11, color: colors.textMuted, marginTop: -4, marginBottom: spacing.sm },
    placeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.glassLight,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      marginBottom: spacing.xs,
    },
    placeOrder: { gap: 4 },
    orderArrow: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
    orderArrowOff: { color: colors.textMuted, opacity: 0.3 },
    placeInfo: { flex: 1, minWidth: 0 },
    placeLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    placeLabelIcon: { fontSize: 14 },
    placeFlag: { width: 14, height: 14, borderRadius: 7 },
    placeLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', flexShrink: 1 },
    placeBadgeIcon: { fontSize: 12 },
    placeMeta: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
    // Square off the bottom so the row reads as joined to its open panel.
    placeRowExpanded: {
      marginBottom: 0,
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
      borderBottomWidth: 0,
    },
    placeDetails: {
      backgroundColor: colors.glassLight,
      borderWidth: 1,
      borderTopWidth: 0,
      borderColor: colors.glassBorder,
      borderBottomLeftRadius: radius.md,
      borderBottomRightRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      paddingBottom: spacing.xs,
      marginBottom: spacing.xs,
    },
    placeDetailsMore: {
      paddingVertical: spacing.md,
      alignItems: 'center',
      minHeight: 44,
      justifyContent: 'center',
    },
    placeDetailsMoreText: { color: colors.contacts, fontSize: 12, fontWeight: '600' },
    removeBtn: { color: colors.textMuted, fontSize: 16, padding: spacing.xs },
    addPlaceBtn: {
      borderWidth: 1,
      borderColor: colors.contacts + '88',
      backgroundColor: colors.contactsTint,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
      marginTop: spacing.xs,
    },
    addPlaceBtnText: { color: colors.contacts, fontSize: 13, fontWeight: '600' },
    suggestionWrap: { marginBottom: spacing.md, marginTop: -4 },
    suggestionLabel: { fontSize: 11, fontWeight: '600', color: colors.textMuted, marginBottom: 6 },
    suggestionChip: {
      backgroundColor: colors.glassLight,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
      minHeight: 36,
      justifyContent: 'center',
    },
    suggestionChipText: { color: colors.textSecondary, fontSize: 11 },
    transportChip: {
      backgroundColor: colors.glassLight,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
      minHeight: 40,
      justifyContent: 'center',
    },
    transportChipActive: {
      backgroundColor: colors.routeTint,
      borderColor: colors.route,
    },
    transportChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '500' },
    personChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.glassLight,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
      minHeight: 40,
    },
    personChipAvatar: { width: 18, height: 18, borderRadius: 9 },
    personChipActive: {
      backgroundColor: colors.contactsTint,
      borderColor: colors.contacts,
    },
    personChipText: { color: colors.textSecondary, fontSize: 12 },
    personChipTextActive: { color: colors.contacts, fontWeight: '600' },
    noPeople: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
    dayRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      backgroundColor: colors.glassLight,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      marginBottom: spacing.xs,
    },
    dayDate: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.route,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 2,
    },
    dayNotes: { fontSize: 13, color: colors.textPrimary, lineHeight: 18 },
    addDayBtn: {
      borderWidth: 1,
      borderColor: colors.route + '88',
      backgroundColor: colors.routeTint,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
      marginBottom: spacing.lg,
    },
    addDayBtnDisabled: { opacity: 0.4 },
    addDayBtnText: { color: colors.route, fontSize: 13, fontWeight: '600' },
    saveBtn: { minHeight: 44, justifyContent: 'center' },
    saveBtnText: { fontSize: 15, fontWeight: '600' },
  });
}
