import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { BottomSheetScrollView, BottomSheetTextInput } from '@gorhom/bottom-sheet';
// BottomSheetTextInput forwards its ref to gesture-handler's TextInput, not
// React Native's — the two aren't interchangeable to the type checker.
import type { TextInput } from 'react-native-gesture-handler';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../../hooks/useTheme';
import { BookingSource } from '../../shared/types';
import { BOOKING_IMPORT_TEMP_KEY } from '../../shared/utils/bookingImport';
import {
  parseAgoda, parseBookingCom, parseBookingConfirmation, parseHostelworld,
} from '../../shared/utils/bookingParser';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';
import { GorhomSheet, GorhomSheetHeader } from './GorhomSheet';

interface BookingImportSheetProps {
  /**
   * Opened from a trip, so that trip is where the booking lands. Undefined from
   * the trips list, where the review screen asks which trip instead.
   */
  preSelectedTripId?: string;
  onClose: () => void;
}

/** The platforms a chip can pin the parse to, in the order they're offered. */
const PLATFORMS: { source: Exclude<BookingSource, 'unknown'>; label: string }[] = [
  { source: 'booking', label: 'Booking.com' },
  { source: 'agoda', label: 'Agoda' },
  { source: 'hostelworld', label: 'Hostelworld' },
];

const TIPS = [
  'Copy the entire email — select all from top to bottom',
  'Include the subject line if possible',
  "Plain text works better than HTML — use 'View source' or a plain text email client if available",
];

/** How long the sheet takes to settle before the paste field is focused. */
const FOCUS_DELAY_MS = 350;

/**
 * Takes a pasted confirmation email and reads a booking out of it.
 *
 * The parse happens here so a hopeless paste can be turned away before it costs
 * the user a screen transition — but nothing is stored beyond the handover key,
 * and the review screen is still where anything becomes a trip stop, an expense
 * or a document.
 */
export function BookingImportSheet({ preSelectedTripId, onClose }: BookingImportSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();

  // `undefined` rather than null, to match the ref type the input declares.
  const inputRef = useRef<TextInput | undefined>(undefined);

  const [text, setText] = useState('');
  /** null means auto-detect, which is right for almost every paste. */
  const [platform, setPlatform] = useState<BookingSource | null>(null);
  const [showTips, setShowTips] = useState(false);

  // Focused once the sheet has settled rather than on mount: focusing mid-
  // animation on Android brings the keyboard up over a sheet that is still
  // moving, and the field lands behind it.
  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  const canParse = text.trim().length > 0;

  const handleParse = useCallback(async () => {
    const pasted = text.trim();
    if (!pasted) return;

    const parsed =
      platform === 'booking'
        ? parseBookingCom(pasted)
        : platform === 'agoda'
          ? parseAgoda(pasted)
          : platform === 'hostelworld'
            ? parseHostelworld(pasted)
            : parseBookingConfirmation(pasted);

    // Nothing named and nothing dated is not a confirmation email — sending it
    // through to a review screen of empty fields would only look broken.
    if (parsed.confidence === 'low' && !parsed.propertyName) {
      Alert.alert(
        'Nothing to import',
        'Could not find booking details in this text. Make sure you copied the full ' +
          'confirmation email including the property name and dates.'
      );
      return;
    }

    try {
      await AsyncStorage.setItem(BOOKING_IMPORT_TEMP_KEY, JSON.stringify(parsed));
    } catch (err) {
      console.error(err);
      Alert.alert("Couldn't start the import", 'Something went wrong preparing this booking.');
      return;
    }

    onClose();
    router.push({
      pathname: '/trip/booking-review',
      params: preSelectedTripId ? { preSelectedTripId } : {},
    });
  }, [onClose, platform, preSelectedTripId, router, text]);

  return (
    <GorhomSheet snapPoints={['85%', '100%']} onClose={onClose} keyboardBlurBehavior="restore">
      <GorhomSheetHeader title="Import Booking Confirmation" onClose={onClose} />

      <BottomSheetScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.instructions}>
          Open your booking confirmation email, select all the text, copy it, and paste it
          below. Works with Booking.com, Agoda, and Hostelworld.
        </Text>

        {/* The sheet's own input: a plain TextInput inside a bottom sheet
            doesn't tell it the keyboard is coming, so the field ends up
            underneath it. */}
        <BottomSheetTextInput
          ref={inputRef}
          style={styles.pasteInput}
          value={text}
          onChangeText={setText}
          placeholder="Paste your booking confirmation text here..."
          placeholderTextColor={colors.textMuted}
          multiline
          textAlignVertical="top"
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Booking confirmation text"
        />

        <Text style={styles.sectionLabel}>Platform (optional)</Text>
        <View style={styles.chipRow}>
          {PLATFORMS.map(({ source, label }) => {
            const active = platform === source;
            return (
              <TouchableOpacity
                key={source}
                style={[styles.chip, active && styles.chipActive]}
                // Tapping the chosen one again goes back to auto-detect, which
                // is otherwise unreachable once a chip has been pressed.
                onPress={() => setPlatform(active ? null : source)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${label}${active ? ', selected' : ''}`}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity
          style={[styles.parseBtn, !canParse && styles.parseBtnOff]}
          onPress={handleParse}
          disabled={!canParse}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canParse }}
        >
          <LinearGradient
            colors={[colors.contacts, colors.route]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.parseBtnFill}
          >
            <Text style={styles.parseBtnText}>Parse Booking</Text>
          </LinearGradient>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.tipsToggle}
          onPress={() => setShowTips(open => !open)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ expanded: showTips }}
        >
          <Text style={styles.tipsToggleText}>Tips for best results</Text>
          <Text style={styles.tipsChevron}>{showTips ? '▲' : '▼'}</Text>
        </TouchableOpacity>

        {showTips && (
          <View style={styles.tips}>
            {TIPS.map(tip => (
              <Text key={tip} style={styles.tipText}>• {tip}</Text>
            ))}
          </View>
        )}
      </BottomSheetScrollView>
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

    pasteInput: {
      minHeight: 160,
      maxHeight: 280,
      backgroundColor: colors.inputBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      padding: 14,
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 19,
      color: colors.textPrimary,
    },

    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginTop: spacing.lg,
      marginBottom: spacing.sm,
    },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    chip: {
      minHeight: 40,
      justifyContent: 'center',
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.full,
      paddingHorizontal: 14,
    },
    chipActive: { backgroundColor: colors.contactsTint, borderColor: colors.contacts },
    chipText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textSecondary },
    chipTextActive: { color: colors.contacts, fontWeight: '600' },

    parseBtn: { marginTop: spacing.xl, borderRadius: radius.full, overflow: 'hidden' },
    parseBtnOff: { opacity: 0.4 },
    parseBtnFill: { minHeight: 50, alignItems: 'center', justifyContent: 'center' },
    // Always the dark theme's near-white: this label sits on the gradient in
    // both themes, where the light theme's near-black would be lost.
    parseBtnText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 15,
      color: darkColors.textPrimary,
      fontWeight: '600',
    },

    tipsToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: 44,
      marginTop: spacing.sm,
    },
    tipsToggleText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textSecondary },
    tipsChevron: { fontSize: 9, color: colors.textMuted },
    tips: { gap: 6, paddingBottom: spacing.sm },
    tipText: { fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.textMuted },
  });
}
