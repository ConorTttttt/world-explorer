import { ReactNode, useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import * as LocalAuthentication from 'expo-local-authentication';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { DataSheet } from '../../components/sheets/DataSheet';
import { CurrencyPicker } from '../../components/ui/CurrencyPicker';
import { clearNominatimCache } from '../../shared/utils/nominatim';
import { useVaultSettings } from '../../hooks/useVault';
import { useModelProjector, useModelWeights } from '../../hooks/useLlamaModel';
import { useUserSettings } from '../../hooks/useExpenses';
import { useTheme } from '../../hooks/useTheme';
import { formatBytes } from '../../shared/utils/modelFiles';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

/** Falls back to the app.json version if the manifest isn't available. */
const APP_VERSION = Constants.expoConfig?.version ?? '1.0.0';

type Styles = ReturnType<typeof createStyles>;

function Section({ label, children, styles }: {
  label: string;
  children: ReactNode;
  styles: Styles;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>{label}</Text>
      <View style={styles.rows}>{children}</View>
    </View>
  );
}

/**
 * One glass row. With `onPress` it's a link and shows a chevron; with `toggle`
 * it's a switch; with neither it's a static read-out (the version) and shows
 * its value instead. `stacked` puts the value on its own line and combines with
 * any of the three.
 */
function SettingsRow({ label, icon, onPress, value, toggle, muted, stacked, styles }: {
  label: string;
  /** Leading emoji, for the rows that earn one. */
  icon?: string;
  onPress?: () => void;
  value?: string;
  toggle?: { value: boolean; onValueChange: (next: boolean) => void };
  /** Renders the label in the muted tone — for secondary maintenance actions. */
  muted?: boolean;
  /** Puts the value under the label instead of beside it, for values too long
   * to share a line. */
  stacked?: boolean;
  styles: Styles;
}) {
  const { colors } = useTheme();

  if (stacked) {
    const stackedBody = (
      <>
        <View style={styles.rowStackedLabel}>
          {!!icon && <Text style={styles.rowIcon}>{icon}</Text>}
          <Text style={[styles.rowLabel, styles.rowStackedTitle]}>{label}</Text>
          {/* Only a link earns a chevron — the attribution rows are read-outs. */}
          {!!onPress && <Text style={styles.rowChevron}>›</Text>}
        </View>
        <Text style={styles.rowValue}>{value}</Text>
      </>
    );

    // A stacked row used to render as a plain View whatever it was given, which
    // quietly swallowed onPress and left the row looking like a link that did
    // nothing when tapped.
    if (!onPress) return <View style={[styles.row, styles.rowStacked]}>{stackedBody}</View>;

    return (
      <TouchableOpacity
        style={[styles.row, styles.rowStacked]}
        onPress={onPress}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={value ? `${label}, ${value}` : label}
      >
        {stackedBody}
      </TouchableOpacity>
    );
  }

  const body = (
    <>
      {!!icon && <Text style={styles.rowIcon}>{icon}</Text>}
      <Text style={[styles.rowLabel, muted && styles.rowLabelMuted]}>{label}</Text>
      {toggle ? (
        <Switch
          value={toggle.value}
          onValueChange={toggle.onValueChange}
          trackColor={{ false: colors.wash, true: colors.contactsTint }}
          thumbColor={toggle.value ? colors.contacts : colors.textMuted}
          ios_backgroundColor={colors.wash}
          accessibilityLabel={label}
        />
      ) : onPress ? (
        <View style={styles.rowTrailing}>
          {!!value && <Text style={styles.rowValue} numberOfLines={1}>{value}</Text>}
          <Text style={styles.rowChevron}>›</Text>
        </View>
      ) : (
        <Text style={styles.rowValue}>{value}</Text>
      )}
    </>
  );

  if (!onPress) return <View style={styles.row}>{body}</View>;

  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {body}
    </TouchableOpacity>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [vaultSettings, setVaultSettings] = useVaultSettings();
  const [userSettings, setUserSettings] = useUserSettings();
  const home = userSettings.homeLocation;

  const [weights] = useModelWeights();
  const [projector] = useModelProjector();

  const [showData, setShowData] = useState(false);
  const [showCurrencies, setShowCurrencies] = useState(false);

  /**
   * Says which half is installed rather than just "on", because the two do
   * different things: weights alone read text, and photos need the projector
   * as well.
   */
  const modelStatus = !weights
    ? 'Not installed'
    : projector
      ? `${formatBytes(weights.sizeBytes + projector.sizeBytes)} · text and photos`
      : `${formatBytes(weights.sizeBytes)} · text only`;

  /**
   * Turning the lock on is refused when there's nothing to unlock it with —
   * a switch that stays on while the vault opens freely reads as broken.
   * Turning it off never checks.
   */
  const setBiometricEnabled = useCallback(
    async (next: boolean) => {
      if (next) {
        const [hasHardware, isEnrolled] = await Promise.all([
          LocalAuthentication.hasHardwareAsync(),
          LocalAuthentication.isEnrolledAsync(),
        ]);

        if (!hasHardware || !isEnrolled) {
          Alert.alert(
            'Biometrics unavailable',
            hasHardware
              ? 'Add a fingerprint or face unlock in your device settings first.'
              : "This device doesn't support biometric unlock.",
          );
          return;
        }
      }

      setVaultSettings(prev => ({ ...prev, biometricEnabled: next }));
    },
    [setVaultSettings]
  );

  /**
   * Drops the stored Nominatim lookups. Nothing is lost by it — the bundled
   * cities are untouched and anything cleared is refetched when searched for
   * again — so it clears without confirming.
   */
  const clearCityCache = useCallback(() => {
    clearNominatimCache()
      .then(() => Alert.alert('City search cache cleared.'))
      .catch(() => Alert.alert("Couldn't clear the city search cache."));
  }, []);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title="Settings" onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Section label="Home Location" styles={styles}>
          <SettingsRow
            label="Home Location"
            icon="🏠"
            value={home ? `${home.label}, ${home.countryName}` : userSettings.homeCity || 'Not set'}
            onPress={() => router.push('/settings/home')}
            styles={styles}
          />
        </Section>

        <Section label="Money" styles={styles}>
          <SettingsRow
            label="Default currency"
            icon="💱"
            value={userSettings.homeCurrency}
            onPress={() => setShowCurrencies(open => !open)}
            styles={styles}
          />
          {showCurrencies && (
            <View style={styles.currencyChooser}>
              <CurrencyPicker
                value={userSettings.homeCurrency}
                onChange={currency => {
                  setUserSettings(prev => ({ ...prev, homeCurrency: currency }));
                  setShowCurrencies(false);
                }}
              />
              <Text style={styles.currencyHint}>
                Used for trips without their own budget currency. Trips with a
                separate currency keep their existing totals and budgets.
              </Text>
            </View>
          )}
        </Section>

        <Section label="Security & Documents" styles={styles}>
          <SettingsRow
            label="Document Vault"
            icon="🔒"
            onPress={() => router.push('/settings/vault')}
            styles={styles}
          />
          <SettingsRow
            label="Biometric Lock"
            toggle={{
              value: vaultSettings.biometricEnabled,
              onValueChange: next => {
                setBiometricEnabled(next).catch(console.error);
              },
            }}
            styles={styles}
          />
        </Section>

        <Section label="Document Scanning" styles={styles}>
          <SettingsRow
            label="On-device Model"
            icon="🧠"
            value={modelStatus}
            stacked
            onPress={() => router.push('/settings/model')}
            styles={styles}
          />
        </Section>

        <Section label="Packing" styles={styles}>
          <SettingsRow
            label="Manage Sub-lists"
            onPress={() => router.push('/settings/sublists')}
            styles={styles}
          />
          <SettingsRow
            label="Manage Preset Lists"
            onPress={() => router.push('/settings/presets')}
            styles={styles}
          />
        </Section>

        <Section label="Data" styles={styles}>
          {/* One row rather than two: the sheet does both, and export and import
              are the same conversation about the same backup file. */}
          <SettingsRow
            label="Backup & Restore"
            icon="💾"
            value="Export or import everything"
            onPress={() => setShowData(true)}
            styles={styles}
          />
        </Section>

        <Section label="About" styles={styles}>
          <SettingsRow label="Version" value={APP_VERSION} styles={styles} />
          {/* Both datasets require visible attribution under their licences —
              GeoNames CC BY 4.0, and Nominatim's usage policy. */}
          <SettingsRow
            label="City data"
            icon="🌐"
            value="GeoNames (CC BY 4.0) + OpenStreetMap Nominatim"
            stacked
            styles={styles}
          />
          <SettingsRow
            label="Clear city search cache"
            onPress={clearCityCache}
            muted
            styles={styles}
          />
        </Section>
      </ScrollView>

      {showData && <DataSheet onClose={() => setShowData(false)} />}
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    scroll: { padding: spacing.xl, paddingBottom: 40 },
    section: { marginBottom: spacing.xl },
    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.md,
    },
    rows: { gap: spacing.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: 15,
    },
    // Android clips tall glyphs without an explicit lineHeight.
    rowIcon: { fontSize: 16, lineHeight: 20 },
    // flex:1 so the label takes the slack and pins the trailing control right.
    rowLabel: { flex: 1, fontFamily: fonts.body, fontSize: 14, color: colors.textPrimary },
    rowLabelMuted: { color: colors.textMuted },
    // Column layout, so a long value gets the row's full width to wrap into.
    rowStacked: { flexDirection: 'column', alignItems: 'stretch', gap: spacing.xs },
    rowStackedLabel: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    // Takes the free width so a chevron, when there is one, sits at the edge
    // rather than butting up against the label.
    rowStackedTitle: { flex: 1 },
    rowChevron: { fontSize: 18, lineHeight: 20, color: colors.textMuted },
    rowTrailing: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
    rowValue: { flexShrink: 1, fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },
    currencyChooser: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
    currencyHint: {
      fontFamily: fonts.body, fontSize: 11, lineHeight: 16,
      color: colors.textMuted, marginTop: spacing.xs,
    },
  });
}
