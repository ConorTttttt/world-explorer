import { useMemo } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, ScrollView, TouchableOpacity, Alert, Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Person, Trip } from '../../shared/types';
import { getTransportMeta } from '../../shared/utils/transport';
import {
  TRIP_STATUS_LABELS, getTripStatus, tripStatusPalette,
} from '../../shared/utils/tripStatus';
import { getFlagUrlForCountryCode } from '../../shared/utils/flags';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, radius, spacing } from '../../theme';
import { GradientButton } from '../ui/GradientButton';
import { PhotoGallery } from '../ui/PhotoGallery';
import { useFormStyles } from './formControls';

interface TripDetailSheetProps {
  trip: Trip;
  people: Person[];
  onEdit: () => void;
  onDelete: () => void;
  onViewOnMap: () => void;
  /** Opens the full-screen day-by-day timeline for this trip. */
  onViewTimeline: () => void;
  /** Opens this companion's contact over on the Contacts tab. */
  onSelectPerson: (personId: string) => void;
  onClose: () => void;
}

function formatDate(d: string): string {
  const date = new Date(d + 'T00:00:00');
  if (Number.isNaN(date.getTime())) return d;
  return date.toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric',
  });
}

function formatDateRange(start: string, end: string): string {
  if (!start && !end) return 'No dates set';
  if (start && end) return `${formatDate(start)} — ${formatDate(end)}`;
  return formatDate(start || end);
}

/**
 * Full view of a saved trip. The list card shows at most four stops and no
 * notes — this is where the whole itinerary, in travel order, actually surfaces.
 */
