import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
  Linking, Alert, Animated, KeyboardAvoidingView, Platform,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { ScreenHeader } from '../../../components/ui/ScreenHeader';
import { EMPTY_EMERGENCY_CARD, useEmergencyCard } from '../../../hooks/useVault';
import { useTheme } from '../../../hooks/useTheme';
import { EmergencyCard } from '../../../shared/types';
import { emergencyCardText, isEmergencyCardEmpty } from '../../../shared/utils/vault';
import { ColorTokens, fonts, radius, spacing } from '../../../theme';

const TOAST_VISIBLE_MS = 1400;

/** Every field on the card is a string, so one key type covers all of them. */
type CardField = keyof EmergencyCard;

/** What a first responder looks for first — an empty one raises the banner. */
const CRITICAL_FIELDS: CardField[] = ['bloodType', 'allergies'];

interface MedicalSpec {
  key: CardField;
  /** Emoji included: it's what makes each line findable at a glance. */
  label: string;
  placeholder: string;
  multiline: boolean;
  /** Amber, for the line that must not be missed. */
  accent?: boolean;
  /** Shown even when blank, rather than only once filled in. */
  alwaysShow?: boolean;
}

const MEDICAL_FIELDS: MedicalSpec[] = [
  {
    key: 'bloodType',
    label: '🩸 Blood Type',
    placeholder: 'e.g. O+',
    multiline: false,
    alwaysShow: true,
  },
  {
    key: 'allergies',
    label: '⚠️ Allergies',
    placeholder: 'e.g. Penicillin, Peanuts — None if none',
    multiline: true,
    accent: true,
  },
  {
    key: 'medications',
    label: '💊 Medications',
    placeholder: 'e.g. Metformin 500mg twice daily — None if none',
    multiline: true,
  },
  {
    key: 'medicalNotes',
    label: '📋 Medical Notes',
    placeholder: 'Any conditions a doctor should know about',
    multiline: true,
  },
];

interface ContactSpec {
  title: string;
  nameKey: CardField;
  relationKey: CardField;
  phoneKey: CardField;
}

const CONTACTS: ContactSpec[] = [
  {
    title: 'Primary',
    nameKey: 'emergencyContactName',
    relationKey: 'emergencyContactRelation',
    phoneKey: 'emergencyContactPhone',
  },
  {
    title: 'Secondary',
    nameKey: 'secondaryContactName',
    relationKey: 'secondaryContactRelation',
    phoneKey: 'secondaryContactPhone',
  },
];

function hasContact(values: EmergencyCard, spec: ContactSpec): boolean {
  return [spec.nameKey, spec.relationKey, spec.phoneKey].some(key => values[key].trim() !== '');
}

type Styles = ReturnType<typeof createStyles>;

/* -------------------------------------------------------------------------- */

function MedicalRow({ spec, value, isEditing, onChange, styles, colors }: {
  spec: MedicalSpec;
  value: string;
  isEditing: boolean;
  onChange: (next: string) => void;
  styles: Styles;
  colors: ColorTokens;
}) {
  if (isEditing) {
    return (
      <View>
        <Text style={styles.editLabel}>{spec.label}</Text>
        <TextInput
          style={[styles.input, spec.multiline && styles.inputMultiline]}
          value={value}
          onChangeText={onChange}
          placeholder={spec.placeholder}
          placeholderTextColor={colors.textMuted}
          multiline={spec.multiline}
          // A blood type is written O+, not o+.
          autoCapitalize={spec.key === 'bloodType' ? 'characters' : 'sentences'}
        />
      </View>
    );
  }

  return (
    <Text style={styles.medicalLine} selectable>
      <Text style={styles.medicalLabel}>{spec.label}: </Text>
      <Text
        style={[
          styles.medicalValue,
          spec.accent && styles.medicalValueAccent,
          !value && styles.medicalValueEmpty,
        ]}
      >
        {value || 'Not set'}
      </Text>
    </Text>
  );
}

function PhoneRow({ phone, onCall, styles }: {
  phone: string;
  onCall: () => void;
  styles: Styles;
}) {
  return (
    <TouchableOpacity
      style={styles.phoneRow}
      onPress={onCall}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`Call ${phone}`}
    >
      <Text style={styles.phoneIcon}>📞</Text>
      <Text style={styles.phoneNumber} numberOfLines={1}>{phone}</Text>
      <Text style={styles.chevron}>›</Text>
    </TouchableOpacity>
  );
}

