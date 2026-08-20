import { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, ScrollView, TouchableOpacity, Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { CountryStatus, Person, Trip } from '../../shared/types';
import { getCountryPhotos } from '../../shared/utils/tripStats';
import { CountryHeroImage, getCountryHeroImage, resolveCountryHeroImage } from '../../shared/utils/countryHero';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';
import { PhotoGallery } from '../ui/PhotoGallery';
import { BeenHereIcon, NotVisitedIcon, WantToGoIcon } from '../ui/CountryStatusIcons';
import { useFormStyles } from './formControls';

interface CountryDetailSheetProps {
  countryCode: string;
  countryName: string;
  flagUrl: string | null;
  status: CountryStatus;
  people: Person[];
  /** Source for the country's photos — every stop here, across every trip. */
  trips: Trip[];
  onStatusChange: (status: CountryStatus) => void;
  onClose: () => void;
}

/**
 * Opened from the Analytics trophy grid. Uses the Modal-based sheet pattern
 * from formControls (like CountryListSheet) rather than @gorhom/bottom-sheet,
 * since Analytics isn't wrapped in a BottomSheetModalProvider. Doubles as a
 * status editor and a "who do I know here" lookup, so — unlike the map's
 * CountrySheet — it stays open after a status tap instead of auto-closing.
 */
export function CountryDetailSheet({
  countryCode,
  countryName,
  flagUrl,
  status,
  people,
  trips,
  onStatusChange,
  onClose,
}: CountryDetailSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();
  const [heroImage, setHeroImage] = useState<CountryHeroImage | null>(() => getCountryHeroImage(countryCode));

  useEffect(() => {
    let isCurrent = true;
    setHeroImage(getCountryHeroImage(countryCode));
    resolveCountryHeroImage(countryCode).then(image => {
      if (isCurrent && image) setHeroImage(image);
    });
    return () => { isCurrent = false; };
  }, [countryCode]);

  const photos = useMemo(
    () => getCountryPhotos(trips, countryCode),
    [trips, countryCode]
  );
  // Named so the caption can say where they came from rather than just a count.
  const photoTripNames = useMemo(
    () => [...new Set(photos.map(p => p.tripName))],
    [photos]
  );

  const statusOptions = useMemo(
    () => [
      { value: 'visited' as const, label: 'Been here', color: colors.visited, Icon: BeenHereIcon },
      { value: 'want' as const, label: 'Want to go', color: colors.want, Icon: WantToGoIcon },
      { value: 'none' as const, label: 'Not visited', color: colors.textMuted, Icon: NotVisitedIcon },
    ],
    [colors]
  );

  // livesInCountry is stored as a name (from the same country list this
  // screen's names come from), so matching on name keeps them in sync.
  const residents = useMemo(
    () =>
      people.filter(
        p => p.livesInCountry.trim().toLowerCase() === countryName.trim().toLowerCase()
      ),
    [people, countryName]
  );

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <View style={styles.hero}>
            {heroImage && (
              <Image
                source={typeof heroImage === 'string' ? { uri: heroImage } : heroImage}
                style={styles.heroImage}
                resizeMode="cover"
                onError={() => setHeroImage(null)}
              />
            )}
            <LinearGradient
              colors={[darkColors.bg + '18', darkColors.bg + 'F2']}
              locations={[0, 1]}
              style={styles.heroOverlay}
              pointerEvents="none"
            />
            <View style={styles.flagBadge}>
              {flagUrl ? (
                <Image
                  source={{ uri: flagUrl }}
                  style={styles.flagImage}
                  accessibilityLabel={countryName}
                />
              ) : (
                <Text style={styles.flagFallback}>🌐</Text>
              )}
            </View>
            <View style={styles.heroText}>
              <Text style={styles.name} numberOfLines={2}>{countryName}</Text>
              <Text style={styles.code}>{countryCode}</Text>
            </View>
            <TouchableOpacity style={formStyles.closeBtn} onPress={onClose}>
              <Text style={formStyles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            <Text style={styles.sectionLabel}>Your Status</Text>
            <View style={styles.statusRow}>
              {statusOptions.map(opt => (
                <TouchableOpacity
                  key={opt.value}
                  style={[
                    styles.statusBtn,
                    status === opt.value && {
                      backgroundColor: opt.color + '20',
                      borderColor: opt.color,
                      borderWidth: 2,
                    },
                  ]}
                  onPress={() => {
                    if (status !== opt.value) {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                      onStatusChange(opt.value);
                    }
                  }}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: status === opt.value }}
                  accessibilityLabel={opt.label}
                >
                  <opt.Icon active={status === opt.value} color={opt.color} />
                  <Text
                    style={[
                      styles.statusLabel,
                      status === opt.value && { color: opt.color, fontFamily: fonts.bodyBold },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {photos.length > 0 && (
              <>
                <Text style={[styles.sectionLabel, styles.contactsLabel]}>
                  Photos · {photos.length}
                </Text>
                <Text style={styles.photoCaption} numberOfLines={2}>
                  From {photoTripNames.join(', ')}
                </Text>
                <PhotoGallery
                  photos={photos.map(p => p.uri)}
                  readOnly
                  thumbSize={72}
                  // Every photo from the country, not just a preview strip.
                  maxPhotos={photos.length}
                />
              </>
            )}

            <Text style={[styles.sectionLabel, styles.contactsLabel]}>
              Contacts Here{residents.length > 0 ? ` · ${residents.length}` : ''}
            </Text>
            {residents.length > 0 ? (
              residents.map(p => (
                <View key={p.id} style={styles.personRow}>
                  <View style={styles.personAvatar}>
                    {p.photoUri ? (
                      <Image source={{ uri: p.photoUri }} style={styles.personAvatarImage} />
                    ) : (
                      <Text style={styles.personAvatarEmoji}>{p.emoji}</Text>
                    )}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.personName} numberOfLines={1}>{p.name}</Text>
                    {!!p.livesInCity && (
                      <Text style={styles.personMeta} numberOfLines={1}>{p.livesInCity}</Text>
                    )}
                  </View>
                </View>
              ))
            ) : (
              <Text style={styles.emptyBody}>
                No contacts saved as living in {countryName} yet.
              </Text>
            )}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    hero: {
      minHeight: 164,
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.md,
      paddingHorizontal: spacing.xl,
      paddingTop: 52,
      paddingBottom: spacing.lg,
      overflow: 'hidden',
      backgroundColor: colors.panelSecondary,
    },
    heroImage: { ...StyleSheet.absoluteFillObject },
    heroOverlay: { ...StyleSheet.absoluteFillObject },
    flagBadge: {
      width: 48,
      height: 48,
      borderRadius: 24,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.wash,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      flexShrink: 0,
    },
    flagImage: { width: '100%', height: '100%' },
    flagFallback: { fontSize: 18 },
    heroText: { flex: 1, minWidth: 0 },
    name: { fontFamily: fonts.heading, fontSize: 19, color: darkColors.textPrimary },
    code: { fontFamily: fonts.bodyMedium, fontSize: 12, color: darkColors.textSecondary, marginTop: 2 },
    body: { flexShrink: 1 },
    bodyContent: { padding: spacing.xl, paddingTop: spacing.lg },
    sectionLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.sm,
    },
    contactsLabel: { marginTop: spacing.xl },
    photoCaption: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: -4,
      marginBottom: spacing.sm,
    },
    statusRow: { flexDirection: 'row', gap: 8 },
    statusBtn: {
      flex: 1,
      flexDirection: 'column',
      alignItems: 'center',
      gap: 4,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.sm,
      backgroundColor: colors.glassLight,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.glassBorder,
    },
    statusLabel: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textSecondary, textAlign: 'center' },
    personRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: 9,
      borderBottomWidth: 0.5,
      borderBottomColor: colors.hairline,
    },
    personAvatar: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts + '44',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    personAvatarEmoji: { fontSize: 16 },
    personAvatarImage: { width: 34, height: 34, borderRadius: 17 },
    personName: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },
    personMeta: { fontSize: 11, color: colors.textMuted, marginTop: 1 },
    emptyBody: { fontSize: 13, color: colors.textMuted, lineHeight: 19 },
  });
}
