import { DEG } from './math';

/** Tuning numbers for the arcade flight model and rules (PRD §4). Distances in metres, times in seconds. */
export const FLIGHT = {
  /** Starting forward speed S0 (m/s). 40 m/s = 144 km/h. */
  baseSpeed: 40,
  /** Speed gained per ring passed, as a fraction of S0 (2%). */
  speedPerRing: 0.02,
  /** Cap on the speed ramp, as a multiple of S0. */
  maxSpeedFactor: 1.8,
  /** Full roll input gives this bank angle. */
  maxBank: 60 * DEG,
  /** How quickly the bank angle eases toward its target (1/s). */
  bankResponse: 4,
  /** Turn rate at 90° of bank; the real rate is this × sin(bank). */
  turnRate: 55 * DEG,
  /** Pitch rate at full pitch input. */
  pitchRate: 50 * DEG,
  /** Nose angle limit, so the plane can't loop. */
  maxPitch: 40 * DEG,
  /** Auto-level: how fast the nose drifts back to level with no input (1/s). */
  pitchAutoLevel: 0.8,
  /** Touching this height ends the run. */
  groundHeight: 1,
  /** Above this height a soft ceiling pushes the nose down. */
  ceiling: 170,
  startAltitude: 45,
} as const;

export const BOOST = {
  factor: 1.6,
  duration: 1.5,
  cooldown: 5,
} as const;

export const RINGS = {
  /** Rings that always exist ahead of the plane. */
  ahead: 6,
  /** Distance between one ring and the next. */
  spacing: 150,
  /** Largest change of direction between two ring segments (left / right). */
  maxTurn: 24 * DEG,
  /** Steepest climb or dive between two rings. */
  maxClimb: 12 * DEG,
  minAltitude: 22,
  maxAltitude: 130,
  startRadius: 9,
  minRadius: 5.5,
  /** Radius lost per ring passed (difficulty). */
  shrinkPerRing: 0.06,
  /** Passing within this fraction of the radius is a "perfect" pass. */
  perfectFraction: 0.3,
  /** If the plane gets this far from the next ring without crossing it, the ring counts as missed. */
  flyAwayDistance: 2.2 * 150,
} as const;

export const SCORE = {
  ringPoints: 100,
  perfectBonus: 50,
  /** Streak rings needed for each +1 on the multiplier. */
  streakPerStep: 3,
  maxMultiplier: 5,
  maxMisses: 3,
} as const;
