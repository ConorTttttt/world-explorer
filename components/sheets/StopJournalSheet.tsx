import { useMemo } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, ScrollView,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TripPlace } from '../../shared/types';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, spacing } from '../../theme';
import { GradientButton } from '../ui/GradientButton';
import { PhotoGallery } from '../ui/PhotoGallery';
import { Field, SheetHeader, useFormStyles } from './formControls';

interface StopJournalSheetProps {
  place: TripPlace;
  /**
   * Applied straight away rather than on a Save press. Removing a photo deletes
   * the file from disk immediately, so a Cancel button couldn't put it back —
   * better to have no Cancel than one that silently fails to undo.
   */
  onChange: (patch: Partial<TripPlace>) => void;
  onClose: () => void;
}

/** Editor for one stop's journal and photos, opened from the trip timeline. */
export function StopJournalSheet({ place, onChange, onClose }: StopJournalSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <KeyboardAvoidingView
        style={formStyles.sheetWrap}
        pointerEvents="box-none"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title={place.label} onClose={onClose} />

          <ScrollView
            style={formStyles.body}
            contentContainerStyle={formStyles.bodyContent}
            keyboardShouldPersistTaps="handled"
          >
            <Field
              label="Journal title"
              value={place.journalTitle ?? ''}
              onChangeText={t => onChange({ journalTitle: t })}
              placeholder={`e.g. Three days in ${place.label}`}
            />
            <Field
              label="Journal entry"
              value={place.journalEntry ?? ''}
              onChangeText={t => onChange({ journalEntry: t })}
              placeholder="What happened here, what it felt like..."
              autoCapitalize="sentences"
              multiline
            />

            <Text style={formStyles.sectionLabel}>Photos</Text>
            <PhotoGallery
              photos={place.photos ?? []}
              onChange={photos => onChange({ photos })}
            />

            <View style={styles.spacer} />

            <Field
              label="Photo album link"
              value={place.photoAlbumUrl ?? ''}
              onChangeText={t => onChange({ photoAlbumUrl: t })}
              placeholder="https://photos.app.goo.gl/..."
              autoCapitalize="none"
            />
          </ScrollView>

          <View style={formStyles.footer}>
            <GradientButton
              title="Done"
              onPress={onClose}
              style={styles.doneBtn}
              textStyle={styles.doneBtnText}
            />
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles(_colors: ColorTokens) {
  return StyleSheet.create({
    spacer: { height: spacing.lg },
    doneBtn: { paddingVertical: 13 },
    doneBtnText: { fontSize: 15 },
  });
}
