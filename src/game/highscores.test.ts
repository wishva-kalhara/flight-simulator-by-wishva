import { describe, expect, it } from 'vitest';
import { addHighScore, HIGH_SCORE_KEY, loadHighScores, saveHighScores, type HighScore } from './highscores';

const entry = (score: number): HighScore => ({ score, rings: score / 100, bestStreak: 1, accuracy: 100, date: '2027-01-01' });

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
};

describe('high scores', () => {
  it('keeps the best 5, sorted, and reports the rank', () => {
    let list: HighScore[] = [];
    for (const s of [300, 100, 500, 200, 400]) list = addHighScore(list, entry(s)).list;
    expect(list.map((e) => e.score)).toEqual([500, 400, 300, 200, 100]);

    const best = addHighScore(list, entry(600));
    expect(best.rank).toBe(0);
    expect(best.list.map((e) => e.score)).toEqual([600, 500, 400, 300, 200]);

    const tooLow = addHighScore(list, entry(50));
    expect(tooLow.rank).toBe(-1);
  });

  it('does not record a run that scored 0', () => {
    expect(addHighScore([], entry(0))).toEqual({ list: [], rank: -1 });
  });

  it('survives a save and reload', () => {
    const storage = memoryStorage();
    const list = [entry(900), entry(300)];
    saveHighScores(storage, list);
    expect(loadHighScores(storage)).toEqual(list);
  });

  it('ignores broken saved data', () => {
    const storage = memoryStorage();
    storage.setItem(HIGH_SCORE_KEY, '{not json');
    expect(loadHighScores(storage)).toEqual([]);
    storage.setItem(HIGH_SCORE_KEY, JSON.stringify([{ score: 'x' }, entry(200)]));
    expect(loadHighScores(storage)).toEqual([entry(200)]);
    expect(loadHighScores(undefined)).toEqual([]);
  });
});
