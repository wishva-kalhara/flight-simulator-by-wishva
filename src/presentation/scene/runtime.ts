import { createSession, type GameEvent, type GameSession } from '@/game/session';
import type { SerialInput } from '@/input/serial';
import type { InputSource } from '@/input/types';

/**
 * Mutable state shared by the render loop and the 3D components. It changes every frame,
 * so it lives outside React: components read it inside useFrame instead of re-rendering.
 */
export const runtime: {
  session: GameSession;
  input: InputSource | null;
  /** The ESP32 tilt controller (Phase 2), also read through `input` when it is the chosen source. */
  controller: SerialInput | null;
  /** Events from the latest step, for effects (ring bursts, sounds). */
  events: GameEvent[];
  /** The HUD's next-ring marker; the render loop moves it directly. */
  marker: HTMLDivElement | null;
  markerLabel: HTMLSpanElement | null;
  markerArrow: SVGSVGElement | null;
} = {
  session: createSession(1),
  input: null,
  controller: null,
  events: [],
  marker: null,
  markerLabel: null,
  markerArrow: null,
};

export const newSeed = (): number => Math.floor(Math.random() * 2 ** 31);
