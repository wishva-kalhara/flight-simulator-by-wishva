import { clamp } from '@/game/math';

/**
 * Serial protocol v1 between the ESP32 controller and the browser (PRD §7.6).
 *
 * Device → browser, about 60 times a second:
 *   $O,<roll_deg>,<pitch_deg>,<buttons>\n     e.g. "$O,-12.5,4.0,0"
 *   buttons: bit0 = Start, bit1 = Boost (1 = pressed)
 * Device → browser, in reply to PING:
 *   $PONG,<firmware_version>\n
 * Browser → device:
 *   CAL\n   redo the gyro bias calibration (hold still for 2 s)
 *   PING\n  ask for the firmware version
 *
 * Lines that do not start with "$" are debug text and are ignored.
 */
export const BAUD_RATE = 115200;
export const BUTTON_START = 1;
export const BUTTON_BOOST = 2;

export type Packet =
  | { type: 'orientation'; roll: number; pitch: number; buttons: number }
  | { type: 'pong'; firmware: string };

const NUMBER = /^-?\d+(\.\d+)?$/;

/** Parses one line from the controller. Returns null for debug text and for anything malformed. */
export function parseLine(raw: string): Packet | null {
  const line = raw.trim();
  if (!line.startsWith('$')) return null;
  const parts = line.slice(1).split(',');
  if (parts[0] === 'O' && parts.length === 4) {
    const [, r, p, b] = parts;
    if (!NUMBER.test(r) || !NUMBER.test(p) || !/^\d+$/.test(b)) return null;
    const roll = Number(r);
    const pitch = Number(p);
    if (Math.abs(roll) > 180 || Math.abs(pitch) > 180) return null;
    return { type: 'orientation', roll, pitch, buttons: Number(b) & 0b11 };
  }
  if (parts[0] === 'PONG' && parts.length === 2 && parts[1].length > 0) {
    return { type: 'pong', firmware: parts[1] };
  }
  return null;
}

/** A serial line longer than this is noise (a line of protocol v1 is under 30 characters). */
const MAX_LINE = 200;

/** Joins the chunks a serial port delivers into whole lines. Chunks can end mid-line. */
export class LineSplitter {
  private buffer = '';

  push(chunk: string): string[] {
    this.buffer += chunk;
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    if (this.buffer.length > MAX_LINE) this.buffer = '';
    return lines.map((l) => l.replace(/\r$/, '')).filter((l) => l.length > 0 && l.length <= MAX_LINE);
  }

  reset(): void {
    this.buffer = '';
  }
}

/** Curve applied after the dead zone: small tilts give fine control, big tilts reach full input. */
export const TILT_EXPO = 1.5;

export interface TiltMapping {
  /** Degrees around level that count as 0. */
  deadZone: number;
  /** Degrees of tilt that give full input. */
  maxTilt: number;
  /** Multiplies the result (Settings → sensitivity). */
  sensitivity: number;
}

/** Wraps an angle difference into -180..180 degrees. */
export const wrapDegrees = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180;

/**
 * Turns a tilt angle into a control value -1..1 (PRD §7.7):
 * subtract the calibrated neutral, drop the dead zone, scale to max tilt, apply the expo curve.
 */
export function mapTilt(angle: number, offset: number, m: TiltMapping): number {
  const a = wrapDegrees(angle - offset);
  const dz = Math.max(0, m.deadZone);
  const magnitude = Math.abs(a);
  if (magnitude <= dz) return 0;
  const span = Math.max(1, m.maxTilt - dz);
  const value = clamp((magnitude - dz) / span, 0, 1) ** TILT_EXPO;
  return clamp(Math.sign(a) * value * m.sensitivity, -1, 1);
}

/** How long the Start button must be held to recalibrate (PRD §4.2). */
export const HOLD_TO_CALIBRATE_MS = 1000;

/**
 * Tells a tap of the Start button from a long hold.
 * A tap (released before 1 s) means start / confirm; a hold means recalibrate.
 * The tap is reported on release, so a hold never also starts a run.
 */
export class StartButton {
  private downAt: number | null = null;
  private holdFired = false;

  /** Call with every new button state; returns what happened, if anything. */
  update(pressed: boolean, nowMs: number): 'tap' | 'hold' | null {
    if (pressed) {
      if (this.downAt === null) {
        this.downAt = nowMs;
        this.holdFired = false;
        return null;
      }
      if (!this.holdFired && nowMs - this.downAt >= HOLD_TO_CALIBRATE_MS) {
        this.holdFired = true;
        return 'hold';
      }
      return null;
    }
    if (this.downAt === null) return null;
    const wasHold = this.holdFired;
    this.downAt = null;
    this.holdFired = false;
    return wasHold ? null : 'tap';
  }

  reset(): void {
    this.downAt = null;
    this.holdFired = false;
  }
}

/** Names the common USB-to-serial chips on ESP32 boards, for the connection status line. */
export function usbChipName(vendorId?: number, productId?: number): string {
  if (vendorId === 0x10c4) return 'CP210x';
  if (vendorId === 0x1a86) return 'CH340';
  if (vendorId === 0x0403) return 'FTDI';
  if (vendorId === 0x303a) return 'ESP32 USB';
  if (vendorId === undefined) return 'Serial port';
  return `USB ${vendorId.toString(16).padStart(4, '0')}:${(productId ?? 0).toString(16).padStart(4, '0')}`;
}
