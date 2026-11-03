import { useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet,
  Switch, Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import {
  availableCategories, exportAppData, exportFilename, parseBackup, previewRestore,
  readBackupState, restoreBackup,
} from '../../hooks/useDataImport';
import {
  ALL_CATEGORIES, BACKUP_CATEGORIES, BackupCategory, BackupSections,
  PortableBackup, RestoreMode, sectionCount,
} from '../../shared/utils/backupPlanning';
import { useTheme } from '../../hooks/useTheme';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { SheetHeader, useFormStyles } from './formControls';

interface DataSheetProps {
  onClose: () => void;
}

type PendingRestore = {
  backup: PortableBackup;
  current: Partial<BackupSections>;
};
type Busy = 'export' | 'read' | 'restore' | null;

const labels = new Map<BackupCategory, string>(
  BACKUP_CATEGORIES.map(category => [category.key, category.label])
);

function formatNumber(value: number): string {
  return value.toLocaleString();
}

/**
 * Backups have two distinct phases:
 *   1. Select and prepare a portable file (photos optional).
 *   2. Pick a file, preview the exact merge/replace plan, confirm, then write.
 * No data is changed just by opening a file or switching preview options.
 */
export function DataSheet({ onClose }: DataSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const formStyles = useFormStyles();

  const [exportCategories, setExportCategories] = useState<BackupCategory[]>([...ALL_CATEGORIES]);
  const [includePhotos, setIncludePhotos] = useState(false);
  const [pending, setPending] = useState<PendingRestore | null>(null);
  const [importCategories, setImportCategories] = useState<BackupCategory[]>([]);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('merge');
  const [busy, setBusy] = useState<Busy>(null);
  const [status, setStatus] = useState<string | null>(null);

  const imported = pending ? availableCategories(pending.backup) : [];
  const preview = useMemo(() => {
    if (!pending || importCategories.length === 0) return null;
    return previewRestore(pending.backup, pending.current, importCategories, restoreMode);
  }, [pending, importCategories, restoreMode]);

  function toggle(
    key: BackupCategory, list: BackupCategory[],
    setList: (next: BackupCategory[]) => void
  ) {
    setList(list.includes(key) ? list.filter(c => c !== key) : [...list, key]);
  }

  const handleExport = async () => {
    if (!exportCategories.length || busy) return;
    setBusy('export');
    setStatus(null);
    let file: File | null = null;
    try {
      const backup = await exportAppData(exportCategories, includePhotos);
      const dir = new Directory(Paths.cache, 'exports');
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      file = new File(dir, exportFilename());
      if (file.exists) file.delete();
      file.create();
      await file.write(JSON.stringify(backup));

      if (!(await Sharing.isAvailableAsync())) {
        setStatus('The backup was prepared, but this device cannot open a share sheet.');
        return;
      }

      await Sharing.shareAsync(file.uri, {
        mimeType: 'application/json',
        dialogTitle: 'Save your World Explorer backup',
        UTI: 'public.json',
      });
      const photos = Object.values(backup.media).filter(m => m.mimeType.startsWith('image/')).length;
      const pdfs = Object.values(backup.media).filter(m => m.mimeType === 'application/pdf').length;
      setStatus(
        `Share sheet closed. Verify the backup was saved. ${exportCategories.length} categories, ` +
        `${photos} photographs and ${pdfs} PDFs prepared.`
      );
    } catch (error) {
      setStatus(`Export failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      // The handoff is complete, so avoid leaving a sensitive vault backup in cache.
      try { if (file?.exists) file.delete(); } catch { /* Best effort. */ }
      setBusy(null);
    }
  };

  const handleChooseImport = async () => {
    if (busy) return;
    setBusy('read');
    setStatus(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const text = await new File(picked.assets[0].uri).text();
      const backup = parseBackup(JSON.parse(text));
      if (!backup) {
        setPending(null);
        setStatus('Invalid or damaged backup. No data was changed.');
        return;
      }
      const current = await readBackupState();
      const categories = availableCategories(backup);
      setPending({ backup, current });
      setImportCategories(categories);
      setRestoreMode('merge');
      setStatus(null);
    } catch (error) {
      setStatus(`Could not read backup: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setBusy(null);
    }
  };

  const performRestore = async () => {
    if (!pending || !importCategories.length || busy) return;
    setBusy('restore');
    setStatus(null);
    try {
      const plan = await restoreBackup(pending.backup, importCategories, restoreMode);
      const totals = Object.values(plan.counts).reduce(
        (s, c) => ({
          added: s.added + c.added, updated: s.updated + c.updated,
          skipped: s.skipped + c.skipped,
        }), { added: 0, updated: 0, skipped: 0 }
      );
      setStatus(`Restore complete. ${formatNumber(totals.added)} added, ` +
        `${formatNumber(totals.updated)} updated, ${formatNumber(totals.skipped)} unchanged. ` +
        'Reopen the app if you imported the display theme.');
      setPending(null);
    } catch (error) {
      setStatus(`Restore failed: ${error instanceof Error ? error.message : 'Unknown error'}. ` +
        'The app attempted to preserve the data that was present before the restore.');
    } finally {
      setBusy(null);
    }
  };

  const confirmRestore = () => {
    if (!pending || !preview || busy) return;
    const totals = Object.values(preview.counts).reduce(
      (s, c) => ({
        incoming: s.incoming + c.incoming,
        existing: s.existing + c.existing,
        duplicates: s.duplicates + c.duplicates,
      }), { incoming: 0, existing: 0, duplicates: 0 }
    );
    Alert.alert(
      restoreMode === 'replace' ? 'Replace selected categories?' : 'Merge selected categories?',
      restoreMode === 'replace'
        ? `This will replace data in ${importCategories.length} selected categories. ` +
          `${formatNumber(totals.existing)} existing records may be replaced or removed. This cannot be undone.`
        : `Import ${formatNumber(totals.incoming)} records from ${importCategories.length} categories? ` +
          `${formatNumber(totals.duplicates)} potential duplicates were detected. Matching records will be updated.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: restoreMode === 'replace' ? 'Replace data' : 'Merge data',
          style: restoreMode === 'replace' ? 'destructive' : 'default',
          onPress: () => { performRestore().catch(console.error); },
        },
      ]
    );
  };

  const categoryRow = (
    key: BackupCategory, selected: BackupCategory[],
    onToggle: (key: BackupCategory) => void,
    subtitle?: string
  ) => {
    const category = BACKUP_CATEGORIES.find(c => c.key === key)!;
    const checked = selected.includes(key);
    return (
      <TouchableOpacity
        key={key}
        style={[styles.categoryRow, checked && styles.categoryRowChecked]}
        onPress={() => onToggle(key)}
        activeOpacity={0.7}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
      >
        <Ionicons
          name={checked ? 'checkbox' : 'square-outline'}
          size={21}
          color={checked ? colors.contacts : colors.textMuted}
        />
        <View style={styles.categoryText}>
          <Text style={styles.categoryTitle}>{category.label}</Text>
          <Text style={styles.categoryDetail}>{subtitle ?? category.detail}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={busy ? undefined : onClose}>
      <Pressable style={formStyles.backdrop} onPress={busy ? undefined : onClose} />
      <View style={formStyles.sheetWrap} pointerEvents="box-none">
        <SafeAreaView style={formStyles.sheet} edges={['bottom']}>
          <SheetHeader title="Backup & Restore" onClose={busy ? () => {} : onClose} />
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.intro}>
              Choose what to keep in your backup. Everything stays on this device
              until you choose where to save or share the file.
            </Text>

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Export data</Text>
              <TouchableOpacity
                onPress={() => setExportCategories(
                  exportCategories.length === ALL_CATEGORIES.length ? [] : [...ALL_CATEGORIES]
                )}
                accessibilityRole="button"
              >
                <Text style={styles.selectText}>
                  {exportCategories.length === ALL_CATEGORIES.length ? 'Clear all' : 'Select all'}
                </Text>
              </TouchableOpacity>
            </View>
            {BACKUP_CATEGORIES.map(c =>
              categoryRow(c.key, exportCategories, key =>
                toggle(key, exportCategories, setExportCategories))
            )}

            <View style={styles.switchRow}>
              <View style={styles.categoryText}>
                <Text style={styles.categoryTitle}>Include photographs</Text>
                <Text style={styles.categoryDetail}>
                  Contact photos, trip photos, covers and vault images. Makes the file larger.
                  Vault PDFs are included with Document vault regardless.
                </Text>
              </View>
              <Switch
                value={includePhotos}
                onValueChange={setIncludePhotos}
                accessibilityLabel="Include photographs in backup"
                trackColor={{ false: colors.wash, true: colors.contactsTint }}
                thumbColor={includePhotos ? colors.contacts : colors.textMuted}
              />
            </View>

            {exportCategories.includes('vault') && (
              <Text style={styles.warning}>
                The JSON file is not encrypted and may contain passports, emergency
                details and other sensitive information. Save it somewhere secure.
              </Text>
            )}

            <TouchableOpacity
              style={[styles.action, (!exportCategories.length || !!busy) && styles.actionDisabled]}
              onPress={handleExport}
              disabled={!exportCategories.length || !!busy}
              accessibilityRole="button"
            >
              {busy === 'export'
                ? <ActivityIndicator color={colors.contacts} />
                : <Ionicons name="share-outline" size={19} color={colors.contacts} />}
              <Text style={styles.actionTitle}>Export {exportCategories.length} categories</Text>
            </TouchableOpacity>

            <View style={styles.separator} />

            <Text style={styles.sectionTitle}>Import a backup</Text>
            <Text style={styles.help}>
              Supports both the new portable files and older World Explorer JSON backups.
              Nothing is changed until you review and confirm.
            </Text>
            <TouchableOpacity
              style={[styles.action, !!busy && styles.actionDisabled]}
              onPress={handleChooseImport}
              disabled={!!busy}
              accessibilityRole="button"
            >
              {busy === 'read'
                ? <ActivityIndicator color={colors.contacts} />
                : <Ionicons name="document-text-outline" size={19} color={colors.contacts} />}
              <Text style={styles.actionTitle}>
                {pending ? 'Choose a different file' : 'Choose a backup file'}
              </Text>
            </TouchableOpacity>

            {pending && (
              <View style={styles.preview}>
                <Text style={styles.sectionTitle}>Review before restoring</Text>
                <Text style={styles.help}>
                  {pending.backup.exportedAt
                    ? `Backup created ${new Date(pending.backup.exportedAt).toLocaleDateString()}`
                    : 'Older World Explorer backup'}
                  {' · '}{imported.length} categories in file
                </Text>

                <View style={styles.modeRow}>
                  {(['merge', 'replace'] as RestoreMode[]).map(mode => (
                    <TouchableOpacity
                      key={mode}
                      style={[styles.modeBtn, restoreMode === mode && styles.modeBtnActive]}
                      onPress={() => setRestoreMode(mode)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: restoreMode === mode }}
                    >
                      <Text style={[styles.modeText, restoreMode === mode && styles.modeTextActive]}>
                        {mode === 'merge' ? 'Merge' : 'Replace'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.help}>
                  {restoreMode === 'merge'
                    ? 'Merge adds new records and updates matches from the backup. Existing IDs are retained, and omitted photos are preserved.'
                    : 'Replace removes existing records in each selected category and uses the backup instead.'}
                </Text>

                {imported.map(key => {
                  const count = preview?.counts[key];
                  const incoming = sectionCount(key, pending.backup.sections[key]!);
                  const detail = !importCategories.includes(key)
                    ? `${formatNumber(incoming)} in backup · not selected`
                    : restoreMode === 'replace'
                      ? `${formatNumber(incoming)} incoming · ${formatNumber(count?.existing ?? 0)} existing replaced`
                      : `${formatNumber(count?.added ?? 0)} new · ${formatNumber(count?.updated ?? 0)} updated · ` +
                        `${formatNumber(count?.skipped ?? 0)} unchanged` +
                        (count?.duplicates ? ` · ${count.duplicates} matches` : '');
                  return categoryRow(key, importCategories,
                    value => toggle(value, importCategories, setImportCategories), detail);
                })}

                <Text style={styles.help}>
                  Embedded attachments: {
                    Object.values(pending.backup.media).filter(m => m.mimeType.startsWith('image/')).length
                  } photographs and {
                    Object.values(pending.backup.media).filter(m => m.mimeType === 'application/pdf').length
                  } PDFs. Only files used by selected imported records will be restored.
                </Text>

                {((importCategories.includes('trips') && !importCategories.includes('contacts')) ||
                  (importCategories.includes('expenses') && !importCategories.includes('trips')) ||
                  (importCategories.includes('packing') && !importCategories.includes('trips'))) && (
                  <Text style={styles.warning}>
                    Some records reference other categories. For a complete transfer,
                    include related Contacts and Trips when available.
                  </Text>
                )}
                {importCategories.includes('vault') && (
                  <Text style={styles.warning}>
                    Document vault records may contain sensitive information.
                    Imported biometric unlock sessions are never carried over to another device.
                  </Text>
                )}

                <TouchableOpacity
                  style={[styles.action, (!importCategories.length || !!busy) && styles.actionDisabled]}
                  onPress={confirmRestore}
                  disabled={!importCategories.length || !!busy}
                  accessibilityRole="button"
                >
                  {busy === 'restore'
                    ? <ActivityIndicator color={colors.contacts} />
                    : <Ionicons name="download-outline" size={19} color={colors.contacts} />}
                  <Text style={styles.actionTitle}>
                    {restoreMode === 'merge' ? 'Confirm merge' : 'Confirm replacement'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {!!status && <Text style={styles.status}>{status}</Text>}
            <Text style={styles.footnote}>
              Without photographs, backups exclude image files and old-device photo paths.
              Imported photos and PDFs are copied into permanent app storage, so they
              survive transfers between devices. Model files and rebuildable caches
              are not included.
            </Text>
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    content: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.xl },
    intro: { fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.textSecondary, marginBottom: spacing.sm },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md },
    sectionTitle: { fontFamily: fonts.headingMedium, fontSize: 16, color: colors.textPrimary, marginTop: spacing.sm },
    selectText: { fontFamily: fonts.bodyMedium, color: colors.contacts, fontSize: 12 },
    categoryRow: {
      flexDirection: 'row', alignItems: 'center', padding: spacing.md, gap: spacing.md,
      borderRadius: radius.md, borderWidth: 1, borderColor: colors.hairline,
      backgroundColor: colors.cardBg,
    },
    categoryRowChecked: { borderColor: colors.contactsTint },
    categoryText: { flex: 1, minWidth: 0, gap: 3 },
    categoryTitle: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textPrimary },
    categoryDetail: { fontFamily: fonts.body, fontSize: 11, lineHeight: 15, color: colors.textMuted },
    switchRow: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.md,
      paddingVertical: spacing.md, paddingHorizontal: spacing.sm,
    },
    warning: {
      fontFamily: fonts.body, fontSize: 11, lineHeight: 17, color: colors.textSecondary,
      padding: spacing.md, backgroundColor: colors.wash, borderRadius: radius.md,
    },
    help: { fontFamily: fonts.body, fontSize: 11, lineHeight: 17, color: colors.textMuted },
    action: {
      minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      gap: spacing.md, backgroundColor: colors.glassLight,
      borderWidth: 1, borderColor: colors.glassBorder,
      borderRadius: radius.md, padding: spacing.md, marginTop: spacing.sm,
    },
    actionDisabled: { opacity: 0.45 },
    actionTitle: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    separator: { height: 1, backgroundColor: colors.hairline, marginVertical: spacing.lg },
    preview: { gap: spacing.sm, marginTop: spacing.md },
    modeRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
    modeBtn: {
      flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center',
      backgroundColor: colors.cardBg, borderWidth: 1, borderColor: colors.hairline,
      borderRadius: radius.md,
    },
    modeBtnActive: { borderColor: colors.contacts, backgroundColor: colors.contactsTint },
    modeText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textMuted },
    modeTextActive: { color: colors.textPrimary },
    status: { fontFamily: fonts.bodyMedium, color: colors.textPrimary, fontSize: 12, lineHeight: 18, padding: spacing.md, backgroundColor: colors.contactsTint, borderRadius: radius.md },
    footnote: { fontFamily: fonts.body, color: colors.textMuted, fontSize: 11, lineHeight: 16, marginTop: spacing.md },
  });
}
