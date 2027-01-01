/**
 * How the sensor sits in the controller's case. Firmware 0.6 and newer send which way is up, as a
 * unit vector in the sensor's own axes; with a mount the game turns that into roll and pitch for
 * any mounting: flat, on its side, upside down, standing up.
 *
 * The player teaches the mount in two poses (Connect screen → Set up axes):
 *   1. hold the controller level, as when flying: that "up" is the mount's up;
 *   2. tip the nose down: the way "up" moves shows where the front is.
 */
export type Vec3 = readonly [number, number, number];

export interface Mount {
  /** Up, in sensor axes, while the controller is held level. Unit length. */
  up: Vec3;
  /** The controller's front (nose), in sensor axes. Unit length, at right angles to up. */
  forward: Vec3;
}

/** A flat sensor with its X arrow to the front: the same roll and pitch the firmware sends. */
export const DEFAULT_MOUNT: Mount = { up: [0, 0, 1], forward: [1, 0, 0] };

/** Tipping the nose at least this far tells the front apart from noise. */
export const MIN_TIP_DEGREES = 20;

const RAD = 180 / Math.PI;

export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const length = (a: Vec3): number => Math.sqrt(dot(a, a));

/** a scaled to length 1, or null when it is (nearly) zero. */
export function normalize(a: Vec3): Vec3 | null {
  const n = length(a);
  return n < 1e-6 ? null : scale(a, 1 / n);
}

/** The part of v at right angles to the unit vector axis, at length 1; null when v lies along axis. */
function perpendicular(v: Vec3, axis: Vec3, minLength = 1e-3): Vec3 | null {
  const p = sub(v, scale(axis, dot(v, axis)));
  return length(p) < minLength ? null : normalize(p);
}

/** The average direction of some up vectors, or null when there are none. */
export function averageUp(samples: readonly Vec3[]): Vec3 | null {
  if (samples.length === 0) return null;
  const sum = samples.reduce<Vec3>((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]);
  return normalize(sum);
}

/**
 * The controller's roll and pitch in degrees, from up in sensor axes:
 * roll > 0 is the right side down, pitch > 0 the nose up (the same signs as the "$O" packet).
 */
export function anglesFromUp(u: Vec3, m: Mount): { roll: number; pitch: number } {
  const right = cross(m.forward, m.up);
  const f = dot(u, m.forward);
  const r = dot(u, right);
  const v = dot(u, m.up);
  return { roll: Math.atan2(-r, v) * RAD, pitch: Math.atan2(f, Math.sqrt(r * r + v * v)) * RAD };
}

/**
 * Step 2 of Set up axes: the mount from the level pose and the nose-down pose.
 * Null when the nose was not tipped far enough (or was tipped straight sideways into a spin).
 */
export function mountFromPoses(level: Vec3, noseDown: Vec3): Mount | null {
  const up = normalize(level);
  const tipped = normalize(noseDown);
  if (!up || !tipped) return null;
  if (Math.acos(Math.max(-1, Math.min(1, dot(up, tipped)))) * RAD < MIN_TIP_DEGREES) return null;
  // Nose down: up now leans away from the front, so the front is the opposite of how it moved.
  const moved = perpendicular(tipped, up);
  return moved ? { up, forward: scale(moved, -1) } : null;
}

/** How far a pose is tipped from the mount's level, in degrees (for the Set up axes prompt). */
export function tipDegrees(u: Vec3, level: Vec3): number {
  const a = normalize(u);
  const b = normalize(level);
  if (!a || !b) return 0;
  return Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * RAD;
}

/**
 * Calibrate (level only): keeps the front the player set up, and takes this pose as level.
 * When the old front now points (nearly) straight up or down, it picks the sensor axis that lies
 * flattest instead; Set up axes then fixes the front properly.
 */
export function relevel(m: Mount, level: Vec3): Mount | null {
  const up = normalize(level);
  if (!up) return null;
  const forward =
    perpendicular(m.forward, up, 0.2) ??
    ([
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ] as Vec3[])
      .map((axis) => perpendicular(axis, up, 0.2))
      .find((p): p is Vec3 => p !== null) ??
    null;
  return forward ? { up, forward } : null;
}
