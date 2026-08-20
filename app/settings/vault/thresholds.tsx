import { useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../../../components/ui/ScreenHeader';
import { ThresholdStepper } from '../../../components/ui/ThresholdStepper';
import { useVaultSettings } from '../../../hooks/useVault';
import { useTheme } from '../../../hooks/useTheme';
import { DocumentType, ExpiryThreshold } from '../../../shared/types';
import {
  DEFAULT_THRESHOLDS, DOCUMENT_TYPES, defaultThresholds,
} from '../../../shared/utils/vault';
import { ColorTokens, fonts, radius, spacing } from '../../../theme';

function isDefault(type: DocumentType, threshold: ExpiryThreshold): boolean {
  const fallback = DEFAULT_THRESHOLDS[type];
  return (
    threshold.warningDays === fallback.warningDays &&
    threshold.criticalDays === fallback.criticalDays
  );
}

export default function ExpiryThresholdsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [settings, setSettings] = useVaultSettings();

  /** Settings stored before this feature existed have no thresholds at all. */
  const thresholdFor = useCallback(
    (type: DocumentType): ExpiryThreshold =>
      settings.expiryThresholds?.[type] ?? DEFAULT_THRESHOLDS[type],
    [settings.expiryThresholds]
  );

  // Every step writes straight through — there's no Save on this screen, and a
  // functional update keeps a fast run of taps from dropping any of them.
  const updateThreshold = useCallback(
    (type: DocumentType, next: ExpiryThreshold) => {
      setSettings(prev => ({
        ...prev,
        expiryThresholds: { ...prev.expiryThresholds, [type]: next },
      }));
    },
    [setSettings]
  );

  const resetAll = useCallback(() => {
    Alert.alert(
      'Reset all warning thresholds to defaults?',
      'This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () =>
            setSettings(prev => ({ ...prev, expiryThresholds: defaultThresholds() })),
        },
      ]
    );
  }, [setSettings]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="Expiry Warning Settings"
        onBack={() => router.back()}
        right={
          <TouchableOpacity
            onPress={resetAll}
            hitSlop={8}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Reset every document type to its default thresholds"
          >
            <Text style={styles.resetAllText}>Reset All</Text>
          </TouchableOpacity>
        }
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.intro}>
          How much notice each kind of document gives before it expires. Amber
          warns early; red means act now.
        </Text>

        {DOCUMENT_TYPES.map(({ type, label, emoji }) => {
          const threshold = thresholdFor(type);
          const atDefault = isDefault(type, threshold);

          return (
            <View key={type} style={styles.card}>
              <ThresholdStepper
                label={`${emoji} ${label}`}
                threshold={threshold}
                onChange={next => updateThreshold(type, next)}
              />

              <TouchableOpacity
                style={styles.resetRow}
                onPress={() => updateThreshold(type, { ...DEFAULT_THRESHOLDS[type] })}
                disabled={atDefault}
                hitSlop={6}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`Reset ${label} to its default thresholds`}
                accessibilityState={{ disabled: atDefault }}
              >
                <Text style={[styles.resetText, atDefault && styles.resetTextDisabled]}>
                  {atDefault ? 'Default' : 'Reset to default'}
                </Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    scroll: { padding: spacing.xl, paddingBottom: 40 },

    resetAllText: { fontFamily: fonts.bodyMedium, fontSize: 15, color: colors.danger },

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
      marginBottom: spacing.md,
    },

    resetRow: { alignSelf: 'flex-end', marginTop: spacing.sm },
    resetText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.contacts },
    resetTextDisabled: { color: colors.textMuted },
  });
}
