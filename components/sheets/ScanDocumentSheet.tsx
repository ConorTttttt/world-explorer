import { useCallback, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert,
} from 'react-native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { PdfExtractor, PdfExtractorHandle } from '../pdf/PdfExtractor';
import { useTheme } from '../../hooks/useTheme';
import { useModelProjector, useModelWeights } from '../../hooks/useLlamaModel';
import { llmAvailable } from '../../shared/llm/llamaRuntime';
import { ScanProgress, scanDocument } from '../../shared/llm/scanDocument';
import { ScanKind } from '../../shared/utils/documentExtraction';
import {
  BOOKING_IMPORT_TEMP_KEY, FLIGHT_IMPORT_TEMP_KEY,
} from '../../shared/utils/bookingImport';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';
import { GorhomSheet, GorhomSheetHeader } from './GorhomSheet';

interface ScanDocumentSheetProps {
  /**
   * Opened from a trip, so that trip is where the booking lands. Undefined
   * from the trips list, where the review screen asks which trip instead.
   */
  preSelectedTripId?: string;
  /**
   * Switches to the paste-an-email flow. The two are the same job — getting a
   * booking in — so they share one entry point rather than competing for a
   * slot in the trip header.
   */
  onPasteInstead: () => void;
  onClose: () => void;
}

const KINDS: { kind: ScanKind; label: string; icon: string }[] = [
  { kind: 'accommodation', label: 'Hotel', icon: '🏨' },
  { kind: 'flight', label: 'Flight', icon: '✈️' },
];

/**
 * What each stage is called on screen.
 *
 * The model load is named as the slow one, because it is — several seconds of
 * reading three gigabytes off storage, every scan, since the context is
 * deliberately not kept between them.
 */
const PROGRESS_LABELS: Record<ScanProgress, string> = {
  'reading-document': 'Reading the document…',
  'loading-model': 'Loading the model… (this is the slow part)',
  'loading-vision': 'Loading the vision projector…',
  extracting: 'Preparing the page…',
  understanding: 'Reading the booking…',
};

/**
 * Scans a booking document with the on-device model.
 *
 * Everything except the model call works without a native build, so this sheet
 * is honest about which piece is missing rather than hiding the whole feature:
 * no llama.cpp in the build, or no weights imported, each say so and point at
 * the fix.
 *
 * The result goes through the same handover key and the same review screen as
 * a pasted confirmation email. Nothing here writes to a trip or the vault —
 * a document read by a model is a suggestion, and the review screen is still
 * where a person agrees to it.
 */
