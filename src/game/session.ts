import { FLIGHT, RINGS } from './config';
import { createPlane, speedForRings, stepPlane, type PlaneState } from './flight';
import { createRng } from './math';
import { checkCrossing, flewAway, ringRadiusFor, spawnRing, type Ring, type TrackCursor } from './rings';
import { createScore, isOutOfLives, registerMiss, registerPass, type ScoreState } from './scoring';
import { groundHeightAt } from './terrain';
import type { ControlState } from '@/input/types';

export type GameEvent =
  | { type: 'pass'; ring: Ring; points: number; perfect: boolean }
  | { type: 'miss'; ring: Ring }
  | { type: 'crash' };

export type EndReason = 'misses' | 'ground';

/** One run of the game: the plane, the rings, the score. Pure data, stepped by stepSession. */
export interface GameSession {
  plane: PlaneState;
  rings: Ring[];
  cursor: TrackCursor;
  rng: () => number;
  score: ScoreState;
  time: number;
  over: boolean;
  endReason: EndReason | null;
}

/** How long a passed or missed ring stays in the list (for the burst and fade-out). */
const JUDGED_RING_LIFETIME = 1.5;
/** Largest time step; a long frame (e.g. after switching tabs) is cut to this. */
export const MAX_DT = 1 / 20;

export const createSession = (seed: number): GameSession => {
  const plane = createPlane();
  const s: GameSession = {
    plane,
    rings: [],
    cursor: { position: { ...plane.position }, heading: plane.heading, nextId: 0 },
    rng: createRng(seed),
    score: createScore(),
    time: 0,
    over: false,
    endReason: null,
  };
  fillRings(s);
  return s;
};

export const pendingRings = (s: GameSession): Ring[] => s.rings.filter((r) => r.status === 'pending');

/** The ring the player has to fly through next (the brightest one). */
export const nextRing = (s: GameSession): Ring | undefined => s.rings.find((r) => r.status === 'pending');

const fillRings = (s: GameSession) => {
  let pending = pendingRings(s).length;
  while (pending < RINGS.ahead) {
    s.rings.push(spawnRing(s.cursor, s.rng, ringRadiusFor(s.score.ringsPassed)));
    pending++;
  }
};

/** Advances the run by dt seconds and returns what happened during this step. */
export const stepSession = (s: GameSession, control: ControlState, rawDt: number): GameEvent[] => {
  if (s.over) return [];
  const dt = Math.min(rawDt, MAX_DT);
  const events: GameEvent[] = [];
  s.time += dt;

  const from = { ...s.plane.position };
  stepPlane(s.plane, control, dt);
  const to = s.plane.position;

  const ring = nextRing(s);
  if (ring) {
    const cross = checkCrossing(ring, from, to);
    if (cross.crossed && cross.inside) {
      ring.status = 'passed';
      ring.perfect = cross.perfect;
      ring.judgedAt = s.time;
      const points = registerPass(s.score, cross.perfect);
      events.push({ type: 'pass', ring, points, perfect: cross.perfect });
    } else if (cross.crossed || flewAway(ring, to)) {
      ring.status = 'missed';
      ring.judgedAt = s.time;
      registerMiss(s.score);
      events.push({ type: 'miss', ring });
    }
  }

  s.plane.baseSpeed = speedForRings(s.score.ringsPassed);
  s.rings = s.rings.filter((r) => r.status === 'pending' || s.time - r.judgedAt < JUDGED_RING_LIFETIME);
  fillRings(s);

  const ground = groundHeightAt(to.x, to.z) + FLIGHT.groundHeight;
  if (to.y <= ground) {
    to.y = ground;
    s.over = true;
    s.endReason = 'ground';
    events.push({ type: 'crash' });
  } else if (isOutOfLives(s.score)) {
    s.over = true;
    s.endReason = 'misses';
  }
  return events;
};
