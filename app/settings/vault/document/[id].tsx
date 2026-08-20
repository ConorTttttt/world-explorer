import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Modal,
  Linking, Animated, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import ImageViewer from 'react-native-image-zoom-viewer';
import { ScreenHeader } from '../../../../components/ui/ScreenHeader';
import { EmptyState } from '../../../../components/ui/EmptyState';
import { useVaultDocuments, useVaultSettings } from '../../../../hooks/useVault';
import { useTheme } from '../../../../hooks/useTheme';
import { VaultField } from '../../../../shared/types';
import {
  expiryColorKey, expiryInfo, isImageFile, resolveThreshold,
} from '../../../../shared/utils/vault';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../../../theme';

const MASK = '••••••••';
const TOAST_VISIBLE_MS = 1400;

type Styles = ReturnType<typeof createStyles>;

/* -------------------------------------------------------------------------- */

function FieldRow({ field, isRevealed, onToggleReveal, onCopy, styles, colors }: {
  field: VaultField;
  isRevealed: boolean;
  onToggleReveal: () => void;
  onCopy: () => void;
  styles: Styles;
  colors: ColorTokens;
}) {
  const masked = field.isSensitive && !isRevealed;

  return (
    <View style={styles.fieldRow}>
      <View style={styles.fieldText}>
        <Text style={styles.fieldLabel}>{field.label}</Text>
        <TouchableOpacity
          onPress={onCopy}
          activeOpacity={0.6}
          accessibilityRole="button"
          // Never spells out a masked value — TalkBack reads this aloud.
          accessibilityLabel={`Copy ${field.label}`}
        >
          <Text style={styles.fieldValue} numberOfLines={masked ? 1 : 4} selectable={!masked}>
            {masked ? MASK : field.value}
          </Text>
        </TouchableOpacity>
      </View>

      {field.isSensitive && (
        <TouchableOpacity
          style={[styles.eyeBtn, isRevealed && styles.eyeBtnActive]}
          onPress={onToggleReveal}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={isRevealed ? `Hide ${field.label}` : `Show ${field.label}`}
          accessibilityState={{ selected: isRevealed }}
        >
          <Text style={[styles.eyeBtnText, isRevealed && { color: colors.contacts }]}>👁</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

/* -------------------------------------------------------------------------- */

export default function VaultDocumentScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { id } = useLocalSearchParams<{ id: string }>();
  const [documents, isLoaded] = useVaultDocuments();
  const [settings] = useVaultSettings();
  const document = documents.find(d => d.id === id);

  /** Which sensitive fields are currently shown, by field id. */
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const showToast = useCallback(
    (message: string) => {
      // Re-copying while a toast is up restarts its life rather than stacking
      // a second fade-out that would cut the new one short.
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast(message);
      Animated.timing(toastOpacity, {
        toValue: 1,
        duration: 140,
        useNativeDriver: true,
      }).start();

      toastTimer.current = setTimeout(() => {
        Animated.timing(toastOpacity, {
          toValue: 0,
          duration: 240,
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished) setToast(null);
        });
      }, TOAST_VISIBLE_MS);
    },
    [toastOpacity]
  );

  const copyValue = useCallback(
    (value: string) => {
      // Toast only once the write has actually landed, so "Copied" can't claim
      // something that failed.
      Clipboard.setStringAsync(value)
        .then(() => showToast('Copied'))
        .catch(() => showToast('Could not copy'));
    },
    [showToast]
  );

  const callEmergencyNumber = useCallback(
    (number: string) => {
      // Spaces and brackets are fine for a human but not in a tel: URL.
      const dialable = number.replace(/[^\d+*#]/g, '');
      if (!dialable) return;

      Linking.openURL(`tel:${dialable}`).catch(() => {
        Alert.alert('Could not open dialler', `Call ${number} manually.`);
      });
    },
    []
  );

  const expiry = document
    ? expiryInfo(document.expiryDate, resolveThreshold(document, settings))
    : null;

  // PDFs are left out: the viewer is an image zoomer, and handing it one shows
  // a blank page. Indices into this list therefore aren't indices into
  // `document.files`, which is why the thumbnail row tracks its own.
  const imageFiles = useMemo(
    () => (document?.files ?? []).filter(isImageFile),
    [document?.files]
  );

  const imageUrls = useMemo(() => imageFiles.map(f => ({ url: f.uri })), [imageFiles]);

  /**
   * Hands a PDF to whatever the system has for opening one. There is no
   * in-app PDF viewer, and the share sheet is the one route to a real reader
   * that needs no extra dependency.
   */
  const openPdf = useCallback(async (uri: string) => {
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Cannot open PDFs', 'This device has no app registered to open them.');
        return;
      }
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
    } catch {
      Alert.alert('Could not open document', 'Something went wrong opening this file.');
    }
  }, []);

  if (!document) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title="Document" onBack={() => router.back()} />
        {/* Nothing until the first read lands, or this flashes up on the way in. */}
        {isLoaded && (
          <EmptyState
            emoji="🗂️"
            title="Document not found"
            body="It may have been deleted from another screen."
          />
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title={document.title}
        onBack={() => router.back()}
        right={
          <TouchableOpacity
            onPress={() =>
              router.push({
                pathname: '/settings/vault/document/edit',
                params: { documentId: document.id },
              })
            }
            hitSlop={8}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Edit document"
          >
            <Text style={styles.editText}>Edit</Text>
          </TouchableOpacity>
        }
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        {!!expiry && (
          <View
            style={[
              styles.expiryCard,
              { borderColor: colors[expiryColorKey(expiry.status)] },
            ]}
          >
            <Text
              style={[styles.expiryText, { color: colors[expiryColorKey(expiry.status)] }]}
            >
              {expiry.label}
            </Text>
          </View>
        )}

        {document.fields.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Details</Text>
            <View style={styles.card}>
              {document.fields.map((field, index) => (
                <View key={field.id}>
                  {index > 0 && <View style={styles.divider} />}
                  <FieldRow
                    field={field}
                    isRevealed={!!revealed[field.id]}
                    onToggleReveal={() =>
                      setRevealed(prev => ({ ...prev, [field.id]: !prev[field.id] }))
                    }
                    onCopy={() => copyValue(field.value)}
                    styles={styles}
                    colors={colors}
                  />
                </View>
              ))}
            </View>
          </View>
        )}

        {!!document.emergencyNumber && (
          <TouchableOpacity
            style={styles.phoneCard}
            onPress={() => callEmergencyNumber(document.emergencyNumber!)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Call the emergency number, ${document.emergencyNumber}`}
          >
            <Text style={styles.phoneIcon}>📞</Text>
            <View style={styles.phoneText}>
              <Text style={styles.phoneLabel}>Emergency Number</Text>
              <Text style={styles.phoneNumber} numberOfLines={1}>
                {document.emergencyNumber}
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
        )}

        {!!document.notes.trim() && (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Notes</Text>
            <View style={styles.card}>
              <Text style={styles.notesText}>{document.notes.trim()}</Text>
            </View>
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Attachments</Text>

          {document.files.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.thumbRow}
            >
              {document.files.map(file => {
                if (!isImageFile(file)) {
                  return (
                    <TouchableOpacity
                      key={file.id}
                      style={styles.pdfThumb}
                      onPress={() => openPdf(file.uri)}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel={`Open PDF ${file.filename}`}
                    >
                      <Text style={styles.pdfThumbIcon}>📄</Text>
                      <Text style={styles.pdfThumbLabel}>PDF</Text>
                    </TouchableOpacity>
                  );
                }

                // Position among the images, not among all files — the viewer
                // never sees the PDFs.
                const imageIndex = imageFiles.findIndex(f => f.id === file.id);

                return (
                  <TouchableOpacity
                    key={file.id}
                    onPress={() => setViewerIndex(imageIndex)}
                    activeOpacity={0.85}
                    accessibilityRole="imagebutton"
                    accessibilityLabel={`Open image ${imageIndex + 1} of ${imageFiles.length}`}
                  >
                    <Image source={{ uri: file.uri }} style={styles.thumb} />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.noImages}>
              <Text style={styles.noImagesText}>No files added</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* pointerEvents none so the toast never swallows a tap on what's under it */}
      {!!toast && (
        <Animated.View
          style={[styles.toast, { opacity: toastOpacity }]}
          pointerEvents="none"
          accessibilityLiveRegion="polite"
        >
          <Text style={styles.toastText}>{toast}</Text>
        </Animated.View>
      )}

      <Modal
        visible={viewerIndex !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setViewerIndex(null)}
      >
        {viewerIndex !== null && (
          <ImageViewer
            imageUrls={imageUrls}
            index={viewerIndex}
            onCancel={() => setViewerIndex(null)}
            enableSwipeDown
            onSwipeDown={() => setViewerIndex(null)}
            // These are the user's own documents in the app's own storage;
            // long-press "save to gallery" would copy a passport scan out into
            // the shared camera roll, which is the opposite of the point.
            saveToLocalByLongPress={false}
            backgroundColor={darkColors.bg}
            renderHeader={() => (
              <TouchableOpacity
                style={styles.viewerClose}
                onPress={() => setViewerIndex(null)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close image"
              >
                <Text style={styles.viewerCloseText}>✕</Text>
              </TouchableOpacity>
            )}
          />
        )}
      </Modal>
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    scroll: { padding: spacing.xl, paddingBottom: 40 },
    editText: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.contacts },

    section: { marginBottom: spacing.xl },
    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.md,
    },
    card: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.lg,
    },
    divider: { height: 0.5, backgroundColor: colors.hairline },

    expiryCard: {
      borderWidth: 0.5,
      borderRadius: radius.md,
      backgroundColor: colors.cardBg,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      marginBottom: spacing.xl,
    },
    expiryText: { fontFamily: fonts.bodyMedium, fontSize: 13 },

    fieldRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: 12,
    },
    fieldText: { flex: 1, minWidth: 0 },
    fieldLabel: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
    fieldValue: {
      fontFamily: fonts.body,
      fontSize: 14,
      color: colors.textPrimary,
      marginTop: 3,
    },
    eyeBtn: {
      width: 32,
      height: 32,
      borderRadius: radius.sm,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    eyeBtnActive: { borderColor: colors.contacts },
    // Android clips tall glyphs without an explicit lineHeight.
    eyeBtnText: { fontSize: 14, lineHeight: 18, color: colors.textSecondary },

    phoneCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.visitedTint,
      borderWidth: 0.5,
      borderColor: colors.visited,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      paddingVertical: 14,
      marginBottom: spacing.xl,
    },
    phoneIcon: { fontSize: 22, lineHeight: 28 },
    phoneText: { flex: 1, minWidth: 0 },
    phoneLabel: { fontFamily: fonts.body, fontSize: 11, color: colors.textSecondary },
    phoneNumber: {
      fontFamily: fonts.heading,
      fontSize: 20,
      color: colors.visited,
      marginTop: 2,
    },
    chevron: { fontSize: 18, lineHeight: 20, color: colors.textMuted },

    notesText: {
      fontFamily: fonts.body,
      fontSize: 14,
      lineHeight: 21,
      color: colors.textSecondary,
      paddingVertical: spacing.md,
    },

    thumbRow: { gap: spacing.sm, paddingVertical: 2 },
    thumb: {
      width: 80,
      height: 80,
      borderRadius: radius.md,
      backgroundColor: colors.wash,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
    },
    // Same footprint as an image thumbnail so a mixed row stays even.
    pdfThumb: {
      width: 80,
      height: 80,
      borderRadius: radius.md,
      backgroundColor: colors.wash,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },
    pdfThumbIcon: { fontSize: 26 },
    pdfThumbLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 10,
      color: colors.textMuted,
      letterSpacing: 0.5,
    },

    noImages: {
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      paddingVertical: 28,
      alignItems: 'center',
    },
    noImagesText: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },

    toast: {
      position: 'absolute',
      bottom: 48,
      alignSelf: 'center',
      backgroundColor: colors.glassDark,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.sm,
    },
    toastText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textPrimary },

    // The viewer is always on a near-black backdrop, so its chrome uses the
    // dark theme's tokens in both themes rather than the active ones.
    viewerClose: {
      position: 'absolute',
      top: 48,
      right: spacing.xl,
      zIndex: 1,
      width: 36,
      height: 36,
      borderRadius: radius.full,
      backgroundColor: darkColors.glassLight,
      borderWidth: 0.5,
      borderColor: darkColors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    viewerCloseText: { fontSize: 16, lineHeight: 20, color: darkColors.textPrimary },
  });
}
