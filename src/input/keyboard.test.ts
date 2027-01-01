import { describe, expect, it } from 'vitest';
import { KEY_RAMP_TIME, smoothAxis } from './keyboard';

describe('smoothAxis', () => {
  it('ramps from 0 to full over about 150 ms', () => {
    let v = 0;
    for (let t = 0; t < KEY_RAMP_TIME / 2 - 1e-9; t += 1 / 120) v = smoothAxis(v, 1, 1 / 120);
    expect(v).toBeGreaterThan(0.4);
    expect(v).toBeLessThan(0.6);
    for (let t = 0; t < KEY_RAMP_TIME; t += 1 / 120) v = smoothAxis(v, 1, 1 / 120);
    expect(v).toBe(1);
  });

  it('eases back to 0 on release and never overshoots', () => {
    let v = 1;
    for (let i = 0; i < 100; i++) v = smoothAxis(v, 0, 1 / 60);
    expect(v).toBe(0);
    expect(smoothAxis(0.05, 0, 1)).toBe(0);
  });
});
