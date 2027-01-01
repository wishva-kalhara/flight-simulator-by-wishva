import type { ControlState, InputSource, InputStatus } from './types';

/**
 * The input the game reads: the keyboard, or the tilt controller when it is chosen and streaming.
 * With the controller, the keyboard still works for Enter (start) and Space (boost),
 * so a player can always get through the menus.
 */
export function combineInputs(
  keyboard: InputSource,
  controller: InputSource & { isLive(): boolean },
  useController: () => boolean,
): InputSource {
  const active = () => useController() && controller.isLive();
  return {
    get id() {
      return active() ? controller.id : keyboard.id;
    },
    get status(): InputStatus {
      return active() ? controller.status : keyboard.status;
    },
    connect: () => keyboard.connect(),
    disconnect: () => keyboard.disconnect(),
    read(): ControlState {
      // Read both every frame so each keeps its own timing and button edges.
      const k = keyboard.read();
      const c = controller.read();
      if (!active()) return k;
      return { roll: c.roll, pitch: c.pitch, boost: c.boost || k.boost, start: c.start || k.start };
    },
  };
}
