import { DEFAULT_MOUNT, mountFromPoses, relevel, type Vec3 } from '@/input/mount';
import { TiltInput, webSerial, type LinkKind, type WebSerial } from '@/input/tilt';
import { isTiltSource } from '@/input/types';
import { WifiLink } from '@/input/wifi';
import { runtime } from '@/presentation/scene/runtime';
import { isLiveInfo, useController } from '@/presentation/store/controller';
import { useGame } from '@/presentation/store/game';
import { useSettings } from '@/presentation/store/settings';

/** The link for USB or Wi-Fi. Made once each, so switching back and forth keeps the same objects. */
let wifiLink: WifiLink | null = null;
function linkFor(kind: LinkKind): WebSerial | null {
  if (kind === 'serial') return webSerial();
  wifiLink ??= new WifiLink();
  return wifiLink;
}

/** USB unless the player chose Wi-Fi. */
const kindOf = (source: string): LinkKind => (source === 'wifi' ? 'wifi' : 'serial');

/** Creates the tilt controller input and keeps the stores in step with it. Call once, on the client. */
export function createController(): TiltInput {
  const startKind = kindOf(useSettings.getState().inputSource);
  const controller = new TiltInput({
    kind: startKind,
    serial: linkFor(startKind),
    mapping: () => {
      const s = useSettings.getState();
      return { deadZone: s.deadZone, maxTilt: s.maxTilt, sensitivity: s.sensitivity, invertPitch: s.invertPitch };
    },
    offsets: () => useController.getState().offsets ?? { roll: 0, pitch: 0 },
    mount: () => useController.getState().mount,
    onInfo: (info) => {
      useController.getState().setInfo(info);
      syncControllerLost();
    },
  });
  controller.autoReconnect = isTiltSource(useSettings.getState().inputSource);
  // Choosing the controller in Settings, or going back to the keyboard, changes what the run needs.
  const unsubscribe = useSettings.subscribe((s, prev) => {
    if (s.inputSource !== prev.inputSource) {
      if (isTiltSource(s.inputSource)) {
        const kind = kindOf(s.inputSource);
        if (kind !== controller.id) {
          // USB and Wi-Fi are one controller at a time: close one link, then look for the other.
          void controller.setLink(kind, linkFor(kind)).then(() => {
            controller.autoReconnect = true;
            void controller.reconnect();
          });
        }
      }
      syncControllerLost();
    }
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
  const wantsController = isTiltSource(useSettings.getState().inputSource);
  const lost = wantsController && !isLiveInfo(useController.getState().info);
  if (useGame.getState().controllerLost !== lost) useGame.getState().setControllerLost(lost);
}

/** Saves the controller's current pose as level. Returns false (with a message) when it has no signal. */
export function recalibrate(): boolean {
  const g = useGame.getState();
  const pose = runtime.controller?.neutralPose() ?? null;
  if (!pose) {
    g.showToast(
      isTiltSource(useSettings.getState().inputSource)
        ? 'The controller is not sending data. Connect it first.'
        : 'The keyboard needs no calibration. Recalibrate is for the tilt controller.',
    );
    return false;
  }
  const store = useController.getState();
  // Firmware 0.6 and newer: level the mount itself, so big tilts stay right for any mounting.
  const up = runtime.controller?.steadyUp() ?? null;
  const mount = up ? relevel(store.mount ?? DEFAULT_MOUNT, up) : null;
  if (mount) {
    store.setMount(mount);
    store.setOffsets({ roll: 0, pitch: 0 });
  } else {
    store.setOffsets(pose);
  }
  g.showToast('Calibrated. This pose is now level.');
  return true;
}

/**
 * Set up axes, step 2: saves the mount from the level pose (step 1) and the nose-down pose.
 * Returns false when the nose was not tipped far enough to tell where the front is.
 */
export function saveAxes(level: Vec3, noseDown: Vec3): boolean {
  const mount = mountFromPoses(level, noseDown);
  if (!mount) return false;
  const store = useController.getState();
  store.setMount(mount);
  store.setOffsets({ roll: 0, pitch: 0 });
  useGame.getState().showToast('Axes saved. Tilt the controller to check the preview.');
  return true;
}

/** Forgets the axes: back to a flat sensor with its X arrow to the front. Calibrate again after. */
export function resetAxes(): void {
  useController.getState().setMount(null);
  useController.setState({ offsets: null });
}

/**
 * Picks how the controller talks to the game, from the Connect screen: USB cable or Wi-Fi.
 * When the controller is already the chosen input, this changes the input too (the subscription
 * above then switches the link); otherwise it only switches the link, ready for "Fly with controller".
 */
export function chooseLink(kind: LinkKind): void {
  const c = runtime.controller;
  if (!c || c.id === kind) return;
  if (isTiltSource(useSettings.getState().inputSource)) {
    useSettings.getState().set({ inputSource: kind });
    return;
  }
  void c.setLink(kind, linkFor(kind)).then(() => {
    c.autoReconnect = kind === 'wifi';
    void c.reconnect();
  });
}

/** Switches flying back to the keyboard (from the disconnect message or the Connect screen). */
export function switchToKeyboard(): void {
  useSettings.getState().set({ inputSource: 'keyboard' });
  if (runtime.controller) runtime.controller.autoReconnect = false;
  syncControllerLost();
}
