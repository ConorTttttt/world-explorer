import { useMemo } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, ScrollView, TouchableOpacity, Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Trip } from '../../shared/types';
import { getTripPhotos } from '../../shared/utils/tripStats';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { SheetHeader, useFormStyles } from './formControls';

interface CoverPickerSheetProps {
  trip: Trip;
  /** Pass null to unpin and go back to a rotating favourite. */
  onSelect: (uri: string | null) => void;
  onClose: () => void;
}

/**
 * Picks which of a trip's journal photos leads its card. Reached by long-pressing
 * the card, so every photo in the trip is offered in one place rather than having
 * to find the right stop first.
 */
export function CoverPickerSheet({ trip, onSelect, onClose }: CoverPickerSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const photos = useMemo(() => getTripPhotos(trip), [trip]);
  const pinned = trip.coverPhotoUri;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title="Cover Photo" onClose={onClose} />

          {photos.length === 0 ? (
            <Text style={styles.empty}>
              No photos on this trip yet. Add some to a stop's journal and they'll
              show up here.
            </Text>
          ) : (
            <ScrollView contentContainerStyle={styles.content}>
              <TouchableOpacity
                style={[styles.randomRow, !pinned && styles.randomRowActive]}
                onPress={() => onSelect(null)}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Text style={styles.randomIcon}>🎲</Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.randomTitle}>Surprise me</Text>
                  <Text style={styles.randomMeta}>
                    A different favourite each time the app loads
                  </Text>
                </View>
                {!pinned && <Text style={styles.check}>✓</Text>}
              </TouchableOpacity>

              <Text style={styles.sectionLabel}>
                {photos.length} photo{photos.length === 1 ? '' : 's'} on this trip
              </Text>

              <View style={styles.grid}>
                {photos.map((uri, i) => {
                  const selected = pinned === uri;
                  return (
                    <TouchableOpacity
                      key={`${uri}-${i}`}
                      style={[styles.thumbWrap, selected && styles.thumbWrapActive]}
                      onPress={() => onSelect(uri)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`Set photo ${i + 1} as the cover`}
                    >
                      <Image source={{ uri }} style={styles.thumb} resizeMode="cover" />
                      {selected && (
                        <View style={styles.thumbCheck}>
                          <Text style={styles.thumbCheckText}>✓</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
          )}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    content: { padding: spacing.xl, paddingTop: spacing.lg },
    empty: {
      fontFamily: fonts.body,
      fontSize: 13,
      color: colors.textMuted,
      lineHeight: 20,
      padding: spacing.xl,
    },
    randomRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    randomRowActive: { borderColor: colors.contacts + '88' },
    randomIcon: { fontSize: 18 },
    randomTitle: {
      fontFamily: fonts.headingMedium,
      fontSize: 14,
      color: colors.textPrimary,
    },
    randomMeta: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 1 },
    check: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.contacts },
    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginTop: spacing.xl,
      marginBottom: spacing.sm,
    },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    thumbWrap: {
      width: 96,
      height: 96,
      borderRadius: radius.md,
      overflow: 'hidden',
      borderWidth: 2,
      borderColor: 'transparent',
    },
    thumbWrapActive: { borderColor: colors.contacts },
    thumb: { width: '100%', height: '100%' },
    thumbCheck: {
      position: 'absolute',
      right: 4,
      bottom: 4,
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: colors.contacts,
      alignItems: 'center',
      justifyContent: 'center',
    },
    thumbCheckText: { color: '#fff', fontSize: 12, fontFamily: fonts.bodyBold },
  });
}
