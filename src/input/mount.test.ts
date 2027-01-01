import { describe, expect, it } from 'vitest';
import { anglesFromUp, DEFAULT_MOUNT, mountFromPoses, relevel, tipDegrees, type Mount, type Vec3 } from './mount';
import { parseLine } from './serialProtocol';

const deg = Math.PI / 180;
/** Up in a flat sensor's axes when the controller has this roll and pitch (same signs as the packet). */
const flatUp = (roll: number, pitch: number): Vec3 => [
  Math.sin(pitch * deg),
  Math.cos(pitch * deg) * Math.sin(roll * deg),
  Math.cos(pitch * deg) * Math.cos(roll * deg),
];

describe('anglesFromUp', () => {
  it('matches the firmware angles for a flat sensor', () => {
    const a = anglesFromUp(flatUp(20, -10), DEFAULT_MOUNT);
    expect(a.roll).toBeCloseTo(20, 5);
    expect(a.pitch).toBeCloseTo(-10, 5);
  });
});

describe('mountFromPoses', () => {
  // Sensor standing on its edge: its -Y axis points up and its Z axis to the front.
  const level: Vec3 = [0, -1, 0];
  it('learns a sensor standing on its edge from level + nose down', () => {
    // Nose down 45°: up now leans away from the front (Z), so it gains -Z.
    const noseDown: Vec3 = [0, -Math.SQRT1_2, -Math.SQRT1_2];
    const m = mountFromPoses(level, noseDown) as Mount;
    expect(m).not.toBeNull();
    expect(m.forward[2]).toBeCloseTo(1, 5);
    expect(anglesFromUp(level, m).roll).toBeCloseTo(0, 5);
    expect(anglesFromUp(noseDown, m).pitch).toBeCloseTo(-45, 5);
    // Right is front x up = Z x (-Y) = +X. Right side down: +X dips, so up leans towards -X.
    const rightDown: Vec3 = [-Math.sin(30 * deg), -Math.cos(30 * deg), 0];
    expect(anglesFromUp(rightDown, m).roll).toBeCloseTo(30, 5);
  });

  it('refuses a tip too small to tell the front', () => {
    expect(mountFromPoses(level, [0, -1, -0.1])).toBeNull();
  });

  it('works for a flat sensor turned round (X to the back)', () => {
    const m = mountFromPoses([0, 0, 1], [Math.SQRT1_2, 0, Math.SQRT1_2]) as Mount;
    expect(m.forward[0]).toBeCloseTo(-1, 5);
    expect(anglesFromUp(flatUp(0, 15), m).pitch).toBeCloseTo(-15, 5);
  });
});

describe('relevel', () => {
  it('keeps the front and takes the new level', () => {
    const m = relevel(DEFAULT_MOUNT, flatUp(5, 5)) as Mount;
    expect(tipDegrees(m.up, flatUp(5, 5))).toBeCloseTo(0, 5);
    expect(anglesFromUp(flatUp(5, 5), m).roll).toBeCloseTo(0, 5);
    expect(anglesFromUp(flatUp(5, 5), m).pitch).toBeCloseTo(0, 5);
  });

  it('picks another front when the old one points straight up', () => {
    const m = relevel(DEFAULT_MOUNT, [1, 0, 0]) as Mount;
    expect(Math.abs(m.forward[0])).toBeLessThan(0.2);
  });
});

describe('parseLine with the up vector', () => {
  it('reads firmware 0.6 lines', () => {
    expect(parseLine('$O,-12.5,4.0,0.070,-0.216,0.974')).toEqual({
      type: 'orientation',
      roll: -12.5,
      pitch: 4,
      up: [0.07, -0.216, 0.974],
    });
  });
  it('rejects a broken up vector', () => {
    expect(parseLine('$O,1,2,0.1,x,0.9')).toBeNull();
    expect(parseLine('$O,1,2,3,0,0')).toBeNull();
  });
});
