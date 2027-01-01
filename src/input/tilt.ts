import {
  BAUD_RATE,
  LineSplitter,
  mapTilt,
  parseLine,
  usbChipName,
  type TiltMapping,
} from './serialProtocol';
import { anglesFromUp, averageUp, type Mount, type Vec3 } from './mount';
import { NEUTRAL_CONTROL, type ControlState, type InputSource, type InputStatus } from './types';

// The parts of the Web Serial API this file uses (Chrome and Edge only). Declared here because
// Web Serial is not in TypeScript's standard DOM types.
export interface WebSerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
}
export interface WebSerialPort {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  getInfo(): WebSerialPortInfo;
  /** A name to show for the port, when it is not a USB chip (the Wi-Fi link gives its address). */
  readonly label?: string;
  setSignals?(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
}
/**
 * Where the controller's lines come from: navigator.serial for USB, or the Wi-Fi link (wifi.ts),
 * which offers the same shape so everything after the connection works the same way.
 */
export interface WebSerial extends EventTarget {
  requestPort(options?: object): Promise<WebSerialPort>;
  getPorts(): Promise<WebSerialPort[]>;
}

/** navigator.serial, or null in browsers without Web Serial (Firefox, Safari) and on the server. */
export const webSerial = (): WebSerial | null =>
  typeof navigator !== 'undefined' && 'serial' in navigator ? (navigator as unknown as { serial: WebSerial }).serial : null;

/** No packet for this long while connected means the signal is lost (PRD: pause within 1 s). */
export const SIGNAL_LOST_MS = 600;
/** Time constant of the light smoothing on tilt input (PRD §7.7). */
export const TILT_SMOOTHING_S = 0.05;
/** Samples averaged when saving the neutral pose: about half a second at 60 packets/s. */
const NEUTRAL_SAMPLES = 30;
const PING_INTERVAL_MS = 1000;
const PING_TRIES = 8;
const LAST_PORT_KEY = 'omni-flight:serial-port:v1';

export type Signal = 'waiting' | 'live' | 'lost';

/** What the Connect screen and the HUD show about the controller. */
export interface TiltInfo {
  status: InputStatus;
  /** Only meaningful while connected: waiting for the first packet, streaming, or gone quiet. */
  signal: Signal;
  /** e.g. "CP210x" */
  port: string | null;
  firmware: string | null;
  packetsPerSecond: number;
  error: string | null;
}

export type LinkKind = 'serial' | 'wifi';

export interface TiltOptions {
  mapping: () => TiltMapping & { invertPitch: boolean };
  /** The calibrated neutral pose, in degrees. */
  offsets: () => { roll: number; pitch: number };
  /** How the sensor sits in the case; null or absent: flat, X to the front (use the packet's angles). */
  mount?: () => Mount | null;
  /** Called whenever TiltInfo changes. */
  onInfo?: (info: TiltInfo) => void;
  /** The link to start with; defaults to navigator.serial. */
  serial?: WebSerial | null;
  /** What that link is; defaults to 'serial' (USB). */
  kind?: LinkKind;
  /** For tests; milliseconds. */
  now?: () => number;
}

const describeError = (e: unknown): string => {
  const name = e instanceof Error ? e.name : '';
  if (name === 'NotFoundError') return 'No port chosen.';
  if (name === 'InvalidStateError' || name === 'NetworkError') {
    return 'The port is busy. Close the Arduino Serial Monitor or any other app using it, then try again.';
  }
  if (name === 'SecurityError') return 'The browser blocked access to the serial port.';
  return e instanceof Error ? e.message : 'Could not open the port.';
};

/**
 * The ESP32 tilt controller, over USB (Web Serial, 115200 baud) or Wi-Fi (a WebSocket, see wifi.ts).
 * Reads "$O,roll,pitch" lines and turns them into the same ControlState the keyboard gives.
 */
export class TiltInput implements InputSource {
  status: InputStatus = 'disconnected';

  private serial: WebSerial | null;
  private kind: LinkKind;
  private readonly now: () => number;
  private port: WebSerialPort | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private loop: Promise<void> | null = null;
  /** Bumped whenever the port closes, so an old read loop knows to stop. */
  private generation = 0;
  /** The connect or reconnect in progress, so a second call (a double click, React's double effect) waits for it. */
  private pending: Promise<boolean> | null = null;
  private lines = new LineSplitter();

