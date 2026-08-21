import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity, Image,
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import { randomUUID } from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { ScreenHeader } from '../../../../components/ui/ScreenHeader';
import { ThresholdStepper } from '../../../../components/ui/ThresholdStepper';
import {
  deleteVaultFile, saveDocument, saveVaultFile, useVaultCategories, useVaultDocuments,
  useVaultSettings,
} from '../../../../hooks/useVault';
import { useTheme } from '../../../../hooks/useTheme';
import {
  DocumentType, ExpiryThreshold, VaultDocument, VaultField, VaultFile,
} from '../../../../shared/types';
import { formatDisplayDate, formatISODate, parseISODate } from '../../../../shared/utils/calendar';
import {
  DEFAULT_THRESHOLDS, DOCUMENT_TYPES, isImageFile,
} from '../../../../shared/utils/vault';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../../../theme';

/** Where a document with no stated category lands. */
const FALLBACK_CATEGORY_ID = 'other';

/** What a document filed here most likely is — a starting point, not a rule. */
const DEFAULT_TYPE_BY_CATEGORY: Record<string, DocumentType> = {
  identity: 'passport',
  insurance: 'insurance',
  current_trip: 'booking',
};

/**
 * Starter fields offered per category. Labels only — the values are the
 * user's to fill in, and nothing here stops them adding fields of their own.
 */
const FIELD_TEMPLATES: Record<string, string[]> = {
  identity: ['Document Number', 'Issued By', 'Issue Date'],
  insurance: ['Policy Number', 'Provider', 'Coverage Amount'],
  financial: ['Account Last 4', 'Bank Name', 'Fraud Hotline'],
};

function templateFieldsFor(categoryId: string): VaultField[] {
  return (FIELD_TEMPLATES[categoryId] ?? []).map(label => ({
    id: randomUUID(),
    label,
    value: '',
    isSensitive: false,
  }));
}

/** True while the fields are still exactly `categoryId`'s untouched template. */
function isPristineTemplate(fields: VaultField[], categoryId: string): boolean {
  const labels = FIELD_TEMPLATES[categoryId] ?? [];
  return (
    fields.length === labels.length &&
    fields.every((f, i) => f.label === labels[i] && f.value.trim() === '')
  );
}

/** yyyy-mm-dd → a local Date for the picker, falling back to today. */
function toPickerDate(value: string): Date {
  const parsed = parseISODate(value);
  return parsed ? new Date(parsed.year, parsed.month - 1, parsed.day) : new Date();
}

type Styles = ReturnType<typeof createStyles>;

/* -------------------------------------------------------------------------- */

