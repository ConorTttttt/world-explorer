import { useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../hooks/useTheme';
import { QuizQuestion, scopeLabel, scorePercent, scoreVerdict } from '../../shared/utils/quiz';
import type { QuizScope } from '../../shared/utils/quiz';
import { getFlagUrl } from '../../shared/utils/flags';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';

/** One answered question, as the result screen needs it. */
export interface AnsweredQuestion {
  question: QuizQuestion;
  correct: boolean;
  /** What was typed, or null in the map round where answers are taps. */
  given: string | null;
}

interface QuizResultProps {
  answers: AnsweredQuestion[];
  scope: QuizScope;
  /** Best percentage previously recorded for this mode and scope, if any. */
  previousBest: number | null;
  onPlayAgain: () => void;
  onDone: () => void;
}

/**
 * The end of a round: the score, then everything that was missed.
 *
 * The list of misses is the point. A percentage on its own tells you how you
 * did; the list is what makes the next round better, so it leads with the ones
 * that were wrong and only then shows what was right.
 */
export function QuizResult({
  answers, scope, previousBest, onPlayAgain, onDone,
}: QuizResultProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const correct = answers.filter(a => a.correct).length;
  const percent = scorePercent(correct, answers.length);
  const verdict = scoreVerdict(percent);

  const missed = answers.filter(a => !a.correct);
  const isBest = previousBest === null || percent > previousBest;

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <View style={styles.hero}>
        <Text style={styles.emoji}>{verdict.emoji}</Text>
        <Text style={styles.percent}>{percent}%</Text>
        <Text style={styles.tally}>
          {correct} of {answers.length} · {scopeLabel(scope)}
        </Text>
        <Text style={styles.verdictTitle}>{verdict.title}</Text>
        <Text style={styles.verdictBody}>{verdict.body}</Text>

        {isBest && answers.length > 0 && (
          <Text style={styles.best}>
            {previousBest === null ? '⭐ First run' : `⭐ New best — was ${previousBest}%`}
          </Text>
        )}
        {!isBest && previousBest !== null && (
          <Text style={styles.bestMuted}>Your best is {previousBest}%</Text>
        )}
      </View>

      {missed.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Missed · {missed.length}</Text>
          {missed.map(({ question, given }) => (
            <View key={question.code} style={styles.row}>
              {question.flagCode ? (
                <Image
                  source={{ uri: getFlagUrl(question.flagCode, 'w40') ?? undefined }}
                  style={styles.flag}
                  accessibilityLabel={`Flag of ${question.name}`}
                />
              ) : (
                <View style={styles.flagFallback}>
                  <Text style={styles.flagFallbackText}>🌐</Text>
                </View>
              )}

              <View style={styles.rowText}>
                <Text style={styles.rowName} numberOfLines={1}>{question.name}</Text>
                {/* Only worth showing when they actually wrote something —
                    "you said: (nothing)" is just noise. */}
                {!!given?.trim() && (
                  <Text style={styles.rowGiven} numberOfLines={1}>You said “{given.trim()}”</Text>
                )}
              </View>
            </View>
          ))}
        </View>
      )}

      {correct > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Got them · {correct}</Text>
          <View style={styles.chipWrap}>
            {answers.filter(a => a.correct).map(({ question }) => (
              <View key={question.code} style={styles.chip}>
                <Text style={styles.chipText} numberOfLines={1}>{question.name}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      <TouchableOpacity
        style={styles.primaryBtn}
        onPress={onPlayAgain}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Play another round"
      >
        <LinearGradient
          colors={[colors.contacts, colors.route]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.primaryBtnFill}
        >
          <Text style={styles.primaryBtnText}>Play again</Text>
        </LinearGradient>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.secondaryBtn}
        onPress={onDone}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Back to the game menu"
      >
        <Text style={styles.secondaryBtnText}>Choose another round</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    scroll: { padding: spacing.xl, paddingBottom: 60 },

    hero: { alignItems: 'center', paddingVertical: spacing.xl, gap: 4 },
    emoji: { fontSize: 52, lineHeight: 60 },
    percent: { fontFamily: fonts.heading, fontSize: 52, color: colors.textPrimary },
    tally: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },
    verdictTitle: {
      fontFamily: fonts.headingMedium,
      fontSize: 19,
      color: colors.textPrimary,
      marginTop: spacing.md,
    },
    verdictBody: {
      fontFamily: fonts.body,
      fontSize: 13,
      lineHeight: 20,
      color: colors.textMuted,
      textAlign: 'center',
    },
    best: {
      fontFamily: fonts.bodyMedium,
      fontSize: 13,
      color: colors.want,
      marginTop: spacing.sm,
    },
    bestMuted: {
      fontFamily: fonts.body,
      fontSize: 12,
      color: colors.textMuted,
      marginTop: spacing.sm,
    },

    section: { marginTop: spacing.xl },
    sectionLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.md,
    },

    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      padding: spacing.md,
      marginBottom: 6,
    },
    flag: { width: 32, height: 22, borderRadius: 3, backgroundColor: colors.wash },
    flagFallback: {
      width: 32,
      height: 22,
      borderRadius: 3,
      backgroundColor: colors.wash,
      alignItems: 'center',
      justifyContent: 'center',
    },
    flagFallbackText: { fontSize: 12 },
    rowText: { flex: 1, minWidth: 0 },
    rowName: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary },
    rowGiven: { fontFamily: fonts.body, fontSize: 12, color: colors.danger, marginTop: 2 },

    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: {
      backgroundColor: colors.visitedTint,
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 5,
      maxWidth: '100%',
    },
    chipText: { fontFamily: fonts.body, fontSize: 12, color: colors.textPrimary },

    primaryBtn: { marginTop: spacing.xl, borderRadius: radius.full, overflow: 'hidden' },
    primaryBtnFill: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
    // Always the dark theme's near-white: this sits on the gradient in both
    // themes, where the light theme's near-black would be lost.
    primaryBtnText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 15,
      color: darkColors.textPrimary,
      fontWeight: '600',
    },
    secondaryBtn: {
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: spacing.sm,
    },
    secondaryBtnText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textSecondary },
  });
}