function ContactBlock({ spec, values, isEditing, onChange, onCall, styles, colors }: {
  spec: ContactSpec;
  values: EmergencyCard;
  isEditing: boolean;
  onChange: (key: CardField, next: string) => void;
  onCall: (phone: string) => void;
  styles: Styles;
  colors: ColorTokens;
}) {
  const name = values[spec.nameKey];
  const relation = values[spec.relationKey];
  const phone = values[spec.phoneKey];

  if (isEditing) {
    return (
      <View style={styles.contactBlock}>
        <Text style={styles.contactTitle}>{spec.title}</Text>

        <Text style={styles.editLabel}>Name</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={next => onChange(spec.nameKey, next)}
          placeholder="Full name"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="words"
        />

        <Text style={[styles.editLabel, styles.editLabelStacked]}>Relationship</Text>
        <TextInput
          style={styles.input}
          value={relation}
          onChangeText={next => onChange(spec.relationKey, next)}
          placeholder="e.g. Mother, Partner"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="words"
        />

        <Text style={[styles.editLabel, styles.editLabelStacked]}>Phone number</Text>
        <TextInput
          style={styles.input}
          value={phone}
          onChangeText={next => onChange(spec.phoneKey, next)}
          placeholder="e.g. +44 7700 900123"
          placeholderTextColor={colors.textMuted}
          keyboardType="phone-pad"
          autoCapitalize="none"
        />
      </View>
    );
  }

  return (
    <View style={styles.contactBlock}>
      <Text style={styles.contactTitle}>{spec.title}</Text>
      <Text style={styles.contactName} selectable>{name || 'No name saved'}</Text>
      {!!relation && <Text style={styles.contactRelation}>{relation}</Text>}
      {phone ? (
        <PhoneRow phone={phone} onCall={() => onCall(phone)} styles={styles} />
      ) : (
        <Text style={styles.contactEmpty}>No number saved</Text>
      )}
    </View>
  );
}

/* -------------------------------------------------------------------------- */