  private rawRoll = 0;
  private rawPitch = 0;
  private lastPacketAt = 0;
  private rawUp: Vec3 | null = null;
  private samples: { roll: number; pitch: number; up: Vec3 | null }[] = [];
  private rateCount = 0;
  private rateWindowStart = 0;
  private rate = 0;
  private roll = 0;
  private pitch = 0;
  private lastRead = 0;

  private portName: string | null = null;
  private firmware: string | null = null;
  private error: string | null = null;
  private pingTimer: ReturnType<typeof setTimeout> | null = null;
  private lastInfoKey = '';

  constructor(private readonly options: TiltOptions) {
    this.serial = options.serial === undefined ? webSerial() : options.serial;
    this.kind = options.kind ?? 'serial';
    this.now = options.now ?? (() => performance.now());
    this.serial?.addEventListener('disconnect', this.onPortGone);
    this.serial?.addEventListener('connect', this.onPortPlugged);
  }

  get id(): LinkKind {
    return this.kind;
  }

  /** USB needs Web Serial (Chrome and Edge on desktop); Wi-Fi works in any browser. */
  get supported(): boolean {
    return this.serial !== null;
  }

  /** Switches between USB and Wi-Fi. Closes the current connection first. */
  async setLink(kind: LinkKind, link: WebSerial | null): Promise<void> {
    if (kind === this.kind && link === this.serial) return;
    this.serial?.removeEventListener('disconnect', this.onPortGone);
    this.serial?.removeEventListener('connect', this.onPortPlugged);
    const keepReconnecting = this.autoReconnect;
    await this.close();
    this.kind = kind;
    this.serial = link;
    this.error = null;
    this.portName = null;
    this.firmware = null;
    this.autoReconnect = keepReconnecting;
    this.serial?.addEventListener('disconnect', this.onPortGone);
    this.serial?.addEventListener('connect', this.onPortPlugged);
    this.lastInfoKey = '';
    this.emit();
  }

  /** When true, plugging an approved controller back in reconnects it without a click. */
  autoReconnect = false;

  /** Opens the browser's port picker. Must be called from a click. */
  async connect(): Promise<void> {
    const serial = this.serial;
    if (!serial) {
      this.fail(
        this.kind === 'wifi'
          ? 'Wi-Fi is not available here.'
          : 'This browser has no Web Serial. Use Chrome or Edge on a computer, or switch to Wi-Fi.',
      );
      return;
    }
    await this.once(async () => {
      let port: WebSerialPort;
      try {
        port = await serial.requestPort();
      } catch (e) {
        // Closing the picker without choosing is not an error worth a red message.
        this.error = e instanceof Error && e.name === 'NotFoundError' ? null : describeError(e);
        this.emit();
        return false;
      }
      return this.open(port);
    });
  }

  /**
   * Reconnects to a port this site was allowed to use before, without the picker.
   * Returns false when there is none (or it is not plugged in).
   */
  async reconnect(): Promise<boolean> {
    const serial = this.serial;
    if (!serial) return false;
    return this.once(async () => {
      const ports = await serial.getPorts();
      if (ports.length === 0) return false;
      const last = readLastPort();
      const port =
        ports.find((p) => last && p.getInfo().usbVendorId === last.usbVendorId && p.getInfo().usbProductId === last.usbProductId) ??
        ports[0];
      return this.open(port);
    });
  }

