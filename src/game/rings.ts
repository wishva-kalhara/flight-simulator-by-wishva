import { RINGS } from './config';
import {
  add,
  clamp,
  distance,
  dot,
  headingOf,
  normalize,
  randRange,
  scale,
  sub,
  vec,
  wrapAngle,
  type Vec3,
} from './math';

export type RingStatus = 'pending' | 'passed' | 'missed';

export interface Ring {
  id: number;
  center: Vec3;
  /** Unit vector the ring faces: the line from the previous ring to this one. */
  normal: Vec3;
  radius: number;
  status: RingStatus;
  perfect: boolean;
  /** Simulation time when the ring was passed or missed (for the burst / fade effect). */
  judgedAt: number;
}

/** Where the next ring will be placed from. */
export interface TrackCursor {
  position: Vec3;
  heading: number;
  nextId: number;
}

export const ringRadiusFor = (ringsPassed: number): number =>
  Math.max(RINGS.minRadius, RINGS.startRadius - RINGS.shrinkPerRing * ringsPassed);

/**
 * Places the next ring forward from the cursor, inside the reachable cone (PRD §4.5):
 * the direction turns by at most maxTurn and climbs or dives by at most maxClimb,
 * and the height stays inside the allowed altitude band.
 */
export const spawnRing = (cursor: TrackCursor, rng: () => number, radius: number): Ring => {
  const heading = cursor.heading + randRange(rng, -RINGS.maxTurn, RINGS.maxTurn);
  const maxRise = RINGS.spacing * Math.sin(RINGS.maxClimb);
  const targetY = clamp(
    cursor.position.y + randRange(rng, -maxRise, maxRise),
    RINGS.minAltitude,
    RINGS.maxAltitude,
  );
  const dy = targetY - cursor.position.y;
  const horizontal = Math.sqrt(RINGS.spacing * RINGS.spacing - dy * dy);
  const step = vec(Math.sin(heading) * horizontal, dy, -Math.cos(heading) * horizontal);
  const center = add(cursor.position, step);

  const ring: Ring = {
    id: cursor.nextId,
    center,
    normal: normalize(step),
    radius,
    status: 'pending',
    perfect: false,
    judgedAt: 0,
  };
  cursor.position = center;
  cursor.heading = heading;
  cursor.nextId += 1;
  return ring;
};

/**
 * Reachability check used by the tests: the turn and the climb from one ring segment to the next
 * must stay inside the cone the spawner promises, and the ring must sit in the altitude band.
 */
export const isReachable = (prev: Vec3, prevHeading: number, next: Vec3): boolean => {
  const step = sub(next, prev);
  const horizontal = Math.hypot(step.x, step.z);
  const turn = Math.abs(wrapAngle(headingOf(step) - prevHeading));
  const climb = Math.abs(Math.atan2(step.y, horizontal));
  const eps = 1e-9;
  return (
    turn <= RINGS.maxTurn + eps &&
    climb <= RINGS.maxClimb + eps &&
    next.y >= RINGS.minAltitude - eps &&
    next.y <= RINGS.maxAltitude + eps
  );
};

export type CrossResult = { crossed: false } | { crossed: true; offset: number; inside: boolean; perfect: boolean };

/**
 * Did the plane cross the ring's plane while moving from `from` to `to`?
 * If so, how far from the centre did it cross? Inside the radius is a pass, outside is a miss.
 * Using the segment (not just the current point) means a fast plane can't skip through a ring
 * between two frames.
 */
export const checkCrossing = (ring: Ring, from: Vec3, to: Vec3): CrossResult => {
  const a = dot(sub(from, ring.center), ring.normal);
  const b = dot(sub(to, ring.center), ring.normal);
  // Must go from the front side (behind the plane of the ring) to the back side.
  if (!(a < 0 && b >= 0)) return { crossed: false };
  const t = a / (a - b);
  const hit = add(from, scale(sub(to, from), t));
  const offset = distance(hit, ring.center);
  const inside = offset <= ring.radius;
  return { crossed: true, offset, inside, perfect: inside && offset <= ring.radius * RINGS.perfectFraction };
};

/** The plane flew so far away from the next ring that it can no longer be taken. */
export const flewAway = (ring: Ring, position: Vec3): boolean => distance(ring.center, position) > RINGS.flyAwayDistance;
