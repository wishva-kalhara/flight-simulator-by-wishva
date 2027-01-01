import { SerialInput } from '@/input/serial';
import { runtime } from '@/presentation/scene/runtime';
import { isLiveInfo, useController } from '@/presentation/store/controller';
import { useGame } from '@/presentation/store/game';
import { useSettings } from '@/presentation/store/settings';

/** Creates the tilt controller input and keeps the stores in step with it. Call once, on the client. */
export function createController(): SerialInput {
  const controller = new SerialInput({
    mapping: () => {
      const s = useSettings.getState();
      return { deadZone: s.deadZone, maxTilt: s.maxTilt, sensitivity: s.sensitivity, invertPitch: s.invertPitch };
    },
    offsets: () => useController.getState().offsets ?? { roll: 0, pitch: 0 },
    onInfo: (info) => {
      useController.getState().setInfo(info);
      syncControllerLost();
    },
    onHold: () => recalibrate(),
  });
  controller.autoReconnect = useSettings.getState().inputSource === 'serial';
  // Choosing the controller in Settings, or going back to the keyboard, changes what the run needs.
  const unsubscribe = useSettings.subscribe((s, prev) => {
    if (s.inputSource !== prev.inputSource) syncControllerLost();
  });
  const dispose = controller.dispose.bind(controller);
  controller.dispose = () => {
    unsubscribe();
    dispose();
  };
  syncControllerLost();
  return controller;
}

/**
 * The game needs the controller when it is the chosen input; without a signal the run pauses
 * (PRD §7.8) and cannot resume until it is back or the player switches to the keyboard.
 */
export function syncControllerLost(): void {
  const wantsController = useSettings.getState().inputSource === 'serial';
  const lost = wantsController && !isLiveInfo(useController.getState().info);
  if (useGame.getState().controllerLost !== lost) useGame.getState().setControllerLost(lost);
}

/** Saves the controller's current pose as level. Returns false (with a message) when it has no signal. */
export function recalibrate(): boolean {
  const g = useGame.getState();
  const pose = runtime.controller?.neutralPose() ?? null;
  if (!pose) {
    g.showToast(
      useSettings.getState().inputSource === 'serial'
        ? 'The controller is not sending data. Connect it first.'
        : 'The keyboard needs no calibration. Recalibrate is for the tilt controller.',
    );
    return false;
  }
  useController.getState().setOffsets(pose);
  g.showToast('Calibrated. This pose is now level.');
  return true;
}

/** Switches flying back to the keyboard (from the disconnect message or the Connect screen). */
export function switchToKeyboard(): void {
  useSettings.getState().set({ inputSource: 'keyboard' });
  if (runtime.controller) runtime.controller.autoReconnect = false;
  syncControllerLost();
}