export default function EmergencyCardScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [stored, setStored, isLoaded] = useEmergencyCard();

  // A card stored before a field existed is missing that key outright, so every
  // read goes through a copy backfilled from the empty card rather than risking
  // `.trim()` on undefined.
  const card = useMemo<EmergencyCard>(
    () => ({ ...EMPTY_EMERGENCY_CARD, ...stored }),
    [stored]
  );

  /** Non-null only while editing — it doubles as the mode flag. */
  const [draft, setDraft] = useState<EmergencyCard | null>(null);
  const isEditing = draft !== null;
  const values = draft ?? card;

  const [toast, setToast] = useState<string | null>(null);
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const showToast = useCallback(
    (message: string) => {
      // Re-copying while a toast is up restarts its life rather than stacking a
      // second fade-out that would cut the new one short.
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

  const updateDraft = useCallback((key: CardField, next: string) => {
    setDraft(prev => (prev ? { ...prev, [key]: next } : prev));
  }, []);

  const saveDraft = useCallback(() => {
    if (!draft) return;

    const trimmed = { ...draft };
    (Object.keys(trimmed) as CardField[]).forEach(key => {
      trimmed[key] = trimmed[key].trim();
    });

    setStored(trimmed);
    setDraft(null);
  }, [draft, setStored]);

  const handleBack = useCallback(() => {
    // There's no separate Save, so leaving mid-edit has to keep what was typed
    // rather than silently binning it.
    saveDraft();
    router.back();
  }, [router, saveDraft]);

  const callNumber = useCallback((number: string) => {
    // Spaces and brackets are fine for a human but not in a tel: URL.
    const dialable = number.replace(/[^\d+*#]/g, '');
    if (!dialable) return;

    Linking.openURL(`tel:${dialable}`).catch(() => {
      Alert.alert('Could not open dialler', `Call ${number} manually.`);
    });
  }, []);

  const copyCard = useCallback(() => {
    if (isEmergencyCardEmpty(card)) {
      showToast('Nothing to copy yet');
      return;
    }

    // Toast only once the write has actually landed, so "Copied" can't claim
    // something that failed.
    Clipboard.setStringAsync(emergencyCardText(card))
      .then(() => showToast('Copied'))
      .catch(() => showToast('Could not copy'));
  }, [card, showToast]);

  const isIncomplete = CRITICAL_FIELDS.some(key => card[key].trim() === '');
  // Only the saved card can be judged incomplete — while editing, the banner
  // would be arguing with what's being typed a field below it.
  const showBanner = isIncomplete && !isEditing;
  const showSecondary = isEditing || hasContact(card, CONTACTS[1]);
  const hasPrimary = hasContact(card, CONTACTS[0]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="Emergency Card"
        onBack={handleBack}
        right={
          <TouchableOpacity
            // Until the first read lands the card is just the empty seed, and
            // editing from that would persist blanks over what's stored.
            onPress={isEditing ? saveDraft : () => setDraft(card)}
            disabled={!isLoaded}
            hitSlop={8}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={
              isEditing ? 'Save and finish editing' : 'Edit your emergency card'
            }
            accessibilityState={{ disabled: !isLoaded }}
          >
            <Text style={[styles.editText, !isLoaded && styles.editTextDisabled]}>
              {isEditing ? 'Done' : 'Edit'}
            </Text>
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
          <View style={styles.hero}>
            <Text style={styles.heroEmoji}>🆘</Text>
            <Text style={styles.heroTitle}>Emergency Card</Text>
          </View>

          {showBanner && (
            <View style={styles.banner} accessibilityRole="alert">
              <Text style={styles.bannerText}>
                ⚠️ Complete your emergency card — this information could save your life
              </Text>
            </View>
          )}

          {/* ---------------- Medical ---------------- */}
          <Text style={styles.sectionLabel}>Medical</Text>
          <View style={styles.medicalCard}>
            {MEDICAL_FIELDS.filter(
              spec => isEditing || spec.alwaysShow || values[spec.key].trim() !== ''
            ).map(spec => (
              <MedicalRow
                key={spec.key}
                spec={spec}
                value={values[spec.key]}
                isEditing={isEditing}
                onChange={next => updateDraft(spec.key, next)}
                styles={styles}
                colors={colors}
              />
            ))}
          </View>

          {/* ---------------- Contacts ---------------- */}
          <Text style={styles.sectionLabel}>Emergency Contacts</Text>
          <View style={styles.card}>
            {!isEditing && !hasPrimary ? (
              <Text style={styles.contactEmpty}>
                No emergency contact set. Tap Edit to add one.
              </Text>
            ) : (
              <ContactBlock
                spec={CONTACTS[0]}
                values={values}
                isEditing={isEditing}
                onChange={updateDraft}
                onCall={callNumber}
                styles={styles}
                colors={colors}
              />
            )}

            {showSecondary && (
              <>
                <View style={styles.divider} />
                <ContactBlock
                  spec={CONTACTS[1]}
                  values={values}
                  isEditing={isEditing}
                  onChange={updateDraft}
                  onCall={callNumber}
                  styles={styles}
                  colors={colors}
                />
              </>
            )}
          </View>

          {/* ---------------- Share ---------------- */}
          {!isEditing && (
            <>
              <Text style={styles.sectionLabel}>Share Emergency Info</Text>
              <TouchableOpacity
                style={styles.shareRow}
                onPress={copyCard}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Copy your emergency card to the clipboard"
              >
                <Text style={styles.shareText}>📋 Copy to clipboard</Text>
              </TouchableOpacity>
            </>
          )}
        </KeyboardAwareScrollView>
      </KeyboardAvoidingView>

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
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
    scroll: { padding: spacing.xl, paddingBottom: 40 },

    editText: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.contacts },
    editTextDisabled: { color: colors.textMuted },

    hero: { alignItems: 'center', marginBottom: spacing.xl },
    // Android clips tall glyphs without an explicit lineHeight.
    heroEmoji: { fontSize: 52, lineHeight: 62 },
    heroTitle: {
      fontFamily: fonts.heading,
      fontSize: 26,
      color: colors.textPrimary,
      marginTop: spacing.xs,
    },

    banner: {
      backgroundColor: colors.danger + '18',
      borderWidth: 1,
      borderColor: colors.danger + '55',
      borderRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      marginBottom: spacing.xl,
    },
    bannerText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 15,
      lineHeight: 22,
      color: colors.danger,
    },

    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 12,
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
      padding: spacing.lg,
      marginBottom: spacing.xl,
    },
    // Red-edged: this is the block someone else reads off the screen.
    medicalCard: {
      backgroundColor: colors.cardBg,
      borderWidth: 1,
      borderColor: colors.danger + '44',
      borderRadius: radius.lg,
      padding: spacing.lg,
      gap: spacing.md,
      marginBottom: spacing.xl,
    },
    divider: { height: 0.5, backgroundColor: colors.hairline, marginVertical: spacing.lg },

    medicalLine: { fontSize: 18, lineHeight: 26 },
    medicalLabel: { fontFamily: fonts.bodyMedium, color: colors.textSecondary },
    medicalValue: { fontFamily: fonts.bodyBold, color: colors.textPrimary },
    medicalValueAccent: { color: colors.want },
    medicalValueEmpty: { fontFamily: fonts.body, color: colors.textMuted },

    contactBlock: { gap: 2 },
    contactTitle: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textMuted,
      marginBottom: 6,
    },
    contactName: { fontFamily: fonts.headingMedium, fontSize: 18, color: colors.textPrimary },
    contactRelation: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondary },
    contactEmpty: { fontFamily: fonts.body, fontSize: 14, color: colors.textMuted },

    phoneRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.visitedTint,
      borderWidth: 0.5,
      borderColor: colors.visited,
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: 12,
      marginTop: spacing.md,
    },
    phoneIcon: { fontSize: 20, lineHeight: 26 },
    phoneNumber: { flex: 1, minWidth: 0, fontFamily: fonts.heading, fontSize: 20, color: colors.visited },
    chevron: { fontSize: 18, lineHeight: 20, color: colors.textMuted },

    editLabel: {
      fontFamily: fonts.body,
      fontSize: 13,
      color: colors.textSecondary,
      marginBottom: 6,
    },
    editLabelStacked: { marginTop: spacing.md },
    input: {
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: 14,
      paddingVertical: 10,
      fontFamily: fonts.body,
      fontSize: 15,
      color: colors.textPrimary,
    },
    inputMultiline: { minHeight: 76, textAlignVertical: 'top', paddingTop: 10 },

    shareRow: {
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      paddingVertical: 14,
    },
    shareText: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.textPrimary },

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
  });
}
