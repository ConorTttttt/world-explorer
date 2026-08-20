import { useCallback } from 'react';
import { QuizMode, QuizScope } from '../shared/utils/quiz';
import { useStorage } from './useStorage';

/**
 * Best score per mode and scope.
 *
 * One record keyed by both, rather than a key per combination, so the menu can
 * show every best it has without knowing which combinations have been played.
 */
export const QUIZ_SCORES_KEY = 'we_quiz_best';

export type QuizScores = Record<string, number>;

/** "flags:Europe". Exported so the menu can look one up without guessing. */
export function scoreKey(mode: QuizMode, scope: QuizScope): string {
  return `${mode}:${scope}`;
}

export function useQuizScores() {
  const [scores, setScores, isLoaded] = useStorage<QuizScores>(QUIZ_SCORES_KEY, {});

  /**
   * Records a score, keeping whichever is higher.
   *
   * Only ever raises the number: a bad round after a good one is not news, and
   * a best score that can go down is not a best score.
   */
  const recordScore = useCallback(
    (mode: QuizMode, scope: QuizScope, percent: number) => {
      const key = scoreKey(mode, scope);
      setScores(prev => (percent > (prev[key] ?? -1) ? { ...prev, [key]: percent } : prev));
    },
    [setScores]
  );

  const bestFor = useCallback(
    (mode: QuizMode, scope: QuizScope): number | null => scores[scoreKey(mode, scope)] ?? null,
    [scores]
  );

  return { scores, bestFor, recordScore, isLoaded };
}
