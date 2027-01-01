import { afterEach, describe, expect, it, vi } from 'vitest';
import { TiltInput } from './tilt';
import { CONTROLLER_HOST, OPEN_TIMEOUT_MS, RETRY_MS, servedByController, WifiLink, type SocketLike } from './wifi';

/** A stand-in for the browser's WebSocket: the test opens, feeds and closes it. */
class FakeSocket implements SocketLike {
  onopen: ((e: Event) => void) | null = null;
  onclose: ((e: Event) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  sent: string[] = [];
  closed = false;
  constructor(public url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.onclose?.(new Event('close'));
  }
  accept() {
    this.onopen?.(new Event('open'));
  }
  say(line: string) {
    this.onmessage?.({ data: line });
  }
  /** The controller switched off or left the Wi-Fi. */
  drop() {
    this.close();
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

let input: TiltInput | null = null;
afterEach(() => {
  input?.dispose();
  input = null;
  vi.useRealTimers();
});

function setup(host = CONTROLLER_HOST) {
  const sockets: FakeSocket[] = [];
  let t = 1000;
  const link = new WifiLink(
    () => host,
    (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
  );
  input = new TiltInput({
    kind: 'wifi',
    serial: link,
    now: () => t,
    mapping: () => ({ deadZone: 3, maxTilt: 35, sensitivity: 1, invertPitch: false }),
    offsets: () => ({ roll: 0, pitch: 0 }),
  });
  return { input, link, sockets, last: () => sockets[sockets.length - 1], advance: (ms: number) => void (t += ms) };
}

describe('servedByController', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('is true only on the page the controller serves from its hotspot', () => {
    expect(servedByController()).toBe(false);
    vi.stubGlobal('location', { hostname: '192.168.4.1', protocol: 'http:' });
    expect(servedByController()).toBe(true);
    vi.stubGlobal('location', { hostname: 'localhost', protocol: 'http:' });
    expect(servedByController()).toBe(false);
  });
});

describe('Wi-Fi controller', () => {
  it('connects to ws://host:81 and reads the same $O lines as USB', async () => {
    const { input, last } = setup();
    expect(input.id).toBe('wifi');
    expect(input.supported).toBe(true);
    const done = input.connect();
    await flush();
    expect(last().url).toBe('ws://192.168.4.1:81/');
    last().accept();
    await done;
    expect(input.info.status).toBe('connected');
    expect(input.info.port).toBe('Wi-Fi · 192.168.4.1');

    last().say('$O,35.0,-17.5,2');
    await flush();
    expect(input.raw()).toEqual({ roll: 35, pitch: -17.5, buttons: 2 });
    expect(input.isLive()).toBe(true);
  });

  it('asks for the firmware version and re-zeroes the gyro over the socket', async () => {
    vi.useFakeTimers();
    const { input, last } = setup();
    const done = input.connect();
    await vi.advanceTimersByTimeAsync(0);
    last().accept();
    await done;
    await vi.advanceTimersByTimeAsync(600);
    expect(last().sent).toContain('PING\n');
    last().say('$PONG,0.2.0');
    await vi.advanceTimersByTimeAsync(0);
    expect(input.info.firmware).toBe('0.2.0');
    last().say('$O,0,0,0');
    await vi.advanceTimersByTimeAsync(0);
    await input.rezeroGyro();
    await vi.advanceTimersByTimeAsync(0);
    expect(last().sent).toContain('CAL\n');
  });

  it('says so when no controller answers', async () => {
    vi.useFakeTimers();
    const { input } = setup('192.168.1.99');
    const done = input.connect();
    await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS + 10);
    await done;
    expect(input.info.status).toBe('error');
    expect(input.info.error).toContain('No controller found at 192.168.1.99');
  });

  it('notices a dropped link and reconnects on its own when the controller is back', async () => {
    vi.useFakeTimers();
    const { input, sockets, last } = setup();
    const done = input.connect();
    await vi.advanceTimersByTimeAsync(0);
    last().accept();
    await done;
    last().say('$O,1,2,0');
    await vi.advanceTimersByTimeAsync(0);

    last().drop();
    await vi.advanceTimersByTimeAsync(0);
    expect(input.info.status).toBe('disconnected');
    expect(input.info.error).toBe('The Wi-Fi link to the controller dropped.');
    expect(input.autoReconnect).toBe(true);

    // The link tries again every few seconds; this time the controller answers.
    const before = sockets.length;
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(sockets.length).toBe(before + 1);
    last().accept();
    await vi.advanceTimersByTimeAsync(0);
    expect(input.info.status).toBe('connected');
  });

  it('switches between USB and Wi-Fi, closing the old link', async () => {
    const { input, last } = setup();
    const done = input.connect();
    await flush();
    last().accept();
    await done;
    const socket = last();
    await input.setLink('serial', null);
    expect(socket.closed).toBe(true);
    expect(input.id).toBe('serial');
    expect(input.supported).toBe(false);
    expect(input.info.status).toBe('disconnected');
  });
});