export function ScanDocumentSheet({
  preSelectedTripId, onPasteInstead, onClose,
}: ScanDocumentSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();

  const pdfRef = useRef<PdfExtractorHandle | null>(null);

  const [weights] = useModelWeights();
  const [projector] = useModelProjector();

  const [kind, setKind] = useState<ScanKind>('accommodation');
  const [progress, setProgress] = useState<ScanProgress | null>(null);

  const blocker = !llmAvailable
    ? 'This build of the app does not include llama.cpp yet, so the model cannot run. Everything else here is ready for it.'
    : !weights
      ? 'No model is set up. Add one under Settings → On-device Model.'
      : null;

  const busy = progress !== null;

  const run = useCallback(
    async (uri: string, isPdf: boolean) => {
      if (!weights) return;

      setProgress('reading-document');

      try {
        const outcome = await scanDocument(
          { kind, uri, isPdf },
          {
            weightsPath: weights.path,
            projectorPath: projector?.path ?? null,
            extractPdf: async target => {
              const handle = pdfRef.current;
              if (!handle) {
                return { kind: 'error', message: 'The PDF reader is not ready yet.' };
              }
              return handle.extract(target);
            },
            onProgress: setProgress,
          }
        );

        if (outcome.status === 'failed') {
          Alert.alert('Could not read that document', outcome.message);
          return;
        }

        const isFlight = outcome.status === 'flight';
        await AsyncStorage.setItem(
          isFlight ? FLIGHT_IMPORT_TEMP_KEY : BOOKING_IMPORT_TEMP_KEY,
          JSON.stringify(outcome.value)
        );

        onClose();
        router.push({
          pathname: isFlight ? '/trip/flight-review' : '/trip/booking-review',
          params: preSelectedTripId ? { preSelectedTripId } : {},
        });
      } catch (err) {
        console.error(err);
        Alert.alert('Could not read that document', 'Something went wrong. Please try again.');
      } finally {
        setProgress(null);
      }
    },
    [kind, onClose, preSelectedTripId, projector, router, weights]
  );

  const takePhoto = useCallback(async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Camera permission needed', 'Allow camera access to photograph a booking.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({ quality: 0.8 });
    if (result.canceled || result.assets.length === 0) return;
    await run(result.assets[0].uri, false);
  }, [run]);

  const choosePhoto = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Photos permission needed', 'Allow photo access to pick a booking.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
    });
    if (result.canceled || result.assets.length === 0) return;
    await run(result.assets[0].uri, false);
  }, [run]);

  const choosePdf = useCallback(async () => {
    const picked = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets?.length) return;
    await run(picked.assets[0].uri, true);
  }, [run]);

  const guard = useCallback(
    (action: () => Promise<void>) => () => {
      action().catch(err => {
        console.error(err);
        setProgress(null);
        Alert.alert('Something went wrong', 'Please try again.');
      });
    },
    []
  );

  return (
    <GorhomSheet snapPoints={['62%']} onClose={onClose}>
      <GorhomSheetHeader title="Scan a Booking" onClose={onClose} />

      <BottomSheetScrollView contentContainerStyle={styles.content}>
        {blocker ? (
          <>
            <View style={styles.blocker}>
              <Text style={styles.blockerText}>{blocker}</Text>
            </View>
            <TouchableOpacity
              style={styles.pasteLink}
              onPress={onPasteInstead}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Paste a confirmation email instead"
            >
              <Text style={styles.pasteLinkText}>Paste a confirmation email instead</Text>
            </TouchableOpacity>
          </>
        ) : busy ? (
          <View style={styles.busy}>
            <ActivityIndicator color={colors.contacts} size="large" />
            <Text style={styles.busyText}>{PROGRESS_LABELS[progress]}</Text>
            <Text style={styles.busyHint}>
              This runs entirely on the phone. Nothing is uploaded.
            </Text>
          </View>
        ) : (
          <>
            <Text style={styles.instructions}>
              Photograph a confirmation, or pick a PDF. The model reads it here on the
              phone — nothing leaves the device.
            </Text>

            <Text style={styles.sectionLabel}>What is it?</Text>
            <View style={styles.chipRow}>
              {KINDS.map(({ kind: value, label, icon }) => {
                const active = kind === value;
                return (
                  <TouchableOpacity
                    key={value}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setKind(value)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${label}${active ? ', selected' : ''}`}
                  >
                    <Text style={styles.chipIcon}>{icon}</Text>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={guard(takePhoto)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Take a photo of the booking"
            >
              <LinearGradient
                colors={[colors.contacts, colors.route]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.primaryBtnFill}
              >
                <Text style={styles.primaryBtnText}>📷  Take a photo</Text>
              </LinearGradient>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={guard(choosePhoto)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Choose a photo of the booking"
            >
              <Text style={styles.secondaryBtnText}>🖼️  Choose a photo</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={guard(choosePdf)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Choose a PDF booking"
            >
              <Text style={styles.secondaryBtnText}>📄  Choose a PDF</Text>
            </TouchableOpacity>

            {!projector && (
              <Text style={styles.note}>
                No vision projector is set up, so photos cannot be read yet — PDFs with
                selectable text will still work. Add one under Settings → On-device Model.
              </Text>
            )}

            <TouchableOpacity
              style={styles.pasteLink}
              onPress={onPasteInstead}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Paste a confirmation email instead"
            >
              <Text style={styles.pasteLinkText}>Paste a confirmation email instead</Text>
            </TouchableOpacity>
          </>
        )}
      </BottomSheetScrollView>

      {/* Hidden, and only ever used for PDFs. Mounted alongside the sheet so
          the WebView has finished loading pdf.js before anything is picked. */}
      <PdfExtractor ref={pdfRef} />
    </GorhomSheet>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: 60 },

    instructions: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      marginBottom: spacing.lg,
    },

    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.sm,
    },
    chipRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.xl },
    chip: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      minHeight: 44,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.full,
    },
    chipActive: { backgroundColor: colors.contactsTint, borderColor: colors.contacts },
    chipIcon: { fontSize: 15 },
    chipText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textSecondary },
    chipTextActive: { color: colors.contacts, fontWeight: '600' },

    primaryBtn: { borderRadius: radius.full, overflow: 'hidden', marginBottom: spacing.md },
    primaryBtnFill: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
    // Always the dark theme's near-white: this label sits on the gradient in
    // both themes, where the light theme's near-black would be lost.
    primaryBtnText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 15,
      color: darkColors.textPrimary,
      fontWeight: '600',
    },

    secondaryBtn: {
      minHeight: 50,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      marginBottom: spacing.md,
    },
    secondaryBtnText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary },

    blocker: {
      backgroundColor: colors.wantTint,
      borderRadius: radius.md,
      padding: spacing.lg,
    },
    blockerText: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textPrimary,
    },

    busy: { alignItems: 'center', paddingVertical: 48, gap: spacing.md },
    busyText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 14,
      color: colors.textPrimary,
      textAlign: 'center',
    },
    busyHint: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textMuted,
      textAlign: 'center',
    },

    pasteLink: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: spacing.md },
    pasteLinkText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.contacts },

    note: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textMuted,
      marginTop: spacing.sm,
    },
  });
}
