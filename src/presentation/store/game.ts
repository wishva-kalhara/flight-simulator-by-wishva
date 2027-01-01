import { create } from 'zustand';
import { addHighScore, loadHighScores, saveHighScores, type HighScore } from '@/game/highscores';
import type { EndReason } from '@/game/session';

export type Phase = 'title' | 'playing' | 'paused' | 'results';

/** Numbers the HUD shows. The render loop refreshes them about 10 times a second. */
export interface HudState {
  score: number;
  multiplier: number;
  streak: number;
  ringsToNext: number;
  misses: number;
  speedKmh: number;
  pace: number;
  boost: number;
  boostState: 'ready' | 'boosting' | 'recharging';
  boostSecondsLeft: number;
}

export interface RunSummary {
  score: number;
  rings: number;
  misses: number;
  bestStreak: number;
  perfects: number;
  accuracy: number;
  topMultiplier: number;
  seconds: number;
  endReason: EndReason;
}

/** Why the run is paused: the player asked, or the tilt controller lost its signal. */
export type PauseReason = 'player' | 'controller';

export interface Popup {
  id: number;
  kind: 'pass' | 'miss';
  points: number;
  perfect: boolean;
}

interface GameStore {
  phase: Phase;
  settingsOpen: boolean;
  /** The Connect & Calibrate screen (Phase 2). */
  connectOpen: boolean;
  pauseReason: PauseReason | null;
  /** The controller is the chosen input but sends no data; resuming waits for it. */
  controllerLost: boolean;
  /** Bumped on every new run; the render loop starts a fresh session when it changes. */
  runId: number;
  hud: HudState;
  popup: Popup | null;
  toast: { id: number; text: string } | null;
  lastRun: (RunSummary & { rank: number }) | null;
  highScores: HighScore[];

  startRun: () => void;
  pause: (reason?: PauseReason) => void;
  resume: () => void;
  quitToTitle: () => void;
  finishRun: (run: RunSummary) => void;
  openSettings: () => void;
  closeSettings: () => void;
  openConnect: () => void;
  closeConnect: () => void;
  setControllerLost: (lost: boolean) => void;
  setHud: (hud: HudState) => void;
  showPopup: (p: Omit<Popup, 'id'>) => void;
  showToast: (text: string) => void;
  loadScores: () => void;
}

const storage = () => (typeof window === 'undefined' ? undefined : window.localStorage);

export const EMPTY_HUD: HudState = {
  score: 0,
  multiplier: 1,
  streak: 0,
  ringsToNext: 3,
  misses: 0,
  speedKmh: 0,
  pace: 1,
  boost: 1,
  boostState: 'ready',
  boostSecondsLeft: 0,
};

const blurFocus = () => {
  if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
};

let nextId = 1;

export const useGame = create<GameStore>()((set, get) => ({
  phase: 'title',
  settingsOpen: false,
  connectOpen: false,
  pauseReason: null,
  controllerLost: false,
  runId: 0,
  hud: EMPTY_HUD,
  popup: null,
  toast: null,
  lastRun: null,
  highScores: [],

  startRun: () => {
    // The tilt controller is the chosen input but sends nothing: show the Connect screen instead.
    if (get().controllerLost) {
      set({ connectOpen: true, settingsOpen: false });
      return;
    }
    // A focused button would also react to Space / Enter while flying.
    blurFocus();
    set((s) => ({
      phase: 'playing',
      settingsOpen: false,
      connectOpen: false,
      pauseReason: null,
      runId: s.runId + 1,
      hud: EMPTY_HUD,
      popup: null,
    }));
  },
  pause: (reason = 'player') => {
    if (get().phase === 'playing') set({ phase: 'paused', pauseReason: reason });
  },
  resume: () => {
    const s = get();
    if (s.phase !== 'paused' || s.controllerLost) return;
    blurFocus();
    set({ phase: 'playing', settingsOpen: false, connectOpen: false, pauseReason: null });
  },
  quitToTitle: () => set({ phase: 'title', settingsOpen: false, connectOpen: false, pauseReason: null, popup: null }),
  finishRun: (run) => {
    const entry: HighScore = {
      score: run.score,
      rings: run.rings,
      bestStreak: run.bestStreak,
      accuracy: run.accuracy,
      date: new Date().toISOString(),
    };
    const { list, rank } = addHighScore(get().highScores, entry);
    if (rank >= 0) saveHighScores(storage(), list);
    set({ phase: 'results', highScores: list, lastRun: { ...run, rank }, popup: null });
  },
  openSettings: () => set({ settingsOpen: true }),
  closeSettings: () => set({ settingsOpen: false }),
  openConnect: () => set({ connectOpen: true, settingsOpen: false }),
  closeConnect: () => set({ connectOpen: false }),
  setControllerLost: (lost) => set({ controllerLost: lost }),
  setHud: (hud) => set({ hud }),
  showPopup: (p) => set({ popup: { ...p, id: nextId++ } }),
  showToast: (text) => set({ toast: { id: nextId++, text } }),
  loadScores: () => set({ highScores: loadHighScores(storage()) }),
}));
