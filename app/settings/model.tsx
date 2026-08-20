import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { useTheme } from '../../hooks/useTheme';
import {
  FoundModel, ImportOutcome, InstalledModelFile, importModelFile, linkModelFile,
  listDownloadedModels, modelFileExists, removeModelFile, useModelProjector, useModelWeights,
} from '../../hooks/useLlamaModel';
import { ModelRole, basename, formatBytes, looksMismatched } from '../../shared/utils/modelFiles';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

type Styles = ReturnType<typeof createStyles>;

function FileCard({
  title, hint, file, missing, busy, found, onLink, onBrowse, onRemove, styles, colors,
}: {
  title: string;
  hint: string;
  file: InstalledModelFile | null;
  missing: boolean;
  busy: boolean;
  found: FoundModel[];
  onLink: (model: FoundModel) => void;
  onBrowse: () => void;
  onRemove: () => void;
  styles: Styles;
  colors: ColorTokens;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <Text style={styles.cardTitle}>{title}</Text>
        {!!file && !missing && (
          <Text style={file.source === 'linked' ? styles.linkedPill : styles.copiedPill}>
            {file.source === 'linked' ? 'In Downloads' : 'Copied in'}
          </Text>
        )}
        {missing && <Text style={styles.missingPill}>Missing</Text>}
      </View>

      <Text style={styles.cardHint}>{hint}</Text>

      {file ? (
        <>
          <Text style={styles.fileName} numberOfLines={1}>{basename(file.filename)}</Text>
          <Text style={styles.fileMeta} numberOfLines={1}>
            {formatBytes(file.sizeBytes)}
          </Text>
          <Text style={styles.filePath} numberOfLines={2}>{file.path}</Text>

          {missing && (
            <Text style={styles.missingText}>
              This file is no longer at that path. It was probably deleted from Downloads —
              choose it again, or pick a different one.
            </Text>
          )}

          <View style={styles.cardActions}>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={onBrowse}
              disabled={busy}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Change the ${title.toLowerCase()}`}
            >
              <Text style={styles.secondaryBtnText}>Change</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={onRemove}
              disabled={busy}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Remove the ${title.toLowerCase()}`}
            >
              <Text style={styles.removeBtnText}>Remove</Text>
            </TouchableOpacity>
          </View>
        </>
      ) : busy ? (
        <View style={styles.busy}>
          <ActivityIndicator color={colors.contacts} />
        </View>
      ) : (
        <>
          {found.map(model => (
            <TouchableOpacity
              key={model.path}
              style={styles.foundRow}
              onPress={() => onLink(model)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Use ${model.filename}, ${formatBytes(model.sizeBytes)}`}
            >
              <View style={styles.foundText}>
                <Text style={styles.foundName} numberOfLines={1}>{model.filename}</Text>
                <Text style={styles.foundMeta}>{formatBytes(model.sizeBytes)}</Text>
              </View>
              <Text style={styles.foundUse}>Use</Text>
            </TouchableOpacity>
          ))}

          <TouchableOpacity
            style={styles.browseBtn}
            onPress={onBrowse}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Browse for the ${title.toLowerCase()} file`}
          >
            <Text style={styles.browseBtnText}>
              {found.length > 0 ? 'Browse for another file…' : 'Browse for a file…'}
            </Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

/**
 * Installing the on-device model.
 *
 * Two files, because llama.cpp keeps a multimodal model's vision encoder in a
 * separate projector: the weights alone read text, and reading a photo of a
 * booking needs both. They are set up independently and the screen says what
 * each one buys, so someone who only wants PDFs never has to fetch the extra
 * gigabyte.
 *
 * Files already in Downloads are offered first and used where they lie. The
 * browse button copies instead, which always works but leaves a second copy of
 * several gigabytes on the phone — so it is the fallback, not the default.
 */
export default function ModelSettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [weights, weightsLoaded] = useModelWeights();
  const [projector, projectorLoaded] = useModelProjector();

  /** Which role is mid-change; only one can be at a time. */
  const [busy, setBusy] = useState<ModelRole | null>(null);
  const [found, setFound] = useState<FoundModel[] | null>(null);

  const rescan = useCallback(() => {
    // Synchronous, and fast enough for one folder listing — but it does touch
    // the filesystem, so it stays out of render.
    setFound(listDownloadedModels());
  }, []);

  useEffect(rescan, [rescan]);

  const weightsMissing = !!weights && !modelFileExists(weights);
  const projectorMissing = !!projector && !modelFileExists(projector);

  const report = useCallback((outcome: ImportOutcome) => {
    if (outcome.status === 'rejected') {
      Alert.alert('That file cannot be used', outcome.reason);
    } else if (outcome.status === 'ready') {
      Alert.alert(
        'Ready',
        `${basename(outcome.file.filename)} (${formatBytes(outcome.file.sizeBytes)})` +
          (outcome.file.source === 'linked'
            ? '\n\nUsed from Downloads — nothing was copied.'
            : '\n\nCopied into the app. You can delete the original to free space.')
      );
    }
  }, []);

  const run = useCallback(
    async (role: ModelRole, work: () => Promise<ImportOutcome>) => {
      if (busy) return;
      setBusy(role);
      try {
        report(await work());
        rescan();
      } catch (err) {
        console.error(err);
        Alert.alert(
          'Could not set that up',
          'Something went wrong reading the file. Check there is enough free space and try again.'
        );
      } finally {
        setBusy(null);
      }
    },
    [busy, report, rescan]
  );

  const handleRemove = useCallback((role: ModelRole, file: InstalledModelFile) => {
    const consequence =
      file.source === 'linked'
        ? 'The app will forget it. The file itself stays in your Downloads.'
        : `The app's copy will be deleted, freeing ${formatBytes(file.sizeBytes)}.`;

    Alert.alert('Remove this file?', `${basename(file.filename)}\n\n${consequence}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          removeModelFile(role)
            .then(rescan)
            .catch(err => {
              console.error(err);
              Alert.alert('Could not remove it', 'Something went wrong.');
            });
        },
      },
    ]);
  }, [rescan]);

  const mismatch =
    !!weights && !!projector && looksMismatched(weights.filename, projector.filename);

  const copiedBytes =
    (weights?.source === 'copied' ? weights.sizeBytes : 0) +
    (projector?.source === 'copied' ? projector.sizeBytes : 0);

  const nothingFound = found !== null && found.length === 0;
  const isReady = weightsLoaded && projectorLoaded && found !== null;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="On-device Model"
        onBack={() => router.back()}
        right={
          <TouchableOpacity
            onPress={rescan}
            hitSlop={8}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Rescan for model files"
          >
            <Text style={styles.rescan}>Rescan</Text>
          </TouchableOpacity>
        }
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.intro}>
          Reads booking documents on the phone itself, with nothing sent anywhere. The
          model is a large download and is not included with the app.
        </Text>

        {/* Nothing until every read lands, or the cards flash "not set up" on
            the way in for a model that is in fact set up. */}
        {isReady && (
          <>
            {nothingFound && !weights && !projector && (
              <View style={styles.warning}>
                <Text style={styles.warningText}>
                  No .gguf files found in Downloads. Either there aren&apos;t any, or the app
                  cannot read that folder — Android needs &quot;All files access&quot; to see
                  it, which has to be granted by hand.
                </Text>
                <TouchableOpacity
                  style={styles.warningBtn}
                  onPress={() => {
                    Linking.openSettings().catch(() => {
                      Alert.alert('Could not open settings', 'Open Android Settings → Apps → World Explorer → Permissions.');
                    });
                  }}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Open app settings to grant file access"
                >
                  <Text style={styles.warningBtnText}>Open app settings</Text>
                </TouchableOpacity>
              </View>
            )}

            <FileCard
              title="Model weights"
              hint="Required. Reads text — PDFs that have a text layer, and pasted confirmations."
              file={weights}
              missing={weightsMissing}
              busy={busy === 'weights'}
              found={(found ?? []).filter(model => model.likelyRole === 'weights')}
              onLink={model => run('weights', () => linkModelFile('weights', model))}
              onBrowse={() => run('weights', () => importModelFile('weights'))}
              onRemove={() => weights && handleRemove('weights', weights)}
              styles={styles}
              colors={colors}
            />

            <FileCard
              title="Vision projector"
              hint="Optional. Adds reading photos and scanned PDFs. Look for the mmproj file beside the weights."
              file={projector}
              missing={projectorMissing}
              busy={busy === 'projector'}
              found={(found ?? []).filter(model => model.likelyRole === 'projector')}
              onLink={model => run('projector', () => linkModelFile('projector', model))}
              onBrowse={() => run('projector', () => importModelFile('projector'))}
              onRemove={() => projector && handleRemove('projector', projector)}
              styles={styles}
              colors={colors}
            />

            {mismatch && (
              <View style={styles.warning}>
                <Text style={styles.warningText}>
                  ⚠️ These two files look like they came from different models. A projector
                  only works with the weights it was built for — paired wrongly it loads
                  without complaint and misreads every image.
                </Text>
              </View>
            )}

            {copiedBytes > 0 && (
              <Text style={styles.total}>
                {formatBytes(copiedBytes)} copied into the app. Files used from Downloads
                take no extra space.
              </Text>
            )}
          </>
        )}

        <View style={styles.note}>
          <Text style={styles.noteTitle}>Before this can run</Text>
          <Text style={styles.noteText}>
            Setting up works now, but running the model needs a build of the app that
            includes llama.cpp. Until then these files are recorded and checked, and
            scanning stays unavailable.
          </Text>
        </View>

        <View style={styles.note}>
          <Text style={styles.noteTitle}>Getting the files</Text>
          <Text style={styles.noteText}>
            GGUF only. A .task or .litertlm file from the AI Edge Gallery is a different
            format and cannot be used — and a copy held inside that app is out of reach
            anyway, since Android keeps each app&apos;s storage private. Download the
            .gguf on this phone, then pick it here.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    scroll: { padding: spacing.xl, paddingBottom: 60 },
    rescan: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.contacts },

    intro: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      marginBottom: spacing.xl,
    },

    card: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      padding: spacing.lg,
      marginBottom: spacing.lg,
    },
    cardTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    cardTitle: { fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary },

    linkedPill: {
      fontFamily: fonts.bodyMedium,
      fontSize: 10,
      color: colors.visited,
      backgroundColor: colors.visitedTint,
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 2,
      overflow: 'hidden',
    },
    copiedPill: {
      fontFamily: fonts.bodyMedium,
      fontSize: 10,
      color: colors.contacts,
      backgroundColor: colors.contactsTint,
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 2,
      overflow: 'hidden',
    },
    missingPill: {
      fontFamily: fonts.bodyMedium,
      fontSize: 10,
      color: colors.danger,
      backgroundColor: colors.wantTint,
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 2,
      overflow: 'hidden',
    },

    cardHint: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textMuted,
      marginTop: 4,
      marginBottom: spacing.md,
    },

    fileName: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textPrimary },
    fileMeta: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 2 },
    filePath: { fontFamily: fonts.body, fontSize: 10, color: colors.textMuted, marginTop: 4 },
    missingText: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.danger,
      marginTop: spacing.sm,
    },

    busy: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },

    foundRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: 52,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      marginBottom: 6,
    },
    foundText: { flex: 1, minWidth: 0 },
    foundName: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textPrimary },
    foundMeta: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 2 },
    foundUse: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.contacts },

    browseBtn: {
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
      marginTop: 2,
    },
    browseBtnText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textSecondary },

    cardActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
    secondaryBtn: {
      flex: 1,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.md,
    },
    secondaryBtnText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textSecondary },
    removeBtnText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.danger },

    warning: {
      backgroundColor: colors.wantTint,
      borderRadius: radius.md,
      padding: spacing.md,
      marginBottom: spacing.lg,
    },
    warningText: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textPrimary,
    },
    warningBtn: { minHeight: 40, justifyContent: 'center', marginTop: spacing.sm },
    warningBtnText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.contacts },

    total: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textMuted,
      marginBottom: spacing.xl,
    },

    note: {
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
      paddingTop: spacing.lg,
      marginTop: spacing.sm,
    },
    noteTitle: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 6,
    },
    noteText: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textMuted,
      marginBottom: spacing.md,
    },
  });
}
