import { useMemo } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, ScrollView, TouchableOpacity, Alert, Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TravelAvatar, isTravelAvatarId } from '../ui/TravelAvatar';
import { Person, Trip } from '../../shared/types';
import {
  BIRTHDAY_SOON_DAYS, daysUntilBirthday, formatBirthday, formatBirthdayCountdown,
} from '../../shared/utils/birthdays';
import { getSharedPlacesWithPerson, groupSharedPlacesByCountry } from '../../shared/utils/people';
import { getFlagUrlForCountryName } from '../../shared/utils/flags';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, radius, spacing } from '../../theme';
import { GradientButton } from '../ui/GradientButton';
import { SharedCountries } from '../ui/SharedCountries';
import { useFormStyles } from './formControls';

interface ContactDetailSheetProps {
  person: Person;
  trips: Trip[];
  onEdit: () => void;
  onDelete: () => void;
  /** Opens the trip you took together, over on the Trips tab. */
  onSelectTrip: (tripId: string) => void;
  onClose: () => void;
}

function DetailRow({ label, value, flagUrl, styles }: {
  label: string;
  value: string;
  /** Shown against the value; only the places that are a country have one. */
  flagUrl?: string | null;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <View style={styles.detailValueWrap}>
        {!!flagUrl && <Image source={{ uri: flagUrl }} style={styles.detailFlag} />}
        <Text style={styles.detailValue}>{value}</Text>
      </View>
    </View>
  );
}

