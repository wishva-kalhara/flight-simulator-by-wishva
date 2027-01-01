import type { WebSerial, WebSerialPort } from './tilt';

/**
 * The controller over Wi-Fi. The controller opens its own Wi-Fi hotspot and serves this game from it
 * (PRD §7.9). It runs a WebSocket server on port 81 and sends the same "$O,roll,pitch,buttons" lines
 * it sends over USB, one line per message. This file wraps that socket so it looks like a serial
 * port to TiltInput: a stream of bytes to read, and one to write to.
 */

export const WIFI_PORT = 81;
/** The controller's address on its own hotspot. It never changes. */
export const CONTROLLER_HOST = '192.168.4.1';
/** The start of the hotspot's name; the firmware adds 4 letters or digits of the board's own ID. */
export const HOTSPOT_NAME = 'Flight Controller';
/** How long to wait for the controller to answer before giving up on one try. */
export const OPEN_TIMEOUT_MS = 2500;
/** How often to try again while the controller is chosen but not connected. */
export const RETRY_MS = 3000;

/** Minimal WebSocket shape, so tests can pass a fake. */
export interface SocketLike {
  onopen: ((e: Event) => void) | null;
  onclose: ((e: Event) => void) | null;
  onerror: ((e: Event) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  send(data: string): void;
  close(): void;
}

export type SocketFactory = (url: string) => SocketLike;

const wifiError = (message: string): Error => {
  const e = new Error(message);
  e.name = 'WifiError';
  return e;
};

/** True when this page was loaded from the controller itself, over its hotspot. */
export function servedByController(): boolean {
  return typeof location !== 'undefined' && location.hostname === CONTROLLER_HOST;
}

/** A browser on an https page may not open ws:// links (mixed content). */
export function blockedByHttps(): boolean {
  return typeof location !== 'undefined' && location.protocol === 'https:';
}

/** One WebSocket connection, shaped like a Web Serial port. */
export class WifiPort implements WebSerialPort {
  readable: ReadableStream<Uint8Array> | null = null;
  writable: WritableStream<Uint8Array> | null = null;
  private socket: SocketLike | null = null;

  constructor(
    readonly host: string,
    private readonly makeSocket: SocketFactory,
  ) {}

  get label(): string {
    return `Wi-Fi · ${this.host}`;
  }

  getInfo() {
    return {};
  }

  open(): Promise<void> {
    if (blockedByHttps()) {
      return Promise.reject(
        wifiError('This page is on https, and browsers block the ws:// link the controller uses. Open the game over http, or use USB.'),
      );
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      let socket: SocketLike;
      try {
        socket = this.makeSocket(`ws://${this.host}:${WIFI_PORT}/`);
      } catch {
        reject(wifiError(`"${this.host}" is not a valid address.`));
        return;
      }
      this.socket = socket;
      const encoder = new TextEncoder();
      let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;

      const timer = setTimeout(() => giveUp(), OPEN_TIMEOUT_MS);
      const giveUp = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.onopen = socket.onclose = socket.onerror = socket.onmessage = null;
        try {
          socket.close();
        } catch {
          // Never opened.
        }
        this.socket = null;
        reject(
          wifiError(
            `No controller found at ${this.host}. Switch it on, and join its Wi-Fi "${HOTSPOT_NAME} …" on this device.`,
          ),
        );
      };

      socket.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.readable = new ReadableStream<Uint8Array>({
          start: (c) => {
            streamController = c;
          },
          cancel: () => this.close(),
        });
        this.writable = new WritableStream<Uint8Array>({
          write: (chunk) => {
            this.socket?.send(new TextDecoder().decode(chunk));
          },
        });
        resolve();
      };
      socket.onmessage = (e) => {
        if (typeof e.data !== 'string' || !streamController) return;
        // Each message is one line; make sure it ends like a serial line does.
        streamController.enqueue(encoder.encode(e.data.endsWith('\n') ? e.data : `${e.data}\n`));
      };
      socket.onerror = () => giveUp();
      socket.onclose = () => {
        if (!settled) return giveUp();
        // The link dropped: end the stream, and leave readable null so the read loop stops.
        this.readable = null;
        this.writable = null;
        this.socket = null;
        try {
          streamController?.close();
        } catch {
          // Already closed or cancelled.
        }
      };
    });
  }

  async close(): Promise<void> {
    const socket = this.socket;
    this.socket = null;
    this.readable = null;
    this.writable = null;
    try {
      socket?.close();
    } catch {
      // Already closed.
    }
  }
}

/**
 * The Wi-Fi "serial" for TiltInput. There is no port picker: requestPort() connects to the controller
 * at its hotspot address. While TiltInput listens for "connect", it fires one every few seconds, so a
 * controller that is switched on, or comes back into range, reconnects without a click.
 */
export class WifiLink extends EventTarget implements WebSerial {
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners = 0;

  constructor(
    private readonly host: () => string = () => CONTROLLER_HOST,
    private readonly makeSocket: SocketFactory = (url) => new WebSocket(url) as unknown as SocketLike,
  ) {
    super();
  }

  async requestPort(): Promise<WebSerialPort> {
    return new WifiPort(this.host(), this.makeSocket);
  }

  async getPorts(): Promise<WebSerialPort[]> {
    return [new WifiPort(this.host(), this.makeSocket)];
  }

  override addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
    super.addEventListener(type, listener, options);
    if (type === 'connect' && listener && ++this.listeners === 1) {
      this.timer = setInterval(() => this.dispatchEvent(new Event('connect')), RETRY_MS);
    }
  }

  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) {
    super.removeEventListener(type, listener, options);
    if (type === 'connect' && listener && this.listeners > 0 && --this.listeners === 0 && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
