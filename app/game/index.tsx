import { useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { useTheme } from '../../hooks/useTheme';
import { useQuizScores } from '../../hooks/useQuizScores';
import { QuizMode, QuizScope, availableScopes, scopeLabel } from '../../shared/utils/quiz';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';

const MODES: { mode: QuizMode; label: string; emoji: string; blurb: string }[] = [
  {
    mode: 'flags',
    label: 'Guess the Flag',
    emoji: '🚩',
    blurb: 'A flag appears. Type the country it belongs to.',
  },
  {
    mode: 'map',
    label: 'Find the Country',
    emoji: '🌍',
    blurb: 'A country is named. Find it on the map and tap it.',
  },
];

/**
 * Picking a round.
 *
 * Mode first, then how much of the world to play — the whole thing, or one
 * continent. Continents are worth having as their own rounds because "somewhere
 * in Africa" is a very different question from "somewhere on Earth", and a
 * fifty-one country round of one continent is how you actually learn it.
 */
export default function GameMenuScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [mode, setMode] = useState<QuizMode>('flags');
  const { bestFor } = useQuizScores();

  // Recomputed per mode: flags mode has fewer countries, since a handful have
  // no flag to show.
  const scopes = useMemo(() => availableScopes(mode), [mode]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title="Geography Game" onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.modeRow}>
          {MODES.map(({ mode: value, label, emoji }) => {
            const active = mode === value;
            return (
              <TouchableOpacity
                key={value}
                style={[styles.modeCard, active && styles.modeCardActive]}
                onPress={() => setMode(value)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${label}${active ? ', selected' : ''}`}
              >
                <Text style={styles.modeEmoji}>{emoji}</Text>
                <Text style={[styles.modeLabel, active && styles.modeLabelActive]}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.blurb}>{MODES.find(m => m.mode === mode)?.blurb}</Text>

        <Text style={styles.sectionLabel}>Choose your ground</Text>

        {scopes.map(({ scope, count }) => {
          const best = bestFor(mode, scope);
          const isWorld = scope === 'world';

          return (
            <TouchableOpacity
              key={String(scope)}
              style={styles.scopeRow}
              onPress={() =>
                router.push({
                  pathname: mode === 'flags' ? '/game/flags' : '/game/map',
                  params: { scope: String(scope) },
                })
              }
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={
                `${scopeLabel(scope)}, ${count} countries` +
                (best === null ? '' : `, best ${best} percent`)
              }
            >
              {isWorld ? (
                <LinearGradient
                  colors={[colors.contacts, colors.route]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.scopeAccent}
                />
              ) : (
                <View style={styles.scopeAccentPlain} />
              )}

              <View style={styles.scopeText}>
                <Text style={styles.scopeName}>{scopeLabel(scope)}</Text>
                <Text style={styles.scopeCount}>{count} countries</Text>
              </View>

              {best !== null && (
                <View style={styles.bestPill}>
                  <Text style={styles.bestPillText}>{best}%</Text>
                </View>
              )}
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          );
        })}

        <Text style={styles.footnote}>
          Every round covers all of its countries — 173 flags for the whole world, which
          is a long sitting. Stop whenever you like and the score is out of what you
          actually answered.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    scroll: { padding: spacing.xl, paddingBottom: 60 },

    modeRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg },
    modeCard: {
      flex: 1,
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.lg,
      backgroundColor: colors.cardBg,
      borderWidth: 1,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
    },
    modeCardActive: { borderColor: colors.contacts, backgroundColor: colors.contactsTint },
    modeEmoji: { fontSize: 28, lineHeight: 34 },
    modeLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 13,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    modeLabelActive: { color: colors.contacts, fontWeight: '600' },

    blurb: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      marginBottom: spacing.xl,
    },

    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.md,
    },

    scopeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: 62,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      paddingRight: spacing.md,
      marginBottom: spacing.sm,
      overflow: 'hidden',
    },
    // A colour bar rather than an emoji: every continent would need one, and
    // the flag-coloured gradient already marks the world round as the big one.
    scopeAccent: { width: 5, alignSelf: 'stretch' },
    scopeAccentPlain: { width: 5, alignSelf: 'stretch', backgroundColor: colors.wash },

    scopeText: { flex: 1, minWidth: 0, paddingVertical: spacing.md },
    scopeName: { fontFamily: fonts.headingMedium, fontSize: 15, color: colors.textPrimary },
    scopeCount: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 2 },

    bestPill: {
      backgroundColor: colors.visitedTint,
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 3,
    },
    bestPillText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.visited },
    chevron: { fontSize: 20, color: colors.textMuted },

    footnote: {
      fontFamily: fonts.body,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textMuted,
      marginTop: spacing.lg,
    },
  });
}
