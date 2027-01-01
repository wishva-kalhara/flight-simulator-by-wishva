import { describe, expect, it } from 'vitest';
import { HOLD_TO_CALIBRATE_MS, LineSplitter, StartButton, mapTilt, parseLine, usbChipName, wrapDegrees } from './serialProtocol';

describe('parseLine', () => {
  it('reads an orientation packet', () => {
    expect(parseLine('$O,-12.5,4.0,0')).toEqual({ type: 'orientation', roll: -12.5, pitch: 4, buttons: 0 });
    expect(parseLine('$O,3,-0.5,3\r')).toEqual({ type: 'orientation', roll: 3, pitch: -0.5, buttons: 3 });
  });

  it('reads the firmware version', () => {
    expect(parseLine('$PONG,0.1.0')).toEqual({ type: 'pong', firmware: '0.1.0' });
  });

  it('ignores debug text and malformed lines', () => {
    for (const line of ['MPU6050 found', '# calibrating', '', '$O,1,2', '$O,a,2,0', '$O,1,2,x', '$O,1,2,0,9', '$X,1', '$O,400,0,0', '$PONG,']) {
      expect(parseLine(line)).toBeNull();
    }
  });

  it('keeps only the two button bits', () => {
    expect(parseLine('$O,0,0,7')).toMatchObject({ buttons: 3 });
  });
});

describe('LineSplitter', () => {
  it('joins chunks that end mid-line', () => {
    const s = new LineSplitter();
    expect(s.push('$O,1.0,2')).toEqual([]);
    expect(s.push('.0,0\r\n$O,3')).toEqual(['$O,1.0,2.0,0']);
    expect(s.push('.0,4.0,1\n\n')).toEqual(['$O,3.0,4.0,1']);
  });

  it('drops a runaway line with no newline', () => {
    const s = new LineSplitter();
    s.push('x'.repeat(500));
    expect(s.push('\n$O,0,0,0\n')).toEqual(['$O,0,0,0']);
  });
});

describe('mapTilt', () => {
  const m = { deadZone: 3, maxTilt: 35, sensitivity: 1 };

  it('is 0 inside the dead zone', () => {
    expect(mapTilt(2.9, 0, m)).toBe(0);
    expect(mapTilt(-3, 0, m)).toBe(0);
  });

  it('gives full input at max tilt and clamps beyond it', () => {
    expect(mapTilt(35, 0, m)).toBeCloseTo(1);
    expect(mapTilt(-60, 0, m)).toBe(-1);
  });

  it('follows the expo curve in between', () => {
    // Halfway through the usable range: 0.5 ^ 1.5
    expect(mapTilt(19, 0, m)).toBeCloseTo(0.5 ** 1.5, 5);
    expect(mapTilt(-19, 0, m)).toBeCloseTo(-(0.5 ** 1.5), 5);
  });

  it('measures from the calibrated neutral pose', () => {
    expect(mapTilt(10, 10, m)).toBe(0);
    expect(mapTilt(45, 10, m)).toBeCloseTo(1);
  });

  it('applies sensitivity and stays within -1..1', () => {
    expect(mapTilt(19, 0, { ...m, sensitivity: 2 })).toBeCloseTo(2 * 0.5 ** 1.5, 5);
    expect(mapTilt(30, 0, { ...m, sensitivity: 2 })).toBe(1);
  });

  it('handles angles across ±180', () => {
    expect(wrapDegrees(190)).toBe(-170);
    expect(mapTilt(-175, 175, m)).toBeGreaterThan(0);
  });
});

describe('StartButton', () => {
  it('reports a tap on release', () => {
    const b = new StartButton();
    expect(b.update(true, 0)).toBeNull();
    expect(b.update(true, 100)).toBeNull();
    expect(b.update(false, 150)).toBe('tap');
    expect(b.update(false, 200)).toBeNull();
  });

  it('reports a hold once after 1 s, and no tap after it', () => {
    const b = new StartButton();
    b.update(true, 0);
    expect(b.update(true, HOLD_TO_CALIBRATE_MS - 1)).toBeNull();
    expect(b.update(true, HOLD_TO_CALIBRATE_MS)).toBe('hold');
    expect(b.update(true, HOLD_TO_CALIBRATE_MS + 500)).toBeNull();
    expect(b.update(false, HOLD_TO_CALIBRATE_MS + 600)).toBeNull();
  });
});

describe('usbChipName', () => {
  it('names the usual ESP32 USB chips', () => {
    expect(usbChipName(0x10c4, 0xea60)).toBe('CP210x');
    expect(usbChipName(0x1a86, 0x7523)).toBe('CH340');
    expect(usbChipName(undefined)).toBe('Serial port');
  });
});
