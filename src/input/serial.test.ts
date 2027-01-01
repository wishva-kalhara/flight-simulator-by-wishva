import { afterEach, describe, expect, it, vi } from 'vitest';
import { combineInputs } from './combined';
import { SIGNAL_LOST_MS, SerialInput, type WebSerial, type WebSerialPort } from './serial';
import { NEUTRAL_CONTROL, type InputSource } from './types';

/** A stand-in for a Web Serial port: the test pushes text in and reads what the game wrote. */
class FakePort implements WebSerialPort {
  readable: ReadableStream<Uint8Array> | null = null;
  writable: WritableStream<Uint8Array> | null = null;
  written: string[] = [];
  private controller: ReadableStreamDefaultController<Uint8Array> | null = null;

  async open() {
    this.readable = new ReadableStream({ start: (c) => void (this.controller = c) });
    this.writable = new WritableStream({ write: (chunk) => void this.written.push(new TextDecoder().decode(chunk)) });
  }
  async close() {
    this.readable = null;
    this.writable = null;
  }
  getInfo() {
    return { usbVendorId: 0x10c4, usbProductId: 0xea60 };
  }
  send(text: string) {
    this.controller?.enqueue(new TextEncoder().encode(text));
  }
  /** What unplugging does: the stream fails and the port has no readable any more. */
  unplug() {
    this.controller?.error(new DOMException('The device has been lost.', 'NetworkError'));
    this.readable = null;
  }
}

class FakeSerial extends EventTarget implements WebSerial {
  constructor(public port: FakePort) {
    super();
  }
  async requestPort() {
    return this.port;
  }
  async getPorts() {
    return [this.port];
  }
  fire(type: 'connect' | 'disconnect') {
    const e = new Event(type);
    Object.defineProperty(e, 'target', { value: this.port });
    this.dispatchEvent(e);
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

let current: SerialInput | null = null;
afterEach(() => {
  current?.dispose();
  current = null;
});

function setup(over: { invertPitch?: boolean; offsets?: { roll: number; pitch: number } } = {}) {
  let t = 1000;
  const port = new FakePort();
  const serial = new FakeSerial(port);
  const onHold = vi.fn();
  const onInfo = vi.fn();
  const input = new SerialInput({
    serial,
    now: () => t,
    mapping: () => ({ deadZone: 3, maxTilt: 35, sensitivity: 1, invertPitch: over.invertPitch ?? false }),
    offsets: () => over.offsets ?? { roll: 0, pitch: 0 },
    onHold,
    onInfo,
  });
  current = input;
  return {
    input,
    port,
    serial,
    onHold,
    onInfo,
    advance: (ms: number) => void (t += ms),
  };
}

/** Sends a packet and lets the read loop take it, then moves the clock on by one 60 Hz frame. */
async function packet(s: ReturnType<typeof setup>, line: string) {
  s.port.send(line + '\n');
  await flush();
  s.advance(16);
}

describe('SerialInput', () => {
  it('connects through the picker and reads packets', async () => {
    const s = setup();
    await s.input.connect();
    expect(s.input.status).toBe('connected');
    expect(s.input.info).toMatchObject({ port: 'CP210x', signal: 'waiting' });

    await packet(s, '$O,-12.5,4.0,0');
    expect(s.input.raw()).toEqual({ roll: -12.5, pitch: 4, buttons: 0 });
    expect(s.input.isLive()).toBe(true);

    await packet(s, '$PONG,0.1.0');
    expect(s.input.info.firmware).toBe('0.1.0');
  });

  it('opens the port only once when reconnect is called twice at the same time', async () => {
    const s = setup();
    const open = vi.spyOn(s.port, 'open');
    const [a, b] = await Promise.all([s.input.reconnect(), s.input.reconnect()]);
    expect(a).toBe(true);
    expect(b).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    expect(s.input.status).toBe('connected');
  });

  it('turns tilt into control, measured from the neutral pose', async () => {
    const s = setup({ offsets: { roll: 5, pitch: -2 } });
    await s.input.connect();
    s.input.read();
    for (let i = 0; i < 30; i++) {
      await packet(s, '$O,40.0,-37.0,0');
      s.input.read();
    }
    const c = s.input.read();
    expect(c.roll).toBeCloseTo(1, 2);
    expect(c.pitch).toBeCloseTo(-1, 2);
  });

  it('flips pitch when invert pitch is on', async () => {
    const s = setup({ invertPitch: true });
    await s.input.connect();
    s.input.read();
    for (let i = 0; i < 30; i++) {
      await packet(s, '$O,0,35.0,0');
      s.input.read();
    }
    expect(s.input.read().pitch).toBeCloseTo(-1, 2);
  });

  it('goes neutral when packets stop', async () => {
    const s = setup();
    await s.input.connect();
    await packet(s, '$O,30,0,2');
    expect(s.input.read().boost).toBe(true);
    s.advance(SIGNAL_LOST_MS + 50);
    expect(s.input.info.signal).toBe('lost');
    expect(s.input.read()).toEqual(NEUTRAL_CONTROL);
  });

  it('reports a Start tap once, and a 1 s hold as recalibrate', async () => {
    const s = setup();
    await s.input.connect();
    await packet(s, '$O,0,0,1');
    await packet(s, '$O,0,0,0');
    expect(s.input.read().start).toBe(true);
    expect(s.input.read().start).toBe(false);

    await packet(s, '$O,0,0,1');
    s.advance(1000);
    await packet(s, '$O,0,0,1');
    expect(s.onHold).toHaveBeenCalledTimes(1);
    await packet(s, '$O,0,0,0');
    expect(s.input.read().start).toBe(false);
  });

  it('averages recent samples for the neutral pose', async () => {
    const s = setup();
    await s.input.connect();
    await packet(s, '$O,2.0,-1.0,0');
    await packet(s, '$O,4.0,-3.0,0');
    expect(s.input.neutralPose()).toEqual({ roll: 3, pitch: -2 });
  });

  it('sends CAL to re-zero the gyro', async () => {
    const s = setup();
    await s.input.connect();
    await s.input.rezeroGyro();
    expect(s.port.written).toContain('CAL\n');
  });

  it('notices an unplug and reconnects when the port comes back', async () => {
    const s = setup();
    await s.input.connect();
    await packet(s, '$O,0,0,0');
    s.port.unplug();
    s.serial.fire('disconnect');
    await flush();
    expect(s.input.status).toBe('disconnected');
    expect(s.input.info.error).toBe('Controller unplugged.');
    expect(s.onInfo).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'disconnected' }));

    s.serial.fire('connect');
    await flush();
    expect(s.input.status).toBe('connected');
  });

