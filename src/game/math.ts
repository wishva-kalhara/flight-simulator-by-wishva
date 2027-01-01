// Small vector and number helpers. The game logic uses these plain objects (not three.js)
// so it stays pure TypeScript and can be unit-tested in Node.

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const DEG = Math.PI / 180;

export const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const distance = (a: Vec3, b: Vec3): number => length(sub(a, b));
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l === 0 ? vec(0, 0, -1) : scale(a, 1 / l);
};

export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** Frame-rate independent easing: moves `current` toward `target` with the given response rate (1/s). */
export const damp = (current: number, target: number, rate: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-rate * dt));

/** Moves `current` toward `target` by at most `maxStep`. */
export const approach = (current: number, target: number, maxStep: number): number => {
  if (current < target) return Math.min(target, current + maxStep);
  return Math.max(target, current - maxStep);
};

/** Wraps an angle to the range -PI..PI. */
export const wrapAngle = (a: number): number => {
  let r = (a + Math.PI) % (2 * Math.PI);
  if (r < 0) r += 2 * Math.PI;
  return r - Math.PI;
};

/**
 * Direction of travel for a heading (yaw) and pitch.
 * Heading 0 faces -Z (three.js "forward"); a positive heading turns right, toward +X.
 */
export const forwardFrom = (heading: number, pitch: number): Vec3 => ({
  x: Math.sin(heading) * Math.cos(pitch),
  y: Math.sin(pitch),
  z: -Math.cos(heading) * Math.cos(pitch),
});

/** Heading (yaw) of a direction vector, using the same convention as forwardFrom. */
export const headingOf = (d: Vec3): number => Math.atan2(d.x, -d.z);

/** Seeded pseudo-random number generator (mulberry32), returns 0..1. */
export const createRng = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const randRange = (rng: () => number, min: number, max: number): number => min + (max - min) * rng();
