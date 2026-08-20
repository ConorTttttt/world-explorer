import { useCallback, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { ExpiryThreshold } from '../../shared/types';
import { isThresholdValid } from '../../shared/utils/vault';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

/** Days can't sensibly run past this, and the row has to stay one line. */
const MAX_DAYS = 999;
const MIN_DAYS = 1;

/** How long a press has to be held before it starts repeating, and how fast. */
const REPEAT_DELAY_MS = 400;
const REPEAT_INTERVAL_MS = 150;

interface ThresholdStepperProps {
  threshold: ExpiryThreshold;
  onChange: (threshold: ExpiryThreshold) => void;
  label: string;
}

type Styles = ReturnType<typeof createStyles>;

/* -------------------------------------------------------------------------- */

function StepButton({ glyph, onStep, disabled, accessibilityLabel, styles }: {
  glyph: string;
  onStep: () => void;
  disabled: boolean;
  accessibilityLabel: string;
  styles: Styles;
}) {
  const repeatTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatInterval = useRef<ReturnType<typeof setInterval> | null>(null);

  // The handler is re-created on every render — a repeat that outlived one
  // would keep calling a stale onStep and step from stale values forever.
  const stepRef = useRef(onStep);
  stepRef.current = onStep;

  const stopRepeating = useCallback(() => {
    if (repeatTimer.current) clearTimeout(repeatTimer.current);
    if (repeatInterval.current) clearInterval(repeatInterval.current);
    repeatTimer.current = null;
    repeatInterval.current = null;
  }, []);

  // Lifting a finger fires onPressOut, but unmounting mid-hold — the reset
  // button swapping the row out from under it — does not. Nor does hitting the
  // limit mid-hold, which disables the button under the finger.
  useEffect(() => {
    if (disabled) stopRepeating();
  }, [disabled, stopRepeating]);

  useEffect(() => stopRepeating, [stopRepeating]);

  const startRepeating = useCallback(() => {
    stopRepeating();
    repeatTimer.current = setTimeout(() => {
      repeatInterval.current = setInterval(() => stepRef.current(), REPEAT_INTERVAL_MS);
    }, REPEAT_DELAY_MS);
  }, [stopRepeating]);

  return (
    <TouchableOpacity
      style={[styles.stepBtn, disabled && styles.stepBtnDisabled]}
      // The single step happens on press-in, so the first tap of a hold counts
      // and the repeat picks up from there rather than replaying it.
      onPressIn={() => {
        if (disabled) return;
        onStep();
        startRepeating();
      }}
      onPressOut={stopRepeating}
      disabled={disabled}
      hitSlop={6}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
    >
      <Text style={[styles.stepBtnText, disabled && styles.stepBtnTextDisabled]}>
        {glyph}
      </Text>
    </TouchableOpacity>
  );
}

function StepperRow({ label, value, onDecrement, onIncrement, canDecrement, canIncrement, styles }: {
  label: string;
  value: number;
  onDecrement: () => void;
  onIncrement: () => void;
  canDecrement: boolean;
  canIncrement: boolean;
  styles: Styles;
}) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel} numberOfLines={1}>{label}</Text>

      <View style={styles.controls}>
        <StepButton
          glyph="−"
          onStep={onDecrement}
          disabled={!canDecrement}
          accessibilityLabel={`Decrease ${label}, currently ${value} days`}
          styles={styles}
        />
        <Text style={styles.value} numberOfLines={1}>
          {value} <Text style={styles.valueUnit}>days</Text>
        </Text>
        <StepButton
          glyph="+"
          onStep={onIncrement}
          disabled={!canIncrement}
          accessibilityLabel={`Increase ${label}, currently ${value} days`}
          styles={styles}
        />
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */

/**
 * The amber/red pair for one set of expiry warnings. Stateless: every step
 * reports a whole new threshold, so the caller decides what to persist.
 *
 * The two values are kept apart by the buttons themselves — warning can't be
 * stepped down onto critical, and critical can't be stepped up onto warning —
 * so the only way to see the validation message below is to arrive with a
 * crossed-over pair already stored.
 */
export function ThresholdStepper({ threshold, onChange, label }: ThresholdStepperProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { warningDays, criticalDays } = threshold;

  // The bounds are enforced here rather than only by the buttons' disabled
  // state: a held button repeats on a timer, and the timer would happily step
  // straight past a limit the finger never lifted off.
  const stepWarning = (delta: number) => {
    const next = warningDays + delta;
    if (next < MIN_DAYS || next > MAX_DAYS || next <= criticalDays) return;
    onChange({ ...threshold, warningDays: next });
  };

  const stepCritical = (delta: number) => {
    const next = criticalDays + delta;
    if (next < MIN_DAYS || next > MAX_DAYS || next >= warningDays) return;
    onChange({ ...threshold, criticalDays: next });
  };

  return (
    <View>
      <Text style={styles.label}>{label}</Text>

      <StepperRow
        label="Amber warning"
        value={warningDays}
        onDecrement={() => stepWarning(-1)}
        onIncrement={() => stepWarning(1)}
        // Stepping down onto the critical day count would leave the pair with
        // nothing between them — amber would never show.
        canDecrement={warningDays > MIN_DAYS && warningDays - 1 > criticalDays}
        canIncrement={warningDays < MAX_DAYS}
        styles={styles}
      />

      <StepperRow
        label="Red critical"
        value={criticalDays}
        onDecrement={() => stepCritical(-1)}
        onIncrement={() => stepCritical(1)}
        canDecrement={criticalDays > MIN_DAYS}
        canIncrement={criticalDays < MAX_DAYS && criticalDays + 1 < warningDays}
        styles={styles}
      />

      {!isThresholdValid(threshold) && (
        <Text style={styles.warning} accessibilityLiveRegion="polite">
          ⚠️ Warning threshold must be greater than the critical threshold
        </Text>
      )}
    </View>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    // A real header rather than a tiny caption: it's the only thing naming
    // which document type the two rows underneath belong to.
    label: {
      fontFamily: fonts.headingMedium,
      fontSize: 15,
      color: colors.textPrimary,
      marginBottom: spacing.md,
    },

    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingVertical: 6,
    },
    rowLabel: { flex: 1, minWidth: 0, fontFamily: fonts.body, fontSize: 14, color: colors.textSecondary },

    controls: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    stepBtn: {
      width: 32,
      height: 32,
      borderRadius: radius.full,
      backgroundColor: colors.glassLight,
      borderWidth: 0.5,
      borderColor: colors.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepBtnDisabled: { opacity: 0.4 },
    stepBtnText: {
      width: 32,
      fontFamily: fonts.bodyMedium,
      fontSize: 17,
      lineHeight: 32,
      color: colors.textPrimary,
      textAlign: 'center',
      textAlignVertical: 'center',
      includeFontPadding: false,
    },
    stepBtnTextDisabled: { color: colors.textMuted },

    // Fixed width so the row doesn't jitter as the count crosses 9, 99, 999.
    value: {
      width: 74,
      textAlign: 'center',
      fontFamily: fonts.headingMedium,
      fontSize: 16,
      color: colors.textPrimary,
    },
    valueUnit: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },

    warning: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.want,
      marginTop: spacing.sm,
    },
  });
}
