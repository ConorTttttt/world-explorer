import { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, ScrollView, TouchableOpacity,
  ActivityIndicator, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import {
  countData, describeCounts, exportAppData, exportFilename, importWebAppData,
  parseExportedData,
} from '../../hooks/useDataImport';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { SheetHeader, useFormStyles } from './formControls';

interface DataSheetProps {
  onClose: () => void;
}

/** Backup and restore: writes a JSON file out, reads one back in. */
export function DataSheet({ onClose }: DataSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const handleExport = async () => {
    setBusy('export');
    setStatus(null);
    try {
      const data = await exportAppData();
      const summary = describeCounts(countData(data));

      // Written into the cache directory rather than documents: it's a handoff
      // to the share sheet, not something the app needs to keep.
      const dir = new Directory(Paths.cache, 'exports');
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });

      const file = new File(dir, exportFilename());
      if (file.exists) file.delete();
      file.create();
      file.write(JSON.stringify(data, null, 2));

      if (!(await Sharing.isAvailableAsync())) {
        setStatus(`Saved ${summary}, but this device can't open a share sheet.`);
        return;
      }

      await Sharing.shareAsync(file.uri, {
        mimeType: 'application/json',
        dialogTitle: 'Save your World Explorer backup',
        UTI: 'public.json',
      });
      setStatus(`Exported ${summary}.`);
    } catch (err) {
      setStatus(`Export failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      setBusy(null);
    }
  };

  const runImport = async (text: string) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setStatus("That file isn't valid JSON.");
      return;
    }

    const data = parseExportedData(parsed);
    if (!data) {
      setStatus("That doesn't look like a World Explorer backup.");
      return;
    }

    const summary = describeCounts(countData(data));

    // Import replaces whole sections outright, so it always asks first.
    Alert.alert(
      'Replace your data?',
      `This file holds ${summary}. Importing replaces what's currently in the app for those sections. This can't be undone.`,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => setStatus(null) },
        {
          text: 'Import',
          style: 'destructive',
          onPress: async () => {
            const result = await importWebAppData(data);
            setStatus(result.message);
          },
        },
      ]
    );
  };

  const handleImport = async () => {
    setBusy('import');
    setStatus(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        // Some file providers hand JSON back as octet-stream, so the type filter
        // stays wide and the contents are validated instead.
        type: ['application/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.length) return;

      const text = await new File(picked.assets[0].uri).text();
      await runImport(text);
    } catch (err) {
      setStatus(`Import failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={formStyles.backdrop} onPress={onClose} />

      {/* box-none so taps above the sheet reach the backdrop */}
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title="Your Data" onClose={onClose} />

          <ScrollView contentContainerStyle={styles.content}>
            <TouchableOpacity
              style={styles.action}
              onPress={handleExport}
              disabled={busy !== null}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Export your data to a file"
            >
              {busy === 'export' ? (
                <ActivityIndicator size="small" color={colors.contacts} />
              ) : (
                <Ionicons name="share-outline" size={20} color={colors.contacts} />
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.actionTitle}>Export</Text>
                <Text style={styles.actionMeta}>
                  Save your countries, trips, contacts, cities and packing lists
                  as a JSON file
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.action}
              onPress={handleImport}
              disabled={busy !== null}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Import data from a file"
            >
              {busy === 'import' ? (
                <ActivityIndicator size="small" color={colors.contacts} />
              ) : (
                <Ionicons name="download-outline" size={20} color={colors.contacts} />
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.actionTitle}>Import</Text>
                <Text style={styles.actionMeta}>
                  Restore from a backup, or bring across data from the web app
                </Text>
              </View>
            </TouchableOpacity>

            {!!status && (
              <View style={styles.status}>
                <Text style={styles.statusText}>{status}</Text>
              </View>
            )}

            <View style={styles.note}>
              <Text style={styles.noteTitle}>Two things worth knowing</Text>
              <Text style={styles.noteText}>
                Importing replaces each section the file contains, rather than
                merging with what's already there.
              </Text>
              <Text style={styles.noteText}>
                Photos stay on this device. The file records where they were, so
                a backup restored onto another phone keeps your journals and
                trips but not the pictures themselves.
              </Text>
            </View>
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    content: { padding: spacing.xl, gap: 10 },
    action: {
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
    actionTitle: { fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary },
    actionMeta: {
      fontFamily: fonts.body,
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 2,
      lineHeight: 15,
    },
    status: {
      backgroundColor: colors.contactsTint,
      borderWidth: 0.5,
      borderColor: colors.contacts + '55',
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    statusText: { fontFamily: fonts.body, fontSize: 12, color: colors.textSecondary, lineHeight: 17 },
    note: { marginTop: spacing.md, gap: 6 },
    noteTitle: {
      fontFamily: fonts.bodyMedium,
      fontSize: 10,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    noteText: {
      fontFamily: fonts.body,
      fontSize: 11,
      color: colors.textMuted,
      lineHeight: 16,
    },
  });
}
