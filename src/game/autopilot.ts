import { currentSpeed, type PlaneState } from './flight';
import { add, clamp, dot, headingOf, scale, sub, wrapAngle, type Vec3 } from './math';
import type { Ring } from './rings';
import type { ControlState } from '@/input/types';

/**
 * A simple pilot that uses the same roll / pitch inputs a player has. It follows the straight line
 * that leads into the next ring (the ring faces along that line) by aiming at a point a little way
 * ahead on it. The title screen uses it to fly the plane in the background, and the tests use it to
 * prove that every ring the spawner places can really be flown through.
 */
export const autopilot = (plane: PlaneState, ring: Ring, boost = false): ControlState => {
  // Nearest point on the approach line, then look ahead along it (~0.9 s of flight).
  const along = dot(sub(plane.position, ring.center), ring.normal);
  const lookahead = Math.max(25, currentSpeed(plane) * 0.9);
  const target: Vec3 = add(ring.center, scale(ring.normal, Math.min(along + lookahead, lookahead)));
  return steerToward(plane, target, boost);
};

/** Steers straight at a point. */
export const steerToward = (plane: PlaneState, target: Vec3, boost = false): ControlState => {
  const toTarget = sub(target, plane.position);
  const headingError = wrapAngle(headingOf(toTarget) - plane.heading);
  const horizontal = Math.hypot(toTarget.x, toTarget.z);
  const pitchError = Math.atan2(toTarget.y, horizontal) - plane.pitch;
  return {
    roll: clamp(headingError * 2.5 - plane.bank * 0.3, -1, 1),
    pitch: clamp(pitchError * 3, -1, 1),
    boost,
    start: false,
  };
};
