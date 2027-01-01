import { describe, expect, it } from 'vitest';
import { RINGS } from './config';
import { createRng, distance, normalize, sub, vec, type Vec3 } from './math';
import { checkCrossing, isReachable, ringRadiusFor, spawnRing, type Ring, type TrackCursor } from './rings';

const makeRing = (center: Vec3, normal: Vec3, radius = 8): Ring => ({
  id: 0,
  center,
  normal: normalize(normal),
  radius,
  status: 'pending',
  perfect: false,
  judgedAt: 0,
});

describe('spawnRing', () => {
  it('always places rings inside the reachable cone and the altitude band', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const rng = createRng(seed);
      const cursor: TrackCursor = { position: vec(0, 45, 0), heading: 0, nextId: 0 };
      for (let i = 0; i < 300; i++) {
        const prev = { ...cursor.position };
        const prevHeading = cursor.heading;
        const ring = spawnRing(cursor, rng, 8);
        expect(isReachable(prev, prevHeading, ring.center)).toBe(true);
        expect(distance(prev, ring.center)).toBeCloseTo(RINGS.spacing, 6);
        expect(ring.center.y).toBeGreaterThanOrEqual(RINGS.minAltitude);
        expect(ring.center.y).toBeLessThanOrEqual(RINGS.maxAltitude);
        expect(ring.id).toBe(i);
      }
    }
  });

  it('faces each ring along the line from the previous ring', () => {
    const rng = createRng(7);
    const cursor: TrackCursor = { position: vec(0, 45, 0), heading: 0, nextId: 0 };
    const a = spawnRing(cursor, rng, 8);
    const b = spawnRing(cursor, rng, 8);
    const dir = normalize(sub(b.center, a.center));
    expect(b.normal.x).toBeCloseTo(dir.x, 9);
    expect(b.normal.y).toBeCloseTo(dir.y, 9);
    expect(b.normal.z).toBeCloseTo(dir.z, 9);
  });

  it('gives the same track for the same seed', () => {
    const run = (seed: number) => {
      const rng = createRng(seed);
      const cursor: TrackCursor = { position: vec(0, 45, 0), heading: 0, nextId: 0 };
      return Array.from({ length: 10 }, () => spawnRing(cursor, rng, 8).center);
    };
    expect(run(42)).toEqual(run(42));
    expect(run(42)).not.toEqual(run(43));
  });
});

describe('ringRadiusFor', () => {
  it('shrinks with score but never below the minimum', () => {
    expect(ringRadiusFor(0)).toBe(RINGS.startRadius);
    expect(ringRadiusFor(10)).toBeLessThan(RINGS.startRadius);
    expect(ringRadiusFor(10_000)).toBe(RINGS.minRadius);
  });
});

describe('checkCrossing', () => {
  // Ring at the origin facing -Z (the plane flies toward -Z).
  const ring = makeRing(vec(0, 0, 0), vec(0, 0, -1), 8);

  it('counts a pass through the centre as a perfect pass', () => {
    const r = checkCrossing(ring, vec(0, 0, 1), vec(0, 0, -1));
    expect(r).toEqual({ crossed: true, offset: 0, inside: true, perfect: true });
  });

  it('counts just inside the radius as a pass and just outside as a miss', () => {
    const inside = checkCrossing(ring, vec(7.999, 0, 0.5), vec(7.999, 0, -0.5));
    const outside = checkCrossing(ring, vec(8.001, 0, 0.5), vec(8.001, 0, -0.5));
    expect(inside.crossed && inside.inside).toBe(true);
    expect(outside.crossed && !outside.inside).toBe(true);
  });

  it('marks perfect only inside the inner 30% of the radius', () => {
    const edge = 8 * RINGS.perfectFraction;
    const p = checkCrossing(ring, vec(0, edge - 0.01, 1), vec(0, edge - 0.01, -1));
    const q = checkCrossing(ring, vec(0, edge + 0.01, 1), vec(0, edge + 0.01, -1));
    expect(p.crossed && p.perfect).toBe(true);
    expect(q.crossed && q.inside && !q.perfect).toBe(true);
  });

  it('uses the exact crossing point on a diagonal path', () => {
    // From (10, 0, 5) to (0, 0, -5): crosses z = 0 at x = 5, inside the ring.
    const r = checkCrossing(ring, vec(10, 0, 5), vec(0, 0, -5));
    expect(r.crossed).toBe(true);
    if (r.crossed) expect(r.offset).toBeCloseTo(5, 9);
  });

  it('does not judge a ring the plane has not reached or already left', () => {
    expect(checkCrossing(ring, vec(0, 0, 10), vec(0, 0, 5)).crossed).toBe(false);
    expect(checkCrossing(ring, vec(0, 0, -5), vec(0, 0, -10)).crossed).toBe(false);
  });

  it('ignores flying back through a ring from behind', () => {
    expect(checkCrossing(ring, vec(0, 0, -1), vec(0, 0, 1)).crossed).toBe(false);
  });

  it('catches a very fast plane that jumps across the ring in one frame', () => {
    const r = checkCrossing(ring, vec(1, 1, 60), vec(1, 1, -60));
    expect(r.crossed && r.inside).toBe(true);
  });

  it('works for tilted rings', () => {
    const tilted = makeRing(vec(100, 50, -200), vec(0.3, 0.2, -1), 6);
    const before = sub(tilted.center, tilted.normal);
    const after = { x: tilted.center.x + tilted.normal.x, y: tilted.center.y + tilted.normal.y, z: tilted.center.z + tilted.normal.z };
    const r = checkCrossing(tilted, before, after);
    expect(r.crossed && r.perfect).toBe(true);
  });
});