export function TripDetailSheet({
  trip,
  people,
  onEdit,
  onDelete,
  onViewOnMap,
  onViewTimeline,
  onSelectPerson,
  onClose,
}: TripDetailSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const companions = people.filter(p => trip.personIds.includes(p.id));
  // Same source as the trips list, so a manual override shows consistently in
  // both places rather than the sheet re-deriving from the dates on its own.
  const status = getTripStatus(trip);
  const statusPalette = tripStatusPalette(status, colors);

  // Only stops with real coordinates can be drawn; a trip of zero such stops
  // would fly the camera to nowhere.
  const mappable = trip.places.filter(
    p => Number.isFinite(p.lat) && Number.isFinite(p.lng)
  );

  // Deleting is irreversible and there's no undo, so it always asks first.
  const confirmDelete = () => {
    Alert.alert(
      `Delete ${trip.name}?`,
      companions.length > 0
        ? `This trip will be removed permanently. The ${companions.length} contact${companions.length === 1 ? '' : 's'} on it won't be deleted.`
        : 'This trip will be removed permanently.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: onDelete },
      ]
    );
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <View style={styles.hero}>
            <View style={styles.heroText}>
              <Text style={styles.name} numberOfLines={2}>{trip.name}</Text>
              <Text style={styles.heroMeta}>
                {formatDateRange(trip.startDate, trip.endDate)}
              </Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                { backgroundColor: statusPalette.bg, borderColor: statusPalette.fg + '66' },
              ]}
            >
              <Text style={[styles.statusBadgeText, { color: statusPalette.fg }]}>
                {TRIP_STATUS_LABELS[status]}
              </Text>
            </View>
            <TouchableOpacity style={formStyles.closeBtn} onPress={onClose}>
              <Text style={formStyles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>
                Itinerary · {trip.places.length} stop{trip.places.length === 1 ? '' : 's'}
              </Text>

              {trip.places.length === 0 ? (
                <Text style={styles.emptyBody}>
                  No stops yet. Tap Edit to add where this trip went.
                </Text>
              ) : (
                trip.places.map((place, i) => {
                  const transport = place.transportMode
                    ? getTransportMeta(place.transportMode)
                    : null;
                  const flagUrl = place.type === 'country'
                    ? getFlagUrlForCountryCode(place.countryCode, 'w40')
                    : null;
                  // A stop's own tag list wins when set, so a companion who
                  // only joined for this one city shows up correctly here.
                  const stopCompanions = place.personIds
                    ? people.filter(p => place.personIds!.includes(p.id))
                    : companions;
                  return (
                    <View key={`${place.label}-${i}`}>
                      {/* The hop into this stop, drawn between the two rows. */}
                      {i > 0 && (
                        <View style={styles.hop}>
                          <View style={styles.hopLine} />
                          <Text style={styles.hopText}>
                            {transport ? `${transport.icon} ${transport.label}` : '↓'}
                          </Text>
                        </View>
                      )}
                      <View style={styles.stopRow}>
                        <View style={styles.stopIndex}>
                          <Text style={styles.stopIndexText}>{i + 1}</Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <View style={styles.stopLabelRow}>
                            {flagUrl ? (
                              <Image
                                source={{ uri: flagUrl }}
                                style={styles.stopFlag}
                                accessibilityLabel={place.countryName}
                              />
                            ) : (
                              <Text style={styles.stopLabelIcon}>
                                {place.type === 'country' ? '🌍' : '📍'}
                              </Text>
                            )}
                            <Text style={styles.stopLabel} numberOfLines={1}>
                              {place.label}
                            </Text>
                          </View>
                          <Text style={styles.stopMeta} numberOfLines={1}>
                            {[
                              place.type === 'city' ? place.countryName : null,
                              place.date ? formatDate(place.date) : null,
                            ]
                              .filter(Boolean)
                              .join(' · ') || 'No date set'}
                          </Text>
                          {!!place.notes && (
                            <Text style={styles.stopNotes}>{place.notes}</Text>
                          )}
                          {!!place.photos?.length && (
                            <View style={styles.stopPhotos}>
                              <PhotoGallery photos={place.photos} readOnly thumbSize={56} />
                            </View>
                          )}
                          {stopCompanions.length > 0 && (
                            <Text style={styles.stopCompanions}>
                              With {stopCompanions.map(p => p.name).join(', ')}
                            </Text>
                          )}
                          {!!place.days?.length && (
                            <View style={styles.dayList}>
                              {place.days.map(d => (
                                <View key={d.id} style={styles.dayEntry}>
                                  {!!d.date && (
                                    <Text style={styles.dayEntryDate}>{formatDate(d.date)}</Text>
                                  )}
                                  <Text style={styles.dayEntryNotes}>{d.notes}</Text>
                                </View>
                              ))}
                            </View>
                          )}
                        </View>
                      </View>
                    </View>
                  );
                })
              )}
            </View>

            {companions.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>Who came along · {companions.length}</Text>
                <View style={styles.chipRow}>
                  {companions.map(person => (
                    <TouchableOpacity
                      key={person.id}
                      style={styles.chip}
                      onPress={() => onSelectPerson(person.id)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${person.name}'s contact`}
                    >
                      {person.photoUri ? (
                        <Image source={{ uri: person.photoUri }} style={styles.chipAvatar} />
                      ) : null}
                      <Text style={styles.chipText}>
                        {person.photoUri ? person.name : `${person.emoji} ${person.name}`}
                      </Text>
                      <Text style={styles.chipChevron}>›</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            {!!trip.notes && (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>Notes</Text>
                <Text style={styles.notes}>{trip.notes}</Text>
              </View>
            )}

            <TouchableOpacity
              style={[styles.mapBtn, mappable.length === 0 && styles.mapBtnDisabled]}
              onPress={onViewOnMap}
              disabled={mappable.length === 0}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`View ${trip.name} on the map`}
            >
              <Text style={styles.mapBtnText}>
                {mappable.length === 0 ? '🌍 Add a stop to map this trip' : '🌍 View on map'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.timelineBtn}
              onPress={onViewTimeline}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`View ${trip.name} day by day`}
            >
              <Text style={styles.timelineBtnText}>📖 View day-by-day journal</Text>
            </TouchableOpacity>
          </ScrollView>

          <View style={[formStyles.footer, styles.actions]}>
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={confirmDelete}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${trip.name}`}
            >
              <Text style={styles.deleteBtnText}>Delete</Text>
            </TouchableOpacity>
            {/* GradientButton applies `style` to its inner gradient, so the
                flex has to live on a wrapper to size the touchable itself. */}
            <View style={styles.editBtnWrap}>
              <GradientButton
                title="Edit"
                onPress={onEdit}
                style={styles.editBtn}
                textStyle={styles.editBtnText}
              />
            </View>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    hero: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.lg,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    heroText: { flex: 1, minWidth: 0 },
    name: { fontSize: 19, fontWeight: '700', color: colors.textPrimary },
    heroMeta: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
    // Background and border colour come from the status palette at render time.
    statusBadge: {
      borderWidth: 0.5,
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    statusBadgeText: { fontSize: 10, fontWeight: '600' },
    // flexShrink so a long itinerary scrolls inside the sheet instead of
    // pushing it past the top of the screen.
    body: { flexShrink: 1 },
    bodyContent: { padding: spacing.xl, paddingTop: spacing.lg },
    section: { marginBottom: spacing.xl },
    sectionLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.sm,
    },
    stopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    stopIndex: {
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts + '55',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
      marginTop: 1,
    },
    stopIndexText: { color: colors.contacts, fontSize: 11, fontWeight: '700' },
    stopLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    stopLabelIcon: { fontSize: 14 },
    stopFlag: { width: 14, height: 14, borderRadius: 7 },
    stopLabel: { fontSize: 14, fontWeight: '600', color: colors.textPrimary, flexShrink: 1 },
    stopMeta: { fontSize: 11, color: colors.textMuted, marginTop: 1 },
    stopNotes: { fontSize: 12, color: colors.textSecondary, marginTop: 4, lineHeight: 17 },
    stopPhotos: { marginTop: 6 },
    stopCompanions: { fontSize: 11, color: colors.contacts, marginTop: 4 },
    dayList: { marginTop: 6, gap: 5 },
    dayEntry: {
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.sm,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    dayEntryDate: {
      fontSize: 10,
      fontWeight: '700',
      color: colors.route,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
      marginBottom: 2,
    },
    dayEntryNotes: { fontSize: 12, color: colors.textSecondary, lineHeight: 17 },
    hop: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 10, paddingVertical: 4 },
    hopLine: { width: 1, height: 16, backgroundColor: colors.hairline },
    hopText: { fontSize: 11, color: colors.textMuted },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts + '44',
      borderRadius: radius.full,
      paddingLeft: 9,
      paddingRight: 6,
      paddingVertical: 4,
    },
    chipText: { color: colors.contacts, fontSize: 11, fontWeight: '500' },
    chipAvatar: { width: 16, height: 16, borderRadius: 8 },
    chipChevron: { color: colors.contacts, fontSize: 13, opacity: 0.7 },
    notes: {
      fontSize: 13,
      color: colors.textSecondary,
      lineHeight: 20,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      padding: spacing.md,
    },
    emptyBody: { fontSize: 13, color: colors.textMuted, lineHeight: 20 },
    mapBtn: {
      borderWidth: 0.5,
      borderColor: colors.route + '66',
      backgroundColor: colors.routeTint,
      borderRadius: radius.md,
      paddingVertical: 12,
      alignItems: 'center',
    },
    mapBtnDisabled: { opacity: 0.4 },
    mapBtnText: { color: colors.route, fontSize: 14, fontWeight: '600' },
    timelineBtn: {
      marginTop: 10,
      borderWidth: 0.5,
      borderColor: colors.contacts + '66',
      backgroundColor: colors.contactsTint,
      borderRadius: radius.md,
      paddingVertical: 12,
      alignItems: 'center',
    },
    timelineBtnText: { color: colors.contacts, fontSize: 14, fontWeight: '600' },
    actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    deleteBtn: {
      paddingHorizontal: 18,
      paddingVertical: 13,
      borderRadius: radius.full,
      borderWidth: 0.5,
      borderColor: colors.danger + '66',
      backgroundColor: colors.danger + '18',
    },
    deleteBtnText: { color: colors.danger, fontSize: 15, fontWeight: '600' },
    // Grows to fill whatever the delete button leaves, keeping Edit the
    // primary action without hardcoding either width.
    editBtnWrap: { flex: 1 },
    editBtn: { paddingVertical: 13 },
    editBtnText: { fontSize: 15 },
  });
}
