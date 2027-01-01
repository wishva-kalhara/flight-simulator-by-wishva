import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Mount } from '@/input/mount';
import type { TiltInfo } from '@/input/tilt';

export interface Pose {
  roll: number;
  pitch: number;
}

interface ControllerStore {
  /** Connection state of the tilt controller, as the UI shows it. */
  info: TiltInfo;
  /** The pose saved as "level" (degrees). Null until the first calibration. Saved on this device. */
  offsets: Pose | null;
  /**
   * How the sensor sits in the case (Connect screen → Set up axes), for firmware 0.6 and newer.
   * Null: the sensor lies flat with its X arrow to the front. Saved on this device.
   */
  mount: Mount | null;
  setInfo: (info: TiltInfo) => void;
  setOffsets: (offsets: Pose) => void;
  setMount: (mount: Mount | null) => void;
}

export const DISCONNECTED: TiltInfo = {
  status: 'disconnected',
  signal: 'waiting',
  port: null,
  firmware: null,
  packetsPerSecond: 0,
  error: null,
};

export const useController = create<ControllerStore>()(
  persist(
    (set) => ({
      info: DISCONNECTED,
      offsets: null,
      mount: null,
      setInfo: (info) => set({ info }),
      setOffsets: (offsets) => set({ offsets }),
      setMount: (mount) => set({ mount }),
    }),
    // Same key prefix as the other saved data, so everything the game stores sits together.
    { name: 'omni-flight:controller:v1', partialize: (s) => ({ offsets: s.offsets, mount: s.mount }) },
  ),
);

/** True while the controller is connected and packets are arriving. */
export const isLiveInfo = (info: TiltInfo): boolean => info.status === 'connected' && info.signal === 'live';