function FieldRow({ field, isEditing, onStartEdit, onChange, onDelete, styles, colors }: {
  field: VaultField;
  isEditing: boolean;
  onStartEdit: () => void;
  onChange: (next: VaultField) => void;
  onDelete: () => void;
  styles: Styles;
  colors: ColorTokens;
}) {
  const lockButton = (
    <TouchableOpacity
      style={[styles.fieldIconBtn, field.isSensitive && styles.fieldIconBtnActive]}
      onPress={() => onChange({ ...field, isSensitive: !field.isSensitive })}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={
        field.isSensitive
          ? `Stop treating ${field.label || 'this field'} as sensitive`
          : `Treat ${field.label || 'this field'} as sensitive`
      }
      accessibilityState={{ selected: field.isSensitive }}
    >
      <Text style={styles.fieldIconText}>🔒</Text>
    </TouchableOpacity>
  );

  const deleteButton = (
    <TouchableOpacity
      style={styles.fieldIconBtn}
      onPress={onDelete}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`Remove ${field.label || 'this field'}`}
    >
      <Text style={styles.fieldDeleteText}>✕</Text>
    </TouchableOpacity>
  );

  if (isEditing) {
    return (
      <View style={styles.fieldRowEditing}>
        <View style={styles.fieldInputs}>
          <TextInput
            style={[styles.fieldInput, styles.fieldInputLabel]}
            value={field.label}
            onChangeText={label => onChange({ ...field, label })}
            placeholder="Label"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="words"
          />
          <TextInput
            style={styles.fieldInput}
            value={field.value}
            onChangeText={value => onChange({ ...field, value })}
            placeholder="Value"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
          />
        </View>
        <View style={styles.fieldActions}>
          {lockButton}
          {deleteButton}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.fieldRow}>
      <TouchableOpacity
        style={styles.fieldSummary}
        onPress={onStartEdit}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${field.label || 'untitled field'}`}
      >
        <Text style={styles.fieldSummaryLabel} numberOfLines={1}>
          {field.label || 'Untitled field'}
        </Text>
        <Text
          style={[styles.fieldSummaryValue, !field.value && styles.fieldSummaryEmpty]}
          numberOfLines={1}
        >
          {field.value || 'Empty'}
        </Text>
      </TouchableOpacity>
      <View style={styles.fieldActions}>
        {lockButton}
        {deleteButton}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */

export default function VaultDocumentEditScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { documentId, categoryId } = useLocalSearchParams<{
    documentId?: string;
    categoryId?: string;
  }>();

  const [documents, documentsLoaded] = useVaultDocuments();
  const [categories] = useVaultCategories();
  const [settings] = useVaultSettings();

  const isNew = !documentId;

  // Fixed on the first render. Images are copied into vault/<id>/ before the
  // record exists, so a new document needs its id up front, not at save time.
  const [docId] = useState(() => documentId ?? randomUUID());

  const [title, setTitle] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState(
    categoryId ?? FALLBACK_CATEGORY_ID
  );
  const [documentType, setDocumentType] = useState<DocumentType>(
    () => DEFAULT_TYPE_BY_CATEGORY[categoryId ?? ''] ?? 'other'
  );
  const [expiryDate, setExpiryDate] = useState(''); // yyyy-mm-dd, '' for none
  /** null while this document follows the global threshold for its type. */
  const [customThreshold, setCustomThreshold] = useState<ExpiryThreshold | null>(null);
  const [showCustomExpiry, setShowCustomExpiry] = useState(false);
  const [emergencyNumber, setEmergencyNumber] = useState('');
  const [fields, setFields] = useState<VaultField[]>([]);
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [notes, setNotes] = useState('');

  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [isSavingImages, setIsSavingImages] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  /** Files the stored document already referred to when this screen opened. */
  const initialFileUris = useRef<Set<string>>(new Set());
  /** Mirrors `files` so the unmount cleanup can read the latest list. */
  const filesRef = useRef<VaultFile[]>([]);
  filesRef.current = files;
  const savedRef = useRef(false);

  // The stored list arrives a render after mount and changes on every write,
  // so seeding once keeps a later write from wiping what's been typed.
  const hydrated = useRef(false);
  useEffect(() => {
    if (hydrated.current) return;

    if (isNew) {
      hydrated.current = true;
      setFields(templateFieldsFor(categoryId ?? FALLBACK_CATEGORY_ID));
      return;
    }

    if (!documentsLoaded) return;
    hydrated.current = true;

    const existing = documents.find(d => d.id === documentId);
    if (!existing) return;

    setTitle(existing.title);
    setSelectedCategoryId(existing.categoryId);
    // Documents stored before types existed have neither field.
    setDocumentType(existing.documentType ?? 'other');
    setCustomThreshold(existing.customExpiryThreshold ?? null);
    setExpiryDate(existing.expiryDate ?? '');
    setEmergencyNumber(existing.emergencyNumber ?? '');
    setFields(existing.fields);
    setFiles(existing.files);
    setNotes(existing.notes);
    initialFileUris.current = new Set(existing.files.map(f => f.uri));
  }, [categoryId, documentId, documents, documentsLoaded, isNew]);

  // Anything copied in and then abandoned is deleted on the way out, so a
  // cancelled edit doesn't leave scans sitting in storage with no record.
  useEffect(
    () => () => {
      if (savedRef.current) return;
      filesRef.current.forEach(file => {
        if (!initialFileUris.current.has(file.uri)) deleteVaultFile(file.uri);
      });
    },
    []
  );

  const visibleCategories = useMemo(
    () =>
      [...categories]
        .filter(c => !c.isHidden || c.id === selectedCategoryId)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories, selectedCategoryId]
  );

  const changeCategory = useCallback(
    (nextId: string) => {
      // Re-seed only while the fields are still the untouched template — a
      // category switch must never bin something already typed.
      setFields(prev =>
        isPristineTemplate(prev, selectedCategoryId) ? templateFieldsFor(nextId) : prev
      );
      setSelectedCategoryId(nextId);
    },
    [selectedCategoryId]
  );

  const addField = useCallback(() => {
    const field: VaultField = { id: randomUUID(), label: '', value: '', isSensitive: false };
    setFields(prev => [...prev, field]);
    // Straight into the inline editor — a blank row is nothing to look at.
    setEditingFieldId(field.id);
  }, []);

  const updateField = useCallback((next: VaultField) => {
    setFields(prev => prev.map(f => (f.id === next.id ? next : f)));
  }, []);

  const removeField = useCallback((fieldId: string) => {
    setFields(prev => prev.filter(f => f.id !== fieldId));
    setEditingFieldId(current => (current === fieldId ? null : current));
  }, []);

  const addImages = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Photos permission needed', 'Allow photo access to attach scans.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      quality: 0.8,
    });
    if (result.canceled || result.assets.length === 0) return;

    setIsSavingImages(true);
    try {
      const saved: VaultFile[] = [];
      for (const asset of result.assets) {
        saved.push(await saveVaultFile(asset.uri, docId));
      }
      setFiles(prev => [...prev, ...saved]);
    } catch {
      Alert.alert('Could not add images', 'Something went wrong copying them in.');
    } finally {
      setIsSavingImages(false);
    }
  }, [docId]);

  const removeImage = useCallback((fileId: string) => {
    // Dropped from the list only. The file itself goes once the change is
    // saved — deleting now would destroy a scan a cancelled edit still needs.
    setFiles(prev => prev.filter(f => f.id !== fileId));
  }, []);

  const handleDateChange = useCallback(
    (event: { type: string }, selected?: Date) => {
      // Android's dialog closes itself; leaving this to the caller keeps both
      // platforms on one code path.
      setShowDatePicker(Platform.OS === 'ios');
      if (event.type !== 'set' || !selected) return;

      setExpiryDate(
        formatISODate(selected.getFullYear(), selected.getMonth() + 1, selected.getDate())
      );
    },
    []
  );

  const canSave = title.trim().length > 0 && !isSaving && !isSavingImages;

  const handleSave = useCallback(async () => {
    if (!canSave) return;

    const now = new Date().toISOString();
    const existing = documents.find(d => d.id === docId);

    // A row left completely blank was a false start, not a field.
    const cleanFields = fields
      .map(f => ({ ...f, label: f.label.trim(), value: f.value.trim() }))
      .filter(f => f.label !== '' || f.value !== '');

    const nextSortOrder =
      documents
        .filter(d => d.categoryId === selectedCategoryId)
        .reduce((max, d) => Math.max(max, d.sortOrder), -1) + 1;

    const document: VaultDocument = {
      id: docId,
      categoryId: selectedCategoryId,
      // Carried through rather than edited here: this screen has no trip
      // picker, and rebuilding the record from its fields would quietly
      // unlink an imported booking from the trip it was filed against.
      tripId: existing?.tripId ?? null,
      documentType,
      customExpiryThreshold: customThreshold,
      title: title.trim(),
      fields: cleanFields,
      files,
      expiryDate: expiryDate || null,
      emergencyNumber: emergencyNumber.trim() || null,
      notes: notes.trim(),
      isArchived: existing?.isArchived ?? false,
      sortOrder: existing?.sortOrder ?? nextSortOrder,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    setIsSaving(true);
    try {
      await saveDocument(document);
      savedRef.current = true;

      // Only now that the saved record has stopped referring to them is it
      // safe to delete the scans this edit removed.
      const kept = new Set(files.map(f => f.uri));
      initialFileUris.current.forEach(uri => {
        if (!kept.has(uri)) deleteVaultFile(uri);
      });

      router.back();
    } catch {
      setIsSaving(false);
      Alert.alert('Could not save', 'Something went wrong. Try again.');
    }
  }, [
    canSave, customThreshold, docId, documentType, documents, emergencyNumber, expiryDate,
    fields, files, notes, router, selectedCategoryId, title,
  ]);

  const typeMeta =
    DOCUMENT_TYPES.find(t => t.type === documentType) ?? DOCUMENT_TYPES[DOCUMENT_TYPES.length - 1];

  /** What this document warns on today — its override, or its type's global. */
  const activeThreshold =
    customThreshold ??
    settings.expiryThresholds?.[documentType] ??
    DEFAULT_THRESHOLDS[documentType];

  const useGlobalDefaults = useCallback(() => {
    setCustomThreshold(null);
    setShowCustomExpiry(false);
  }, []);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title={isNew ? 'New Document' : 'Edit Document'}
        onBack={() => router.back()}
        right={
          <TouchableOpacity
            onPress={handleSave}
            disabled={!canSave}
            hitSlop={8}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Save document"
            accessibilityState={{ disabled: !canSave }}
          >
            <Text style={[styles.saveText, !canSave && styles.saveTextDisabled]}>Save</Text>
          </TouchableOpacity>
        }
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <KeyboardAwareScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          enableOnAndroid
          extraScrollHeight={20}
          keyboardOpeningTime={0}
        >
          {/* ---------------- Basic info ---------------- */}
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Title</Text>
            <TextInput
              style={styles.input}
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. UK Passport"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="words"
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Category</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
              keyboardShouldPersistTaps="handled"
            >
              {visibleCategories.map(category => {
                const selected = category.id === selectedCategoryId;
                return (
                  <TouchableOpacity
                    key={category.id}
                    style={[styles.chip, selected && styles.chipSelected]}
                    onPress={() => changeCategory(category.id)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={category.label}
                    accessibilityState={{ selected }}
                  >
                    <Text style={styles.chipEmoji}>{category.emoji}</Text>
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {category.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Separate from the category on purpose: the category is where you
              filed it, the type is what it is — and only the type says how much
              notice its expiry is worth. */}
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Document type</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
              keyboardShouldPersistTaps="handled"
            >
              {DOCUMENT_TYPES.map(({ type, label, emoji }) => {
                const selected = type === documentType;
                return (
                  <TouchableOpacity
                    key={type}
                    style={[styles.chip, selected && styles.chipSelected]}
                    onPress={() => setDocumentType(type)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    accessibilityState={{ selected }}
                  >
                    <Text style={styles.chipEmoji}>{emoji}</Text>
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <Text style={styles.fieldHint}>
              Sets how early its expiry starts warning you.
            </Text>
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Expiry date</Text>
            <TouchableOpacity
              style={styles.input}
              onPress={() => setShowDatePicker(true)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={
                expiryDate ? `Expiry ${formatDisplayDate(expiryDate)}. Change it.` : 'Set an expiry date'
              }
            >
              <View style={styles.dateRow}>
                <Ionicons name="calendar-outline" size={16} color={colors.textMuted} />
                <Text
                  style={[styles.dateValue, !expiryDate && styles.datePlaceholder]}
                  numberOfLines={1}
                >
                  {expiryDate ? formatDisplayDate(expiryDate) : 'No expiry date'}
                </Text>
                {!!expiryDate && (
                  <TouchableOpacity
                    onPress={() => setExpiryDate('')}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel="Clear expiry date"
                  >
                    <Text style={styles.clearIcon}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>
            </TouchableOpacity>
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Emergency number (optional)</Text>
            <TextInput
              style={styles.input}
              value={emergencyNumber}
              onChangeText={setEmergencyNumber}
              placeholder="e.g. +44 800 123 456"
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              autoCapitalize="none"
            />
          </View>

          {/* ---------------- Fields ---------------- */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionLabel}>Details</Text>
            <TouchableOpacity
              onPress={addField}
              hitSlop={8}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Add a field"
            >
              <Text style={styles.sectionAction}>+ Add Field</Text>
            </TouchableOpacity>
          </View>

          {fields.length === 0 ? (
            <Text style={styles.emptyHint}>
              No fields yet. Add the details worth having to hand.
            </Text>
          ) : (
            <View style={styles.fieldList}>
              {fields.map(field => (
                <FieldRow
                  key={field.id}
                  field={field}
                  isEditing={editingFieldId === field.id}
                  onStartEdit={() => setEditingFieldId(field.id)}
                  onChange={updateField}
                  onDelete={() => removeField(field.id)}
                  styles={styles}
                  colors={colors}
                />
              ))}
            </View>
          )}

          {/* ---------------- Images ---------------- */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionLabel}>Attachments</Text>
            <Text style={styles.sectionCount}>{files.length}</Text>
          </View>

          <View style={styles.imageGrid}>
            {files.map(file => (
              <View key={file.id} style={styles.imageTile}>
                {/* A PDF in an <Image> is a blank tile with no error, so a
                    scanned booking gets a stand-in rather than a hole. */}
                {isImageFile(file) ? (
                  <Image source={{ uri: file.uri }} style={styles.image} />
                ) : (
                  <View style={[styles.image, styles.pdfTile]}>
                    <Text style={styles.pdfTileIcon}>📄</Text>
                    <Text style={styles.pdfTileLabel}>PDF</Text>
                  </View>
                )}
                <TouchableOpacity
                  style={styles.imageRemove}
                  onPress={() => removeImage(file.id)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${file.filename}`}
                >
                  <Text style={styles.imageRemoveText}>✕</Text>
                </TouchableOpacity>
              </View>
            ))}

            <TouchableOpacity
              style={[styles.imageTile, styles.addImageTile]}
              onPress={() => {
                addImages().catch(console.error);
              }}
              disabled={isSavingImages}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Add images"
              accessibilityState={{ disabled: isSavingImages }}
            >
              {isSavingImages ? (
                <ActivityIndicator color={colors.contacts} />
              ) : (
                <>
                  <Text style={styles.addImagePlus}>+</Text>
                  <Text style={styles.addImageText}>Add Image</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {/* ---------------- Notes ---------------- */}
          <View style={[styles.field, styles.notesField]}>
            <Text style={styles.fieldLabel}>Notes</Text>
            <TextInput
              style={[styles.input, styles.notesInput]}
              value={notes}
              onChangeText={setNotes}
              placeholder="Any additional notes..."
              placeholderTextColor={colors.textMuted}
              autoCapitalize="sentences"
              multiline
            />
          </View>

          {/* ---------------- Custom expiry warnings ---------------- */}
          <View style={styles.customCard}>
            <TouchableOpacity
              style={styles.customHeader}
              onPress={() => setShowCustomExpiry(v => !v)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={
                showCustomExpiry
                  ? 'Hide custom expiry warnings'
                  : 'Show custom expiry warnings'
              }
              accessibilityState={{ expanded: showCustomExpiry }}
            >
              <Text style={styles.customTitle}>
                {showCustomExpiry ? '▾' : '▸'} Custom expiry warnings
              </Text>

              {/* Expanded, the steppers below already say it in full. */}
              {!showCustomExpiry && (
                <Text
                  style={[styles.customState, !!customThreshold && styles.customStateSet]}
                  numberOfLines={1}
                >
                  {customThreshold
                    ? `Custom: ${customThreshold.warningDays} / ${customThreshold.criticalDays} days`
                    : 'Using global defaults'}
                </Text>
              )}
            </TouchableOpacity>

            {showCustomExpiry && (
              <View style={styles.customBody}>
                <ThresholdStepper
                  label={`${typeMeta.emoji} ${typeMeta.label}`}
                  threshold={activeThreshold}
                  // Touching the steppers at all is the decision to go custom —
                  // "Use global defaults" below is the only way back.
                  onChange={setCustomThreshold}
                />

                <TouchableOpacity
                  style={styles.customResetBtn}
                  onPress={useGlobalDefaults}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Use the global defaults for this document type"
                >
                  <Text style={styles.customResetText}>Use global defaults</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </KeyboardAwareScrollView>
      </KeyboardAvoidingView>

      {showDatePicker && (
        <DateTimePicker
          value={toPickerDate(expiryDate)}
          mode="date"
          display="default"
          onChange={handleDateChange}
        />
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
    scroll: { padding: spacing.xl, paddingBottom: 40 },

    saveText: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.contacts },
    saveTextDisabled: { color: colors.textMuted },

    field: { marginBottom: spacing.lg },
    fieldLabel: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textSecondary,
      marginBottom: 6,
    },
    input: {
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: 14,
      paddingVertical: 10,
      fontFamily: fonts.body,
      fontSize: 14,
      color: colors.textPrimary,
    },

    fieldHint: {
      fontFamily: fonts.body,
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 6,
    },

    chipRow: { gap: spacing.sm, paddingVertical: 2 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
    },
    chipSelected: { backgroundColor: colors.contactsTint, borderColor: colors.contacts },
    // Android clips tall glyphs without an explicit lineHeight.
    chipEmoji: { fontSize: 14, lineHeight: 18 },
    chipText: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondary },
    chipTextSelected: { fontFamily: fonts.bodyMedium, color: colors.contacts },

    dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    dateValue: { flex: 1, fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    datePlaceholder: { color: colors.textMuted },
    clearIcon: { fontSize: 14, color: colors.textMuted },

    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.sm,
      marginBottom: spacing.md,
    },
    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    sectionAction: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.contacts },
    sectionCount: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.textMuted },
    emptyHint: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      marginBottom: spacing.lg,
    },

    fieldList: { gap: spacing.sm, marginBottom: spacing.lg },
    fieldRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
    },
    fieldRowEditing: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.contacts,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
    },
    fieldSummary: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    fieldSummaryLabel: {
      flex: 1,
      fontFamily: fonts.body,
      fontSize: 13,
      color: colors.textMuted,
    },
    fieldSummaryValue: {
      flex: 1,
      textAlign: 'right',
      fontFamily: fonts.body,
      fontSize: 14,
      color: colors.textPrimary,
    },
    fieldSummaryEmpty: { color: colors.textMuted },
    fieldInputs: { flex: 1, minWidth: 0, flexDirection: 'row', gap: spacing.sm },
    fieldInput: {
      flex: 1,
      minWidth: 0,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.sm,
      paddingHorizontal: 10,
      paddingVertical: 8,
      fontFamily: fonts.body,
      fontSize: 13,
      color: colors.textPrimary,
    },
    fieldInputLabel: { color: colors.textSecondary },
    fieldActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    fieldIconBtn: {
      width: 30,
      height: 30,
      borderRadius: radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    fieldIconBtnActive: {
      backgroundColor: colors.wantTint,
      borderWidth: 0.5,
      borderColor: colors.want,
    },
    fieldIconText: { fontSize: 13, lineHeight: 17 },
    fieldDeleteText: { fontSize: 13, lineHeight: 17, color: colors.danger },

    imageGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
    },
    // Percentage width + space-between rather than gap: two 48% tiles always
    // fit, whatever the screen width.
    imageTile: {
      width: '48%',
      aspectRatio: 1,
      borderRadius: radius.md,
      marginBottom: spacing.md,
    },
    image: {
      width: '100%',
      height: '100%',
      borderRadius: radius.md,
      backgroundColor: colors.wash,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
    },
    pdfTile: { alignItems: 'center', justifyContent: 'center', gap: 2 },
    pdfTileIcon: { fontSize: 28 },
    pdfTileLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 10,
      color: colors.textMuted,
      letterSpacing: 0.5,
    },
    imageRemove: {
      position: 'absolute',
      top: -5,
      right: -5,
      width: 22,
      height: 22,
      borderRadius: radius.full,
      backgroundColor: colors.danger,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: colors.bg,
    },
    // Always the dark theme's near-white: this glyph sits on a red fill in both
    // themes, where the light theme's near-black textPrimary is unreadable.
    imageRemoveText: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      lineHeight: 13,
      color: darkColors.textPrimary,
    },
    addImageTile: {
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.contacts,
      backgroundColor: colors.contactsTint,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },
    addImagePlus: {
      fontFamily: fonts.body,
      fontSize: 26,
      lineHeight: 30,
      color: colors.contacts,
    },
    addImageText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.contacts },

    notesField: { marginTop: spacing.sm },
    notesInput: { height: 100, textAlignVertical: 'top', paddingTop: 10 },

    customCard: {
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    customHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingVertical: 4,
    },
    customTitle: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary },
    customState: { flexShrink: 1, fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
    customStateSet: { color: colors.contacts },
    customBody: {
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
      marginTop: spacing.md,
      paddingTop: spacing.lg,
    },
    customResetBtn: { alignSelf: 'flex-start', marginTop: spacing.md },
    customResetText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.contacts },
  });
}
