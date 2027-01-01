import { BOOST, FLIGHT } from './config';
import { add, clamp, damp, forwardFrom, scale, vec, type Vec3 } from './math';
import type { ControlState } from '@/input/types';

/** Everything the arcade flight model needs to know about the plane (PRD §4.3–4.4). */
export interface PlaneState {
  position: Vec3;
  /** Yaw in radians. 0 faces -Z; positive turns right. */
  heading: number;
  /** Nose angle in radians. Positive is nose up. */
  pitch: number;
  /** Bank angle in radians. Positive is right wing down. */
  bank: number;
  /** Speed before boost (m/s); rises with rings passed. */
  baseSpeed: number;
  /** Seconds of boost left (> 0 while boosting). */
  boostTime: number;
  /** Seconds until boost is ready again (> 0 while cooling down). */
  boostCooldown: number;
}

export const createPlane = (): PlaneState => ({
  position: vec(0, FLIGHT.startAltitude, 0),
  heading: 0,
  pitch: 0,
  bank: 0,
  baseSpeed: FLIGHT.baseSpeed,
  boostTime: 0,
  boostCooldown: 0,
});

export const isBoosting = (p: PlaneState): boolean => p.boostTime > 0;

/** Current forward speed including boost. */
export const currentSpeed = (p: PlaneState): number => p.baseSpeed * (isBoosting(p) ? BOOST.factor : 1);

export const forwardOf = (p: PlaneState): Vec3 => forwardFrom(p.heading, p.pitch);

/**
 * Boost meter for the HUD, 0..1. While boosting it drains; while cooling down it refills;
 * 1 means ready.
 */
export const boostMeter = (p: PlaneState): number => {
  if (p.boostTime > 0) return p.boostTime / BOOST.duration;
  if (p.boostCooldown > 0) return 1 - p.boostCooldown / BOOST.cooldown;
  return 1;
};

/** Speed for a number of rings passed: +2% of S0 per ring, capped at 1.8 × S0. */
export const speedForRings = (ringsPassed: number): number =>
  FLIGHT.baseSpeed * Math.min(FLIGHT.maxSpeedFactor, 1 + FLIGHT.speedPerRing * ringsPassed);

/** Advances the plane by dt seconds. Mutates and returns the same object (it runs every frame). */
export const stepPlane = (p: PlaneState, control: ControlState, dt: number): PlaneState => {
  // Boost: 1.6x for 1.5 s, then a 5 s cooldown.
  if (p.boostTime > 0) {
    p.boostTime = Math.max(0, p.boostTime - dt);
    if (p.boostTime === 0) p.boostCooldown = BOOST.cooldown;
  } else if (p.boostCooldown > 0) {
    p.boostCooldown = Math.max(0, p.boostCooldown - dt);
  } else if (control.boost) {
    p.boostTime = BOOST.duration;
  }

  // Bank eases toward roll × 60°; with no input it eases back to level.
  const roll = clamp(control.roll, -1, 1);
  p.bank = damp(p.bank, roll * FLIGHT.maxBank, FLIGHT.bankResponse, dt);

  // Arcade steering: the turn rate follows sin(bank). There is no yaw input.
  p.heading += FLIGHT.turnRate * Math.sin(p.bank) * dt;

  // Pitch: rate control while there is input, gentle drift back to level without it.
  const pitchIn = clamp(control.pitch, -1, 1);
  if (Math.abs(pitchIn) > 0.01) {
    p.pitch += pitchIn * FLIGHT.pitchRate * dt;
  } else {
    p.pitch = damp(p.pitch, 0, FLIGHT.pitchAutoLevel, dt);
  }
  // Soft ceiling: above the limit the nose is pushed down, harder the higher you go.
  if (p.position.y > FLIGHT.ceiling) {
    const over = p.position.y - FLIGHT.ceiling;
    p.pitch -= Math.min(1, over / 20) * FLIGHT.pitchRate * 1.5 * dt;
  }
  p.pitch = clamp(p.pitch, -FLIGHT.maxPitch, FLIGHT.maxPitch);

  // Always moving forward along the nose.
  p.position = add(p.position, scale(forwardOf(p), currentSpeed(p) * dt));
  return p;
};

export const hitGround = (p: PlaneState): boolean => p.position.y <= FLIGHT.groundHeight;
