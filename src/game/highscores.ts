/** Top-5 high scores kept in the browser's localStorage (PRD §4.6). */

export interface HighScore {
  score: number;
  rings: number;
  bestStreak: number;
  accuracy: number;
  /** ISO date string */
  date: string;
}

export const MAX_HIGH_SCORES = 5;
export const HIGH_SCORE_KEY = 'omni-flight:highscores:v1';

type ReadStore = Pick<Storage, 'getItem'>;
type WriteStore = Pick<Storage, 'setItem'>;

const isHighScore = (v: unknown): v is HighScore => {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.score === 'number' &&
    Number.isFinite(o.score) &&
    typeof o.rings === 'number' &&
    typeof o.bestStreak === 'number' &&
    typeof o.accuracy === 'number' &&
    typeof o.date === 'string'
  );
};

const sortScores = (list: HighScore[]) => [...list].sort((a, b) => b.score - a.score);

/** Reads the saved list. Broken or missing data gives an empty list instead of an error. */
export const loadHighScores = (storage: ReadStore | undefined): HighScore[] => {
  if (!storage) return [];
  try {
    const raw = storage.getItem(HIGH_SCORE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortScores(parsed.filter(isHighScore)).slice(0, MAX_HIGH_SCORES);
  } catch {
    return [];
  }
};

export const saveHighScores = (storage: WriteStore | undefined, list: HighScore[]): void => {
  if (!storage) return;
  try {
    storage.setItem(HIGH_SCORE_KEY, JSON.stringify(list));
  } catch {
    // Storage full or blocked (private mode): the game still works, scores just aren't kept.
  }
};

/**
 * Adds a run to the list. Returns the new top-5 list and the run's place in it
 * (0 = best), or -1 if it didn't make the list. Runs that scored 0 are not recorded.
 */
export const addHighScore = (list: HighScore[], entry: HighScore): { list: HighScore[]; rank: number } => {
  if (entry.score <= 0) return { list, rank: -1 };
  const next = sortScores([...list, entry]).slice(0, MAX_HIGH_SCORES);
  return { list: next, rank: next.indexOf(entry) };
};
