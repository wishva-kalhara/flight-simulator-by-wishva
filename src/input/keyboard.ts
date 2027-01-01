import { approach, clamp } from '@/game/math';
import { NEUTRAL_CONTROL, type ControlState, type InputSource, type InputStatus } from './types';

/** Time for a held key to ramp an axis from 0 to full (PRD §4.2). */
export const KEY_RAMP_TIME = 0.15;

/**
 * Keys feel analog: holding a key moves the axis toward its target over KEY_RAMP_TIME,
 * and letting go eases it back to 0 the same way.
 */
export const smoothAxis = (current: number, target: number, dt: number, rampTime = KEY_RAMP_TIME): number =>
  approach(current, target, dt / rampTime);

const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const FORWARD = ['KeyW', 'ArrowUp'];
const BACK = ['KeyS', 'ArrowDown'];
const BOOST = ['Space'];
const START = ['Enter', 'NumpadEnter'];
/** Keys the game uses, so the page doesn't scroll when they are pressed. */
const GAME_KEYS = new Set([...LEFT, ...RIGHT, ...FORWARD, ...BACK, ...BOOST]);

export interface KeyboardOptions {
  /** false (default): S / ↓ pulls the nose up, like a flight stick. true: W / ↑ is nose up. */
  invertPitch: () => boolean;
  /** Multiplies roll and pitch input (Settings → sensitivity). */
  sensitivity: () => number;
}

export class KeyboardInput implements InputSource {
  readonly id = 'keyboard' as const;
  status: InputStatus = 'disconnected';

  private held = new Set<string>();
  private startPressed = false;
  private roll = 0;
  private pitch = 0;
  private lastRead = 0;

  constructor(private readonly options: KeyboardOptions) {}

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (START.includes(e.code) && !e.repeat) this.startPressed = true;
    this.held.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.held.delete(e.code);
  };

  /** Releases every key when the window loses focus, so a key can't get stuck down. */
  private onBlur = () => {
    this.held.clear();
  };

  async connect(): Promise<void> {
    if (this.status === 'connected') return;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.status = 'connected';
  }

  disconnect(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.held.clear();
    this.status = 'disconnected';
  }

  private any(codes: string[]) {
    return codes.some((c) => this.held.has(c));
  }

  read(): ControlState {
    if (this.status !== 'connected') return NEUTRAL_CONTROL;
    const now = performance.now();
    const dt = this.lastRead === 0 ? 0 : Math.min(0.1, (now - this.lastRead) / 1000);
    this.lastRead = now;

    const rollTarget = (this.any(RIGHT) ? 1 : 0) - (this.any(LEFT) ? 1 : 0);
    const back = this.any(BACK) ? 1 : 0;
    const forward = this.any(FORWARD) ? 1 : 0;
    const pitchTarget = this.options.invertPitch() ? forward - back : back - forward;

    this.roll = smoothAxis(this.roll, rollTarget, dt);
    this.pitch = smoothAxis(this.pitch, pitchTarget, dt);

    const k = this.options.sensitivity();
    const start = this.startPressed;
    this.startPressed = false;
    return {
      roll: clamp(this.roll * k, -1, 1),
      pitch: clamp(this.pitch * k, -1, 1),
      boost: this.any(BOOST),
      start,
    };
  }
}
