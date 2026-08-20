import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, Image, KeyboardAvoidingView,
  Platform, ScrollView, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { ScreenHeader } from '../../components/ui/ScreenHeader';
import { AnsweredQuestion, QuizResult } from '../../components/game/QuizResult';
import { useTheme } from '../../hooks/useTheme';
import { useQuizScores } from '../../hooks/useQuizScores';
import { getFlagUrl } from '../../shared/utils/flags';
import { QuizScope, buildRound, questionPool, scopeLabel, scorePercent } from '../../shared/utils/quiz';
import { isCorrectAnswer } from '../../shared/utils/quizAnswers';
import { ColorTokens, darkColors, fonts, radius, spacing } from '../../theme';

/** How long the right answer stays up before the next flag. */
const REVEAL_MS = 1400;

/**
 * The flag round.
 *
 * A flag, a text field, and no options to pick from — which is much harder than
 * multiple choice and the reason the matcher in quizAnswers is as forgiving as
 * it is. "USA", "portgual" and "bosnia" all score; "Zambia" for Gambia does not.
 */
export default function FlagsGameScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { scope: scopeParam } = useLocalSearchParams<{ scope?: string }>();
  const scope: QuizScope = scopeParam || 'world';

  const { bestFor, recordScore } = useQuizScores();
  // Captured once, before this round can overwrite it — otherwise the result
  // screen would compare the score against itself and never say "new best".
  const previousBest = useRef<number | null>(null);

  const [round, setRound] = useState(() => buildRound('flags', scope));
  const [index, setIndex] = useState(0);
  const [guess, setGuess] = useState('');
  const [answers, setAnswers] = useState<AnsweredQuestion[]>([]);
  /** Set while the answer is shown, before the next question. */
  const [reveal, setReveal] = useState<{ correct: boolean; name: string } | null>(null);

  const inputRef = useRef<TextInput | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Every country in the world, for the matcher's ambiguity check.
   *
   * The whole world rather than the round's scope: "Zambia" must not score
   * Gambia even in a round that only asks about Europe, because the guess is
   * still ambiguous as a piece of knowledge.
   *
   * Kept as questions rather than bare name lists so the current one can be
   * excluded by country code. Filtering by object identity would not work —
   * this pool and the round's are built by separate calls, so the same country
   * is a different object in each, and leaving it in makes every country its
   * own rival and rejects every typo.
   */
  const worldPool = useMemo(() => questionPool('world', 'map'), []);

  useEffect(() => {
    previousBest.current = bestFor('flags', scope);
    // Read once on mount. Depending on bestFor would re-capture it after this
    // round's own score lands, which is exactly what it must not do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const question = round.questions[index] ?? null;
  const finished = index >= round.questions.length;

  useEffect(() => {
    if (finished && round.questions.length > 0) {
      recordScore('flags', scope, scorePercent(answers.filter(a => a.correct).length, answers.length));
    }
  }, [finished, round.questions.length, answers, recordScore, scope]);

  const submit = useCallback(() => {
    if (!question || reveal) return;

    const others = worldPool
      .filter(q => q.code !== question.code)
      .map(q => q.acceptedNames);
    const correct = isCorrectAnswer(guess, question.acceptedNames, others);

    setAnswers(prev => [...prev, { question, correct, given: guess }]);
    setReveal({ correct, name: question.name });

    timer.current = setTimeout(() => {
      setReveal(null);
      setGuess('');
      setIndex(i => i + 1);
      inputRef.current?.focus();
    }, REVEAL_MS);
  }, [guess, question, reveal, worldPool]);

  const skip = useCallback(() => {
    if (!question || reveal) return;
    setAnswers(prev => [...prev, { question, correct: false, given: guess }]);
    setReveal({ correct: false, name: question.name });

    timer.current = setTimeout(() => {
      setReveal(null);
      setGuess('');
      setIndex(i => i + 1);
      inputRef.current?.focus();
    }, REVEAL_MS);
  }, [guess, question, reveal]);

  const playAgain = useCallback(() => {
    previousBest.current = bestFor('flags', scope);
    setRound(buildRound('flags', scope));
    setAnswers([]);
    setGuess('');
    setReveal(null);
    setIndex(0);
  }, [bestFor, scope]);

  /**
   * Leaving part-way through.
   *
   * A full round is every flag in the scope, so stopping half-way is the normal
   * case rather than the exception — and what has been answered is worth a
   * score. Backing out with nothing answered just leaves.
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
        <ScreenHeader title="Guess the Flag" onBack={() => router.back()} />
        <View style={styles.centered}>
          <Text style={styles.empty}>No flags to play here. Try another region.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const flagUrl = getFlagUrl(question.flagCode, 'w160');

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
          style={[
            styles.trackFill,
            { width: `${(index / round.questions.length) * 100}%` },
          ]}
        />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.flagFrame}>
            {flagUrl ? (
              <Image
                source={{ uri: flagUrl }}
                style={styles.flag}
                resizeMode="contain"
                // Never names the country — that is the answer.
                accessibilityLabel="The flag to identify"
              />
            ) : (
              <Text style={styles.flagFallback}>🌐</Text>
            )}
          </View>

          {reveal ? (
            <View
              style={[
                styles.reveal,
                { backgroundColor: reveal.correct ? colors.visitedTint : colors.wantTint },
              ]}
            >
              <Text style={styles.revealTitle}>
                {reveal.correct ? '✓ Correct' : '✗ Not quite'}
              </Text>
              <Text style={styles.revealName}>{reveal.name}</Text>
            </View>
          ) : (
            <>
              <Text style={styles.prompt}>Which country?</Text>

              <TextInput
                ref={inputRef}
                style={styles.input}
                value={guess}
                onChangeText={setGuess}
                placeholder="Type the country name"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="words"
                autoCorrect={false}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={submit}
                accessibilityLabel="Your answer"
              />

              <TouchableOpacity
                style={[styles.submitBtn, !guess.trim() && styles.submitBtnOff]}
                onPress={submit}
                disabled={!guess.trim()}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ disabled: !guess.trim() }}
                accessibilityLabel="Submit your answer"
              >
                <LinearGradient
                  colors={[colors.contacts, colors.route]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.submitBtnFill}
                >
                  <Text style={styles.submitBtnText}>Answer</Text>
                </LinearGradient>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.skipBtn}
                onPress={skip}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Skip this flag"
              >
                <Text style={styles.skipText}>I don&apos;t know</Text>
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function createStyles(colors: ColorTokens) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
    empty: { fontFamily: fonts.body, fontSize: 14, color: colors.textMuted, textAlign: 'center' },
    scroll: { padding: spacing.xl, paddingBottom: 40 },

    counter: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textMuted },

    track: { height: 3, backgroundColor: colors.wash },
    trackFill: { height: '100%', backgroundColor: colors.contacts },

    flagFrame: {
      height: 170,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.cardBg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      borderRadius: radius.lg,
      marginBottom: spacing.xl,
      overflow: 'hidden',
    },
    flag: { width: '80%', height: '70%' },
    flagFallback: { fontSize: 48 },

    prompt: {
      fontFamily: fonts.headingMedium,
      fontSize: 17,
      color: colors.textPrimary,
      marginBottom: spacing.md,
    },

    input: {
      minHeight: 52,
      backgroundColor: colors.inputBg,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: radius.md,
      paddingHorizontal: 14,
      fontFamily: fonts.body,
      fontSize: 16,
      color: colors.textPrimary,
    },

    submitBtn: { marginTop: spacing.lg, borderRadius: radius.full, overflow: 'hidden' },
    submitBtnOff: { opacity: 0.4 },
    submitBtnFill: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
    // Always the dark theme's near-white: this sits on the gradient in both
    // themes, where the light theme's near-black would be lost.
    submitBtnText: {
      fontFamily: fonts.bodyMedium,
      fontSize: 15,
      color: darkColors.textPrimary,
      fontWeight: '600',
    },

    skipBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm },
    skipText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.textMuted },

    reveal: { borderRadius: radius.lg, padding: spacing.lg, alignItems: 'center', gap: 4 },
    revealTitle: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.textPrimary },
    revealName: { fontFamily: fonts.headingMedium, fontSize: 22, color: colors.textPrimary },
  });
}
