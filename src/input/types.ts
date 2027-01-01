/**
 * The normalized control state every input source produces once per frame (PRD §6.2).
 * The flight model reads only this, so the keyboard (Phase 1) and the ESP32 controller (Phase 2)
 * are interchangeable.
 */
export interface ControlState {
  /** -1 (full left) .. +1 (full right) */
  roll: number;
  /** -1 (nose down) .. +1 (nose up) */
  pitch: number;
  boost: boolean;
  /** Edge-triggered: true only on the frame the button was pressed. */
  start: boolean;
}

/** keyboard, the ESP32 controller over USB ('serial'), or the same controller over Wi-Fi. */
export type InputSourceId = 'keyboard' | 'serial' | 'wifi';

/** True for the sources that are the tilt controller. */
export const isTiltSource = (id: InputSourceId): id is 'serial' | 'wifi' => id !== 'keyboard';

export type InputStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface InputSource {
  id: InputSourceId;
  connect(): Promise<void>;
  disconnect(): void;
  /** Called once per frame. */
  read(): ControlState;
  status: InputStatus;
}

export const NEUTRAL_CONTROL: ControlState = { roll: 0, pitch: 0, boost: false, start: false };
