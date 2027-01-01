import { createSession, type GameEvent, type GameSession } from '@/game/session';
import type { TiltInput } from '@/input/tilt';
import type { InputSource } from '@/input/types';
import type { Vec3 } from '@/game/math';

/**
 * Mutable state shared by the render loop and the 3D components. It changes every frame,
 * so it lives outside React: components read it inside useFrame instead of re-rendering.
 */
export const runtime: {
  session: GameSession;
  input: InputSource | null;
  /** The ESP32 tilt controller (Phase 2), also read through `input` when it is the chosen source. */
  controller: TiltInput | null;
  /** Events from the latest step, for effects (ring bursts, sounds). */
  events: GameEvent[];
  /** Set while a ground crash plays out: where it happened and how long ago (seconds). */
  crash: { position: Vec3; age: number } | null;
  /** The HUD's next-ring marker; the render loop moves it directly. */
  marker: HTMLDivElement | null;
  markerLabel: HTMLSpanElement | null;
  markerArrow: SVGSVGElement | null;
} = {
  session: createSession(1),
  input: null,
  controller: null,
  events: [],
  crash: null,
  marker: null,
  markerLabel: null,
  markerArrow: null,
};

/** How long the explosion plays before the Results panel opens. */
export const CRASH_SECONDS = 1.8;

export const newSeed = (): number => Math.floor(Math.random() * 2 ** 31);
