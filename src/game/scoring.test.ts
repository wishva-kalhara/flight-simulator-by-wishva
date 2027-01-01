import { describe, expect, it } from 'vitest';
import { accuracy, createScore, isOutOfLives, multiplierFor, registerMiss, registerPass, ringsToNextMultiplier } from './scoring';

describe('multiplier', () => {
  it('is 1 + floor(streak / 3), capped at 5', () => {
    expect([0, 1, 2, 3, 5, 6, 9, 12, 13, 100].map(multiplierFor)).toEqual([1, 1, 1, 2, 2, 3, 4, 5, 5, 5]);
  });

  it('says how many rings until the next step', () => {
    expect(ringsToNextMultiplier(0)).toBe(3);
    expect(ringsToNextMultiplier(4)).toBe(2);
    expect(ringsToNextMultiplier(12)).toBe(0);
  });
});

describe('registerPass / registerMiss', () => {
  it('scores 100 × multiplier plus 50 for a perfect pass', () => {
    const s = createScore();
    expect(registerPass(s, false)).toBe(100); // streak 0 → ×1
    registerPass(s, false);
    registerPass(s, false);
    expect(registerPass(s, true)).toBe(250); // streak 3 → ×2, +50 perfect
    expect(s.score).toBe(550);
    expect(s.perfects).toBe(1);
    expect(s.bestStreak).toBe(4);
  });

  it('resets the streak on a miss but keeps the best streak', () => {
    const s = createScore();
    for (let i = 0; i < 5; i++) registerPass(s, false);
    registerMiss(s);
    expect(s.streak).toBe(0);
    expect(s.bestStreak).toBe(5);
    expect(registerPass(s, false)).toBe(100);
  });

  it('ends the run on the third miss', () => {
    const s = createScore();
    registerMiss(s);
    registerMiss(s);
    expect(isOutOfLives(s)).toBe(false);
    registerMiss(s);
    expect(isOutOfLives(s)).toBe(true);
  });

  it('computes accuracy as a whole percentage', () => {
    const s = createScore();
    expect(accuracy(s)).toBe(0);
    registerPass(s, false);
    registerPass(s, false);
    registerMiss(s);
    expect(accuracy(s)).toBe(67);
  });
});