  /** Runs one connection attempt at a time; does nothing while already connected. */
  private once(attempt: () => Promise<boolean>): Promise<boolean> {
    if (this.pending) return this.pending;
    if (this.status === 'connected') return Promise.resolve(true);
    this.pending = attempt().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  disconnect(): void {
    void this.close();
  }

  /** Closes the port and stops listening for plug-in events. */
  dispose(): void {
    this.serial?.removeEventListener('disconnect', this.onPortGone);
    this.serial?.removeEventListener('connect', this.onPortPlugged);
    void this.close();
  }

  get info(): TiltInfo {
    return {
      status: this.status,
      signal: this.signal(this.now()),
      port: this.portName,
      firmware: this.firmware,
      packetsPerSecond: this.status === 'connected' ? this.rate : 0,
      error: this.error,
    };
  }

  /** True while packets are arriving. */
  isLive(now = this.now()): boolean {
    return this.signal(now) === 'live';
  }

  /** The latest angles straight from the device (degrees, before calibration). */
  raw(): { roll: number; pitch: number } {
    return { roll: this.rawRoll, pitch: this.rawPitch };
  }

  /** The latest up direction in sensor axes (firmware 0.6 and newer), or null. */
  up(): Vec3 | null {
    return this.isLive() ? this.rawUp : null;
  }

  /** The last half second of up directions, averaged: a steady pose for Set up axes and Calibrate. */
  steadyUp(): Vec3 | null {
    if (!this.isLive()) return null;
    const ups = this.samples.map((s) => s.up).filter((u): u is Vec3 => u !== null);
    return ups.length === this.samples.length ? averageUp(ups) : null;
  }

  /** Average of the last half second of angles: the pose to store as "level". Null without a signal. */
  neutralPose(): { roll: number; pitch: number } | null {
    if (!this.isLive() || this.samples.length === 0) return null;
    const n = this.samples.length;
    const sum = this.samples.reduce((s, p) => ({ roll: s.roll + p.roll, pitch: s.pitch + p.pitch }), { roll: 0, pitch: 0 });
    return { roll: round1(sum.roll / n), pitch: round1(sum.pitch / n) };
  }

  /** Asks the firmware to measure the gyro bias again (the board must sit still for 2 s). */
  async rezeroGyro(): Promise<void> {
    await this.send('CAL\n');
  }

  read(): ControlState {
    const now = this.now();
    const dt = this.lastRead === 0 ? 0 : Math.min(0.1, (now - this.lastRead) / 1000);
    this.lastRead = now;
    this.emit(now);

    if (!this.isLive(now)) {
      this.roll = 0;
      this.pitch = 0;
      return NEUTRAL_CONTROL;
    }
    const m = this.options.mapping();
    const off = this.options.offsets();
    const rollTarget = mapTilt(this.rawRoll, off.roll, m);
    const pitchTarget = mapTilt(this.rawPitch, off.pitch, m) * (m.invertPitch ? -1 : 1);
    const k = 1 - Math.exp(-dt / TILT_SMOOTHING_S);
    this.roll += (rollTarget - this.roll) * k;
    this.pitch += (pitchTarget - this.pitch) * k;

    // The controller has no buttons: starting and resuming are done on screen (or with Enter).
    return { roll: this.roll, pitch: this.pitch, start: false };
  }

  // ---------- connection ----------

  private async open(port: WebSerialPort): Promise<boolean> {
    this.status = 'connecting';
    this.error = null;
    this.emit();
    try {
      await port.open({ baudRate: BAUD_RATE });
    } catch (e) {
      this.fail(describeError(e));
      return false;
    }
    // Release the ESP32's reset and boot lines, which some boards hold while the port opens.
    try {
      await port.setSignals?.({ dataTerminalReady: false, requestToSend: false });
    } catch {
      // Not every adapter supports it; the board still works.
    }
    const info = port.getInfo();
    if (info.usbVendorId !== undefined) writeLastPort(info);
    this.port = port;
    this.portName = port.label ?? usbChipName(info.usbVendorId, info.usbProductId);
    this.firmware = null;
    this.lines.reset();
    this.samples = [];
    this.lastPacketAt = 0;
    this.rate = 0;
    this.rateCount = 0;
    this.rateWindowStart = this.now();
    this.status = 'connected';
    this.autoReconnect = true;
    this.emit();
    this.loop = this.readLoop(port, ++this.generation);
    this.schedulePing(PING_TRIES);
    return true;
  }

  private async readLoop(port: WebSerialPort, gen: number): Promise<void> {
    const decoder = new TextDecoder();
    // A framing or overrun error ends one stream but the port gives a new one; a lost device gives none.
    while (port.readable && gen === this.generation) {
      const reader = port.readable.getReader();
      this.reader = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) this.onText(decoder.decode(value, { stream: true }));
        }
      } catch {
        // Non-fatal read error: try the next stream.
      } finally {
        reader.releaseLock();
        if (this.reader === reader) this.reader = null;
      }
    }
    if (gen === this.generation && this.port === port) {
      this.lost(this.kind === 'wifi' ? 'The Wi-Fi link to the controller dropped.' : 'The controller stopped responding.');
    }
  }

  private async close(): Promise<void> {
    const port = this.port;
    this.clearPing();
    if (!port) {
      if (this.status !== 'disconnected') {
        this.status = 'disconnected';
        this.emit();
      }
      return;
    }
    this.generation++;
    this.autoReconnect = false;
    try {
      await this.reader?.cancel();
    } catch {
      // Already gone.
    }
    await this.loop;
    try {
      await port.close();
    } catch {
      // Already closed or unplugged.
    }
    this.port = null;
    this.status = 'disconnected';
    this.emit();
  }

  private onPortGone = (e: Event) => {
    if (this.port && (e.target as unknown) === this.port) this.lost('Controller unplugged.');
  };

  private onPortPlugged = () => {
    if (this.autoReconnect && this.status !== 'connected' && this.status !== 'connecting') void this.reconnect();
  };

  /** The port went away without us closing it: keep autoReconnect so plugging it back in reconnects. */
  private lost(reason: string) {
    const port = this.port;
    this.clearPing();
    this.generation++;
    void this.reader?.cancel().catch(() => undefined);
    void port?.close().catch(() => undefined);
    this.port = null;
    this.status = 'disconnected';
    this.error = reason;
    this.emit();
  }

  private fail(message: string) {
    this.status = 'error';
    this.error = message;
    this.emit();
  }

  private async send(text: string): Promise<void> {
    const writer = this.port?.writable?.getWriter();
    if (!writer) return;
    try {
      await writer.write(new TextEncoder().encode(text));
    } catch {
      // The port is going away; the read loop reports it.
    } finally {
      writer.releaseLock();
    }
  }

  /** Asks for the firmware version until it answers (the board may still be calibrating after a reset). */
  private schedulePing(triesLeft: number) {
    this.clearPing();
    if (triesLeft <= 0) return;
    this.pingTimer = setTimeout(() => {
      if (this.status !== 'connected' || this.firmware) return;
      void this.send('PING\n');
      this.schedulePing(triesLeft - 1);
    }, PING_INTERVAL_MS / 2);
  }

  private clearPing() {
    if (this.pingTimer) clearTimeout(this.pingTimer);
    this.pingTimer = null;
  }

  // ---------- packets ----------

  private onText(text: string) {
    for (const line of this.lines.push(text)) {
      const packet = parseLine(line);
      if (!packet) continue;
      if (packet.type === 'pong') {
        this.firmware = packet.firmware;
        this.clearPing();
        this.emit();
        continue;
      }
      const now = this.now();
      const mount = packet.up ? (this.options.mount?.() ?? null) : null;
      const angles = mount && packet.up ? anglesFromUp(packet.up, mount) : packet;
      this.rawRoll = angles.roll;
      this.rawPitch = angles.pitch;
      this.rawUp = packet.up ?? null;
      this.lastPacketAt = now;
      this.samples.push({ roll: angles.roll, pitch: angles.pitch, up: this.rawUp });
      if (this.samples.length > NEUTRAL_SAMPLES) this.samples.shift();

      this.rateCount++;
      if (now - this.rateWindowStart >= 1000) {
        this.rate = Math.round((this.rateCount * 1000) / (now - this.rateWindowStart));
        this.rateCount = 0;
        this.rateWindowStart = now;
      }

      this.emit(now);
    }
  }

  private signal(now: number): Signal {
    if (this.status !== 'connected' || this.lastPacketAt === 0) return 'waiting';
    return now - this.lastPacketAt <= SIGNAL_LOST_MS ? 'live' : 'lost';
  }

  /** Tells the UI when something it shows has changed (not on every packet). */
  private emit(now = this.now()) {
    if (!this.options.onInfo) return;
    const info = { ...this.info, signal: this.signal(now) };
    const key = `${info.status}|${info.signal}|${info.port}|${info.firmware}|${info.packetsPerSecond}|${info.error}`;
    if (key === this.lastInfoKey) return;
    this.lastInfoKey = key;
    this.options.onInfo(info);
  }
}

const round1 = (v: number) => Math.round(v * 10) / 10;

function readLastPort(): WebSerialPortInfo | null {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(LAST_PORT_KEY);
    return raw ? (JSON.parse(raw) as WebSerialPortInfo) : null;
  } catch {
    return null;
  }
}

function writeLastPort(info: WebSerialPortInfo) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LAST_PORT_KEY, JSON.stringify(info));
  } catch {
    // Storage full or blocked: reconnect falls back to the first approved port.
  }
}