  it('stays disconnected after the player disconnects on purpose', async () => {
    const s = setup();
    await s.input.connect();
    s.input.disconnect();
    await flush();
    expect(s.input.status).toBe('disconnected');
    s.serial.fire('connect');
    await flush();
    expect(s.input.status).toBe('disconnected');
  });

  it('says so when the browser has no Web Serial', async () => {
    const input = new SerialInput({ serial: null, mapping: () => ({ deadZone: 3, maxTilt: 35, sensitivity: 1, invertPitch: false }), offsets: () => ({ roll: 0, pitch: 0 }) });
    expect(input.supported).toBe(false);
    await input.connect();
    expect(input.status).toBe('error');
  });
});

describe('combineInputs', () => {
  const source = (id: 'keyboard' | 'serial', state: Partial<typeof NEUTRAL_CONTROL>, live = true) => ({
    id,
    status: 'connected' as const,
    connect: async () => undefined,
    disconnect: () => undefined,
    read: () => ({ ...NEUTRAL_CONTROL, ...state }),
    isLive: () => live,
  });

  it('uses the keyboard unless the controller is chosen and live', () => {
    const k = source('keyboard', { roll: -1 });
    const c = source('serial', { roll: 0.5 });
    expect(combineInputs(k, c, () => false).read().roll).toBe(-1);
    expect(combineInputs(k, source('serial', { roll: 0.5 }, false), () => true).read().roll).toBe(-1);
    const both: InputSource = combineInputs(k, c, () => true);
    expect(both.read().roll).toBe(0.5);
    expect(both.id).toBe('serial');
  });

  it('keeps Enter and Space working alongside the controller', () => {
    const k = source('keyboard', { start: true, boost: true });
    const c = source('serial', { pitch: 0.3 });
    expect(combineInputs(k, c, () => true).read()).toEqual({ roll: 0, pitch: 0.3, boost: true, start: true });
  });
});
