import { describe, expect, it } from 'vitest';
import { autopilot } from './autopilot';
import { RINGS } from './config';
import { createSession, nextRing, pendingRings, stepSession, type GameEvent } from './session';
import { NEUTRAL_CONTROL } from '@/input/types';

const DT = 1 / 60;

/** Lets the autopilot fly the session until `rings` rings are judged or the run ends. */
const flyWithAutopilot = (seed: number, rings: number, boostEvery = 0) => {
  const s = createSession(seed);
  const events: GameEvent[] = [];
  let steps = 0;
  while (!s.over && s.score.ringsPassed + s.score.misses < rings && steps < 60 * 60 * 10) {
    const target = nextRing(s)!;
    const boost = boostEvery > 0 && steps % boostEvery === 0;
    events.push(...stepSession(s, autopilot(s.plane, target, boost), DT));
    steps++;
  }
  return { s, events };
};

describe('game session', () => {
  it('always keeps 6 rings ahead', () => {
    const s = createSession(1);
    expect(pendingRings(s)).toHaveLength(RINGS.ahead);
    for (let i = 0; i < 600; i++) stepSession(s, autopilot(s.plane, nextRing(s)!), DT);
    expect(pendingRings(s)).toHaveLength(RINGS.ahead);
    expect(s.score.ringsPassed).toBeGreaterThan(0);
  });

  it('every ring can be flown through: an autopilot passes 60 rings in a row on many tracks', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { s } = flyWithAutopilot(seed, 60);
      expect({ seed, misses: s.score.misses, over: s.over }).toEqual({ seed, misses: 0, over: false });
      expect(s.score.ringsPassed).toBe(60);
    }
  });

  it('boosting into turns is a risk, but most rings are still taken when boosting non-stop', () => {
    // Boost makes the plane 1.6x faster with the same turn rate, so a sharp turn taken at full boost
    // can be missed. Without boost every ring is reachable (test above).
    let passed = 0;
    let missed = 0;
    for (let seed = 100; seed <= 110; seed++) {
      const { s } = flyWithAutopilot(seed, 60, 30);
      passed += s.score.ringsPassed;
      missed += s.score.misses;
    }
    expect(passed / (passed + missed)).toBeGreaterThan(0.9);
  });

  it('flying straight on misses rings until the third miss ends the run', () => {
    const s = createSession(3);
    const events: GameEvent[] = [];
    // Fly straight and level with no input: the track turns away, so rings are missed.
    for (let i = 0; i < 60 * 120 && !s.over; i++) events.push(...stepSession(s, NEUTRAL_CONTROL, DT));
    expect(s.over).toBe(true);
    expect(s.endReason).toBe('misses');
    expect(events.filter((e) => e.type === 'miss')).toHaveLength(3);
  });

  it('diving into the ground ends the run', () => {
    const s = createSession(5);
    const control = { ...NEUTRAL_CONTROL, pitch: -1 };
    for (let i = 0; i < 60 * 30 && !s.over; i++) stepSession(s, control, DT);
    expect(s.over).toBe(true);
    expect(s.endReason).toBe('ground');
  });

  it('speeds up as rings are passed', () => {
    const { s } = flyWithAutopilot(9, 20);
    expect(s.plane.baseSpeed).toBeGreaterThan(40);
  });

  it('does nothing once the run is over', () => {
    const s = createSession(5);
    s.over = true;
    const before = { ...s.plane.position };
    expect(stepSession(s, NEUTRAL_CONTROL, DT)).toEqual([]);
    expect(s.plane.position).toEqual(before);
  });
});
