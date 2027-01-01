import { clamp } from '@/game/math';
import type { Vec3 } from './mount';

/**
 * Serial protocol v2 between the ESP32 controller and the browser (PRD §7.6).
 * The controller is just the ESP32 and the GY-521 (MPU6050): it sends tilt, no buttons.
 *
 * Device → browser, about 60 times a second:
 *   $O,<roll_deg>,<pitch_deg>,<ux>,<uy>,<uz>\n     e.g. "$O,-12.5,4.0,0.070,-0.216,0.974"
 *   ux, uy, uz (firmware 0.6 and newer): which way is up, as a unit vector in the sensor's axes.
 *   Firmware 0.5 sends only roll and pitch; 0.3 and older add a ",<buttons>" field, which is ignored.
 * Device → browser, in reply to PING:
 *   $PONG,<firmware_version>\n
 * Browser → device:
 *   CAL\n   redo the gyro bias calibration (hold still for 2 s)
 *   PING\n  ask for the firmware version
 *
 * Lines that do not start with "$" are debug text and are ignored.
 */
export const BAUD_RATE = 115200;

export type Packet =
  | { type: 'orientation'; roll: number; pitch: number; up?: Vec3 }
  | { type: 'pong'; firmware: string };

const NUMBER = /^-?\d+(\.\d+)?$/;

/** Parses one line from the controller. Returns null for debug text and for anything malformed. */
export function parseLine(raw: string): Packet | null {
  const line = raw.trim();
  if (!line.startsWith('$')) return null;
  const parts = line.slice(1).split(',');
  if (parts[0] === 'O' && parts.length === 6) {
    const values = parts.slice(1).map((v) => (NUMBER.test(v) ? Number(v) : NaN));
    if (values.some((v) => Number.isNaN(v))) return null;
    const [roll, pitch, ux, uy, uz] = values;
    if (Math.abs(roll) > 180 || Math.abs(pitch) > 180) return null;
    if ([ux, uy, uz].some((v) => Math.abs(v) > 1.5)) return null;
    return { type: 'orientation', roll, pitch, up: [ux, uy, uz] };
  }
  if (parts[0] === 'O' && (parts.length === 3 || parts.length === 4)) {
    const [, r, p, b] = parts;
    if (!NUMBER.test(r) || !NUMBER.test(p) || (b !== undefined && !/^\d+$/.test(b))) return null;
    const roll = Number(r);
    const pitch = Number(p);
    if (Math.abs(roll) > 180 || Math.abs(pitch) > 180) return null;
    return { type: 'orientation', roll, pitch };
  }
  if (parts[0] === 'PONG' && parts.length === 2 && parts[1].length > 0) {
    return { type: 'pong', firmware: parts[1] };
  }
  return null;
}

/** A serial line longer than this is noise (a protocol line is under 30 characters). */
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

/** Names the common USB-to-serial chips on ESP32 boards, for the connection status line. */
export function usbChipName(vendorId?: number, productId?: number): string {
  if (vendorId === 0x10c4) return 'CP210x';
  if (vendorId === 0x1a86) return 'CH340';
  if (vendorId === 0x0403) return 'FTDI';
  if (vendorId === 0x303a) return 'ESP32 USB';
  if (vendorId === undefined) return 'Serial port';
  return `USB ${vendorId.toString(16).padStart(4, '0')}:${(productId ?? 0).toString(16).padStart(4, '0')}`;
}
