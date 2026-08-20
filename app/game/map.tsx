import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { GlobeView } from '../../components/globe/GlobeView';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { AnsweredQuestion, QuizResult } from '../../components/game/QuizResult';
import { useTheme } from '../../hooks/useTheme';
import { useQuizScores } from '../../hooks/useQuizScores';
import { CountryData } from '../../shared/types';
import { QuizScope, buildRound, scopeLabel, scorePercent } from '../../shared/utils/quiz';
import { ColorTokens, fonts, radius, spacing } from '../../theme';

/** How long the answer stays up before the next country. */
const REVEAL_MS = 1200;

/**
 * The map round.
 *
 * A country is named and you tap it on the flat map. The map keeps score as you
 * go — every country already asked stays coloured, green for found and amber
 * for missed — so a finished round is a picture of what you know as well as a
 * number.
 *
 * Flat rather than the globe: a round covers every country in its scope, and
 * half of them are on the far side of a sphere. Spinning to find each one turns
 * a geography question into a dexterity one. The projection is the same
 * component either way — it already reports taps by country code, which is the
 * whole interface this needs.
 */
export default function MapGameScreen() {
  const router = useRouter();
  const { colors, mode: themeMode } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { scope: scopeParam } = useLocalSearchParams<{ scope?: string }>();
  const scope: QuizScope = scopeParam || 'world';

  const { bestFor, recordScore } = useQuizScores();
  // Captured before this round can overwrite it, or the result screen would
  // compare the score against itself and never say "new best".
  const previousBest = useRef<number | null>(null);

  const [round, setRound] = useState(() => buildRound('map', scope));
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<AnsweredQuestion[]>([]);
  const [reveal, setReveal] = useState<{ correct: boolean; tapped: string | null } | null>(null);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    previousBest.current = bestFor('map', scope);
    // Read once on mount, deliberately — see previousBest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const question = round.questions[index] ?? null;
  const finished = index >= round.questions.length;

  useEffect(() => {
    if (finished && round.questions.length > 0) {
      recordScore(
        'map',
        scope,
        scorePercent(answers.filter(a => a.correct).length, answers.length)
      );
    }
  }, [finished, round.questions.length, answers, recordScore, scope]);

  /**
   * The map's colouring: the round so far, not the user's travels.
   *
   * Reuses the visited/want palette rather than inventing one, so green reads
   * as "got it" and amber as "missed" without the map needing to know a game is
   * being played.
   */
  const countryData = useMemo<CountryData>(() => {
    const data: CountryData = {};
    answers.forEach(({ question: q, correct }) => {
      data[q.code] = correct ? 'visited' : 'want';
    });
    return data;
  }, [answers]);

  const advance = useCallback(() => {
    timer.current = setTimeout(() => {
      setReveal(null);
      setIndex(i => i + 1);
    }, REVEAL_MS);
  }, []);

  const handleCountryPress = useCallback(
    (code: string) => {
      if (!question || reveal) return;

      const correct = code === question.code;
      setAnswers(prev => [...prev, { question, correct, given: null }]);
      setReveal({ correct, tapped: code });
      advance();
    },
    [advance, question, reveal]
  );

  const skip = useCallback(() => {
    if (!question || reveal) return;
    setAnswers(prev => [...prev, { question, correct: false, given: null }]);
    setReveal({ correct: false, tapped: null });
    advance();
  }, [advance, question, reveal]);

  const playAgain = useCallback(() => {
    previousBest.current = bestFor('map', scope);
    setRound(buildRound('map', scope));
    setAnswers([]);
    setReveal(null);
    setIndex(0);
  }, [bestFor, scope]);

  /**
   * Leaving part-way through.
   *
   * A full round is every country in the scope, so walking away half-done is
   * the normal case rather than the exception — and the answers so far are
   * worth a score. Backing out with nothing answered just leaves.
   */
  const handleBack = useCallback(() => {
    if (answers.length === 0) {
      router.back();
      return;
    }

    Alert.alert(
      'End this round?',
      `You have answered ${answers.length} of ${round.questions.length}. Your score will be out of what you answered.`,
      [
        { text: 'Keep playing', style: 'cancel' },
        {
          text: 'See score',
          onPress: () => {
            if (timer.current) clearTimeout(timer.current);
            setReveal(null);
            // Past the end, which is what the finished branch reads.
            setIndex(round.questions.length);
          },
        },
      ]
    );
  }, [answers.length, round.questions.length, router]);

  if (finished) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title="Result" onBack={() => router.back()} />
        <QuizResult
          answers={answers}
          scope={scope}
          previousBest={previousBest.current}
          onPlayAgain={playAgain}
          onDone={() => router.back()}
        />
      </SafeAreaView>
    );
  }

  if (!question) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title="Find the Country" onBack={() => router.back()} />
        <View style={styles.centered}>
          <Text style={styles.empty}>No countries to play here. Try another region.</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title={scopeLabel(scope)}
        onBack={handleBack}
        right={
          <Text style={styles.counter}>
            {index + 1}/{round.questions.length}
          </Text>
        }
      />

      <View style={styles.track}>
        <View
          style={[styles.trackFill, { width: `${(index / round.questions.length) * 100}%` }]}
        />
      </View>

      <View style={styles.mapWrap}>
        <GlobeView
          countryData={countryData}
          mode={themeMode}
          view="flat"
          onCountryPress={handleCountryPress}
        />

        {/* Floats over the map rather than sitting above it, so the map keeps
            the whole screen — it is the thing being searched. */}
        <View style={styles.prompt} pointerEvents="box-none">
          {reveal ? (
            <View
              style={[
                styles.promptCard,
                {
                  borderColor: reveal.correct ? colors.visited : colors.want,
                },
              ]}
            >
              <Text style={styles.promptLabel}>
                {reveal.correct ? '✓ Found it' : '✗ That was not it'}
              </Text>
              <Text style={styles.promptName}>{question.name}</Text>
            </View>
          ) : (
            <View style={styles.promptCard}>
              <Text style={styles.promptLabel}>Find</Text>
              <Text style={styles.promptName}>{question.name}</Text>
            </View>
          )}
        </View>

        {!reveal && (
          <TouchableOpacity
            style={styles.skipBtn}
            onPress={skip}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Skip ${question.name}`}
          >
            <Text style={styles.skipText}>Skip</Text>
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
    empty: { fontFamily: fonts.body, fontSize: 14, color: colors.textMuted, textAlign: 'center' },

    counter: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textMuted },

    track: { height: 3, backgroundColor: colors.wash },
    trackFill: { height: '100%', backgroundColor: colors.contacts },

    mapWrap: { flex: 1 },

    prompt: {
      position: 'absolute',
      top: spacing.lg,
      left: spacing.lg,
      right: spacing.lg,
      alignItems: 'center',
    },
    promptCard: {
      alignItems: 'center',
      gap: 2,
      backgroundColor: colors.glassDark,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.md,
      minWidth: 200,
    },
    promptLabel: {
      fontFamily: fonts.bodyMedium,
      fontSize: 11,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 1,
    },
    promptName: {
      fontFamily: fonts.headingMedium,
      fontSize: 20,
      color: colors.textPrimary,
      textAlign: 'center',
    },

    skipBtn: {
      position: 'absolute',
      bottom: spacing.xl,
      alignSelf: 'center',
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: spacing.xl,
      backgroundColor: colors.glassDark,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      borderRadius: radius.full,
    },
    skipText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textSecondary },
  });
}
