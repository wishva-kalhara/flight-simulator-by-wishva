'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { autopilot } from '@/game/autopilot';
import { FLIGHT } from '@/game/config';
import { boostMeter, currentSpeed, isBoosting } from '@/game/flight';
import { accuracy, multiplierFor, ringsToNextMultiplier } from '@/game/scoring';
import { createSession, nextRing, stepSession, type GameEvent, type GameSession } from '@/game/session';
import { NEUTRAL_CONTROL } from '@/input/types';
import { useGame, type HudState, type Phase, type RunSummary } from '@/presentation/store/game';
import { sfx } from '@/presentation/ui/sfx';
import { CRASH_SECONDS, newSeed, runtime } from './runtime';

/** Priority of the game loop: runs before the camera (-1) and the effects (0). */
export const LOOP_PRIORITY = -2;
const HUD_INTERVAL = 0.1;
const NO_EVENTS: GameEvent[] = [];

const hudFor = (s: GameSession): HudState => {
  const p = s.plane;
  return {
    score: s.score.score,
    multiplier: multiplierFor(s.score.streak),
    streak: s.score.streak,
    ringsToNext: ringsToNextMultiplier(s.score.streak),
    misses: s.score.misses,
    speedKmh: Math.round(currentSpeed(p) * 3.6),
    pace: p.baseSpeed / FLIGHT.baseSpeed,
    boost: boostMeter(p),
    boostState: isBoosting(p) ? 'boosting' : p.boostCooldown > 0 ? 'recharging' : 'ready',
    boostSecondsLeft: Math.ceil(p.boostCooldown),
  };
};

const summarize = (s: GameSession): RunSummary => ({
  score: s.score.score,
  rings: s.score.ringsPassed,
  misses: s.score.misses,
  bestStreak: s.score.bestStreak,
  perfects: s.score.perfects,
  accuracy: accuracy(s.score),
  topMultiplier: multiplierFor(s.score.bestStreak),
  seconds: s.time,
  endReason: s.endReason ?? 'misses',
});

/** Enter on a focused button already clicks it; don't also treat it as "start". */
const buttonHasFocus = () =>
  typeof document !== 'undefined' && document.activeElement instanceof HTMLButtonElement;

/**
 * Steps the game every frame. On the title screen the autopilot flies (attract mode);
 * while playing, the player's input does. Everything else in the scene reads runtime.session.
 */
export function GameLoop() {
  const lastRunId = useRef(useGame.getState().runId);
  const lastPhase = useRef<Phase>(useGame.getState().phase);
  const hudTimer = useRef(0);
  const wasBoosting = useRef(false);

  useFrame((_, dt) => {
    const g = useGame.getState();
    const control = runtime.input ? runtime.input.read() : NEUTRAL_CONTROL;
    const start = control.start && !g.settingsOpen && !g.connectOpen && !buttonHasFocus();
    runtime.events = NO_EVENTS;

    if (g.runId !== lastRunId.current) {
      // A new run: fresh world, rings and score.
      lastRunId.current = g.runId;
      runtime.session = createSession(newSeed());
      runtime.crash = null;
      wasBoosting.current = false;
      hudTimer.current = HUD_INTERVAL;
    } else if (g.phase === 'title' && lastPhase.current !== 'title') {
      // Back on the title screen: the autopilot gets a fresh flight.
      runtime.session = createSession(newSeed());
      runtime.crash = null;
    }
    lastPhase.current = g.phase;

    const s = runtime.session;
    switch (g.phase) {
      case 'title': {
        if (start) {
          g.startRun();
          break;
        }
        if (s.over) {
          runtime.session = createSession(newSeed());
          break;
        }
        const ring = nextRing(s);
        runtime.events = stepSession(s, ring ? autopilot(s.plane, ring) : NEUTRAL_CONTROL, dt);
        break;
      }
      case 'playing': {
        if (runtime.crash) {
          // The plane hit the ground: let the explosion play, then show the results.
          runtime.crash.age += Math.min(dt, 0.1);
          if (runtime.crash.age >= CRASH_SECONDS) g.finishRun(summarize(s));
          break;
        }
        if (g.controllerLost) {
          // The tilt controller was unplugged or went quiet: freeze the run (PRD §7.8).
          g.pause('controller');
          break;
        }
        const events = stepSession(s, control, dt);
        runtime.events = events;
        for (const e of events) {
          if (e.type === 'pass') {
            sfx.pass(e.perfect);
            g.showPopup({ kind: 'pass', points: e.points, perfect: e.perfect });
          } else if (e.type === 'miss') {
            sfx.miss();
            g.showPopup({ kind: 'miss', points: 0, perfect: false });
          } else {
            sfx.crash();
            runtime.crash = { position: { ...s.plane.position }, age: 0 };
          }
        }
        const boosting = isBoosting(s.plane);
        if (boosting && !wasBoosting.current) sfx.boost();
        wasBoosting.current = boosting;

        hudTimer.current += dt;
        if (hudTimer.current >= HUD_INTERVAL || s.over) {
          hudTimer.current = 0;
          g.setHud(hudFor(s));
        }
        if (s.over && !runtime.crash) g.finishRun(summarize(s));
        break;
      }
      case 'paused':
        if (start) g.resume();
        break;
      case 'results':
        if (start) g.startRun();
        break;
    }
  }, LOOP_PRIORITY);

  return null;
}