function formatAdded(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/**
 * Full view of a saved contact. The card in the list is necessarily terse —
 * this is where notes and the complete shared-travel list actually surface.
 */
export function ContactDetailSheet({
  person,
  trips,
  onEdit,
  onDelete,
  onSelectTrip,
  onClose,
}: ContactDetailSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const sharedCountries = groupSharedPlacesByCountry(
    getSharedPlacesWithPerson(person.id, trips)
  );
  const sharedTrips = trips.filter(t => t.personIds.includes(person.id));

  // Deleting is irreversible and there's no undo, so it always asks first.
  const confirmDelete = () => {
    const inTrips = sharedTrips.length > 0
      ? ` They're listed on ${sharedTrips.length} trip${sharedTrips.length === 1 ? '' : 's'}, which won't be deleted.`
      : '';

    Alert.alert(
      `Delete ${person.name}?`,
      `This contact will be removed permanently.${inTrips}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: onDelete },
      ]
    );
  };

  const metPlace = [person.city, person.countryName].filter(Boolean).join(', ');
  const livesPlace = [person.livesInCity, person.livesInCountry].filter(Boolean).join(', ');
  const livesFlagUrl = getFlagUrlForCountryName(person.livesInCountry, 'w40');
  const added = formatAdded(person.createdAt);

  /** "14 March" — a birthday is a day and a month, with no year to show. */
  const birthdayText = useMemo(
    () => formatBirthday(person.birthday),
    [person.birthday]
  );

  const birthdayDays = useMemo(
    () => daysUntilBirthday(person.birthday),
    [person.birthday]
  );

  const hasDetails = !!(person.nationality || birthdayText || metPlace || livesPlace);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <View style={styles.hero}>
            <View style={styles.avatar}>
              {person.photoUri ? (
                <Image source={{ uri: person.photoUri }} style={styles.avatarImage} />
              ) : isTravelAvatarId(person.avatarId) ? (
                <TravelAvatar variant={person.avatarId} size={52} />
              ) : (
                <Text style={styles.avatarEmoji}>{person.emoji}</Text>
              )}
            </View>
            <View style={styles.heroText}>
              <Text style={styles.name} numberOfLines={2}>{person.name}</Text>
              {!!person.nationality && (
                <Text style={styles.heroMeta} numberOfLines={1}>{person.nationality}</Text>
              )}
              {/* Only while it's near — a birthday eight months off is a detail,
                  not news, and it has its row below either way. */}
              {birthdayDays !== null && birthdayDays <= BIRTHDAY_SOON_DAYS && (
                <View style={styles.heroBirthday}>
                  {/* The cake sits in its own Text: emoji carry taller metrics
                      than the label, and inline they drag the line's height
                      around and clip against the row above. */}
                  <Text style={styles.heroBirthdayEmoji}>🎂</Text>
                  <Text style={styles.heroBirthdayText} numberOfLines={1}>
                    {formatBirthdayCountdown(birthdayDays)}
                  </Text>
                </View>
              )}
            </View>
            <TouchableOpacity style={formStyles.closeBtn} onPress={onClose}>
              <Text style={formStyles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            {hasDetails && (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>Details</Text>
                {!!person.nationality && (
                  <DetailRow label="Nationality" value={person.nationality} styles={styles} />
                )}
                {!!birthdayText && (
                  <DetailRow label="Birthday" value={birthdayText} styles={styles} />
                )}
                {!!metPlace && <DetailRow label="Met in" value={metPlace} styles={styles} />}
                {!!livesPlace && (
                  <DetailRow
                    label="Lives in"
                    value={livesPlace}
                    flagUrl={livesFlagUrl}
                    styles={styles}
                  />
                )}
              </View>
            )}

            {!!person.notes && (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>Notes</Text>
                <Text style={styles.notes}>{person.notes}</Text>
              </View>
            )}

            {sharedCountries.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>
                  Traveled Together · {sharedCountries.length}
                </Text>
                <SharedCountries countries={sharedCountries} />
              </View>
            )}

            {sharedTrips.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>Trips · {sharedTrips.length}</Text>
                {sharedTrips.map(trip => (
                  <TouchableOpacity
                    key={trip.id}
                    style={styles.tripRow}
                    onPress={() => onSelectTrip(trip.id)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Open trip ${trip.name}`}
                  >
                    <Text style={styles.tripName} numberOfLines={1}>{trip.name}</Text>
                    {!!trip.startDate && (
                      <Text style={styles.tripDate}>{trip.startDate}</Text>
                    )}
                    <Text style={styles.tripChevron}>›</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {!hasDetails && !person.notes && sharedCountries.length === 0 && (
              <Text style={styles.emptyBody}>
                Nothing else saved for {person.name} yet. Add them to a trip to
                start tracking where you traveled together.
              </Text>
            )}

            {!!added && <Text style={styles.added}>Added {added}</Text>}
          </ScrollView>

          <View style={[formStyles.footer, styles.actions]}>
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={confirmDelete}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${person.name}`}
            >
              <Text style={styles.deleteBtnText}>Delete</Text>
            </TouchableOpacity>
            <GradientButton
              title="Edit"
              onPress={onEdit}
              wrapperStyle={styles.editBtnWrap}
              style={styles.editBtn}
              textStyle={styles.editBtnText}
            />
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
    avatar: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts + '44',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
      overflow: 'hidden',
    },
    avatarImage: { width: '100%', height: '100%' },
    avatarEmoji: { fontSize: 26 },
    heroText: { flex: 1, minWidth: 0 },
    name: { fontSize: 19, fontWeight: '700', color: colors.textPrimary },
    heroMeta: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
    // alignSelf so the row is only as wide as the countdown, rather than a full
    // -width band whose emoji floats away from its label.
    heroBirthday: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 4,
      marginTop: 2,
    },
    // Explicit lineHeights on both halves, so the row is the same height
    // wherever the platform's emoji font differs from the label's.
    heroBirthdayEmoji: { fontSize: 12, lineHeight: 16 },
    heroBirthdayText: {
      flexShrink: 1,
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '600',
      color: colors.want,
    },
    // flexShrink so a long note scrolls inside the sheet instead of pushing it
    // past the top of the screen.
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
    detailRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: spacing.md,
      paddingVertical: 9,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    detailLabel: { fontSize: 13, color: colors.textMuted },
    // flexShrink on the wrapper rather than the label, so a long value wraps
    // inside the row instead of pushing the label off the left edge.
    detailValueWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 6,
      flexShrink: 1,
    },
    detailFlag: { width: 15, height: 15, borderRadius: 8, flexShrink: 0 },
    detailValue: {
      fontSize: 13,
      color: colors.textPrimary,
      fontWeight: '500',
      flexShrink: 1,
      textAlign: 'right',
    },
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
    tripRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: 9,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    tripName: { fontSize: 13, color: colors.textPrimary, flex: 1 },
    tripDate: { fontSize: 11, color: colors.textMuted },
    tripChevron: { fontSize: 16, color: colors.textMuted },
    emptyBody: {
      fontSize: 13,
      color: colors.textMuted,
      lineHeight: 20,
      marginBottom: spacing.xl,
    },
    added: {
      fontSize: 11,
      color: colors.textMuted,
      textAlign: 'center',
    },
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
