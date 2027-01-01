import { SCORE } from './config';

export interface ScoreState {
  score: number;
  streak: number;
  bestStreak: number;
  misses: number;
  ringsPassed: number;
  perfects: number;
}

export const createScore = (): ScoreState => ({
  score: 0,
  streak: 0,
  bestStreak: 0,
  misses: 0,
  ringsPassed: 0,
  perfects: 0,
});

/** Streak multiplier: 1 + floor(streak / 3), capped at ×5 (PRD §4.6). */
export const multiplierFor = (streak: number): number =>
  Math.min(SCORE.maxMultiplier, 1 + Math.floor(streak / SCORE.streakPerStep));

/** Rings still needed to reach the next multiplier step, or 0 when the cap is reached. */
export const ringsToNextMultiplier = (streak: number): number => {
  if (multiplierFor(streak) >= SCORE.maxMultiplier) return 0;
  return SCORE.streakPerStep - (streak % SCORE.streakPerStep);
};

/**
 * A ring was passed. You earn 100 × the multiplier shown on the HUD when you fly through,
 * plus a flat +50 for a perfect pass. Returns the points earned.
 */
export const registerPass = (s: ScoreState, perfect: boolean): number => {
  const points = SCORE.ringPoints * multiplierFor(s.streak) + (perfect ? SCORE.perfectBonus : 0);
  s.score += points;
  s.streak += 1;
  s.bestStreak = Math.max(s.bestStreak, s.streak);
  s.ringsPassed += 1;
  if (perfect) s.perfects += 1;
  return points;
};

/** A ring was missed: the streak resets. */
export const registerMiss = (s: ScoreState): void => {
  s.streak = 0;
  s.misses += 1;
};

export const isOutOfLives = (s: ScoreState): boolean => s.misses >= SCORE.maxMisses;

/** Percentage of judged rings that were passed (0–100). */
export const accuracy = (s: ScoreState): number => {
  const judged = s.ringsPassed + s.misses;
  return judged === 0 ? 0 : Math.round((s.ringsPassed / judged) * 100);
};
