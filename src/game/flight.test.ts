import { describe, expect, it } from 'vitest';
import { BOOST, FLIGHT } from './config';
import { boostMeter, createPlane, currentSpeed, speedForRings, stepPlane } from './flight';
import { DEG } from './math';
import { NEUTRAL_CONTROL, type ControlState } from '@/input/types';

const fly = (control: Partial<ControlState>, seconds: number, plane = createPlane()) => {
  const c = { ...NEUTRAL_CONTROL, ...control };
  for (let t = 0; t < seconds; t += 1 / 60) stepPlane(plane, c, 1 / 60);
  return plane;
};

describe('flight model', () => {
  it('always moves forward, even with no input', () => {
    const p = fly({}, 1);
    expect(p.position.z).toBeCloseTo(-FLIGHT.baseSpeed, 0);
    expect(p.position.x).toBeCloseTo(0, 6);
  });

  it('banks toward roll × 60° and turns right on positive roll', () => {
    const p = fly({ roll: 1 }, 3);
    expect(p.bank).toBeCloseTo(FLIGHT.maxBank, 1);
    expect(p.heading).toBeGreaterThan(0);
    expect(p.position.x).toBeGreaterThan(0);
  });

  it('levels the wings again when roll is released', () => {
    const p = fly({ roll: 1 }, 2);
    fly({}, 3, p);
    expect(Math.abs(p.bank)).toBeLessThan(1 * DEG);
  });

  it('climbs on positive pitch and clamps at 40°', () => {
    const p = fly({ pitch: 1 }, 3);
    expect(p.pitch).toBeCloseTo(FLIGHT.maxPitch, 6);
    expect(p.position.y).toBeGreaterThan(FLIGHT.startAltitude);
  });

  it('drifts gently back toward level with no pitch input', () => {
    const p = fly({ pitch: 1 }, 0.5);
    const before = p.pitch;
    fly({}, 2, p);
    expect(p.pitch).toBeLessThan(before * 0.5);
  });

  it('pushes the nose down above the ceiling', () => {
    const p = createPlane();
    p.position.y = FLIGHT.ceiling + 30;
    fly({ pitch: 0.2 }, 1, p);
    expect(p.pitch).toBeLessThan(0);
  });

  it('boosts 1.6× for 1.5 s, then cools down for 5 s', () => {
    const p = fly({ boost: true }, 0.1);
    expect(currentSpeed(p)).toBeCloseTo(FLIGHT.baseSpeed * BOOST.factor, 6);
    fly({ boost: true }, BOOST.duration, p);
    expect(currentSpeed(p)).toBe(FLIGHT.baseSpeed);
    expect(boostMeter(p)).toBeLessThan(1);
    fly({ boost: true }, BOOST.cooldown - 0.5, p);
    expect(currentSpeed(p)).toBe(FLIGHT.baseSpeed); // still cooling down
    fly({ boost: true }, 1, p);
    expect(currentSpeed(p)).toBeGreaterThan(FLIGHT.baseSpeed); // ready again and boosting
  });

  it('ramps speed 2% per ring up to 1.8×', () => {
    expect(speedForRings(0)).toBe(FLIGHT.baseSpeed);
    expect(speedForRings(10)).toBeCloseTo(FLIGHT.baseSpeed * 1.2, 9);
    expect(speedForRings(1000)).toBeCloseTo(FLIGHT.baseSpeed * FLIGHT.maxSpeedFactor, 9);
  });
});
