import { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useTheme } from '../../hooks/useTheme';
import { ImportSource } from '../../shared/utils/bankImportFile';
import { ColorTokens, fonts, radius, spacing } from '../../theme';
import { GorhomSheet, GorhomSheetHeader } from './GorhomSheet';

interface ImportSourceSheetProps {
  onSelect: (source: ImportSource) => void;
  onClose: () => void;
}

const OPTIONS: {
  source: ImportSource;
  icon: string;
  label: string;
  hint: string;
}[] = [
  { source: 'monzo-csv', icon: '🟣', label: 'Monzo', hint: 'CSV file from the Monzo app' },
  { source: 'revolut-csv', icon: '🔵', label: 'Revolut', hint: 'CSV file from the Revolut app' },
  {
    source: 'revolut-xlsx',
    icon: '🔵',
    label: 'Revolut Excel',
    hint: 'XLSX file from the Revolut app',
  },
  { source: 'wise-csv', icon: '🟢', label: 'Wise', hint: 'CSV file from the Wise app' },
];

const HELP = [
  {
    bank: 'Monzo',
    steps:
      'Open the Monzo app → Account tab → Scroll down → Export transactions → ' +
      'Choose date range → Export as CSV → Save to your phone',
  },
  {
    bank: 'Revolut',
    steps:
      'Open the Revolut app → Tap your account → Statement → Select period → ' +
      'Download → Choose CSV or Excel → Save to your phone',
  },
  {
    bank: 'Wise',
    steps:
      'Open the Wise app → Account → Tap the currency balance → Statement → ' +
      'Download → CSV. Export one currency balance at a time.',
  },
];

/**
 * Picks which bank export is being brought in.
 *
 * The privacy line is not decoration: handing over a bank statement is a big
 * ask, and the honest answer — it's parsed on the phone and never leaves it —
 * belongs where the decision is being made rather than buried in a settings
 * screen.
 */
export function ImportSourceSheet({ onSelect, onClose }: ImportSourceSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [showHelp, setShowHelp] = useState(false);

  return (
    // Opens at 55%, with room to pull up: the export instructions are longer
    // than the four cards they sit under.
    <GorhomSheet snapPoints={['55%', '85%']} onClose={onClose}>
      <GorhomSheetHeader title="Import Bank Statement" onClose={onClose} />

      <BottomSheetScrollView contentContainerStyle={styles.content}>
        <Text style={styles.privacy}>
          Your data is processed entirely on this device. Nothing is sent to any server.
        </Text>

        {OPTIONS.map(option => (
          <TouchableOpacity
            key={option.source}
            style={styles.card}
            onPress={() => onSelect(option.source)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${option.label}. ${option.hint}`}
          >
            <Text style={styles.cardIcon}>{option.icon}</Text>
            <View style={styles.cardText}>
              <Text style={styles.cardLabel}>{option.label}</Text>
              <Text style={styles.cardHint} numberOfLines={1}>{option.hint}</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
        ))}

        <TouchableOpacity
          style={styles.helpToggle}
          onPress={() => setShowHelp(open => !open)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ expanded: showHelp }}
          accessibilityLabel="How do I export?"
        >
          <Text style={styles.helpToggleText}>How do I export?</Text>
          <Text style={styles.chevron}>{showHelp ? '⌄' : '›'}</Text>
        </TouchableOpacity>

        {showHelp &&
          HELP.map(entry => (
            <View key={entry.bank} style={styles.helpBlock}>
              <Text style={styles.helpBank}>{entry.bank}</Text>
              <Text style={styles.helpSteps}>{entry.steps}</Text>
            </View>
          ))}
      </BottomSheetScrollView>
    </GorhomSheet>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    content: { padding: spacing.xl, paddingTop: spacing.md, gap: spacing.sm, paddingBottom: 40 },

    privacy: {
      fontFamily: fonts.body,
      fontSize: 12,
      fontStyle: 'italic',
      lineHeight: 18,
      color: colors.textMuted,
      marginBottom: spacing.xs,
    },

    card: {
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
    cardIcon: { fontSize: 20, lineHeight: 26 },
    cardText: { flex: 1, minWidth: 0 },
    cardLabel: { fontFamily: fonts.headingMedium, fontSize: 14, color: colors.textPrimary },
    cardHint: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 1 },
    chevron: { fontSize: 16, color: colors.textMuted },

    helpToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      paddingVertical: spacing.md,
      marginTop: spacing.xs,
      borderTopWidth: 0.5,
      borderTopColor: colors.hairline,
    },
    helpToggleText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textSecondary },

    helpBlock: { gap: 2 },
    helpBank: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.textSecondary },
    helpSteps: { fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.textMuted },
  });
}
