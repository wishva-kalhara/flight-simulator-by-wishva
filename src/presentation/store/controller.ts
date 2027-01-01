import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SerialInfo } from '@/input/serial';

export interface Pose {
  roll: number;
  pitch: number;
}

interface ControllerStore {
  /** Connection state of the tilt controller, as the UI shows it. */
  info: SerialInfo;
  /** The pose saved as "level" (degrees). Null until the first calibration. Saved on this device. */
  offsets: Pose | null;
  setInfo: (info: SerialInfo) => void;
  setOffsets: (offsets: Pose) => void;
}

export const DISCONNECTED: SerialInfo = {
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
      setInfo: (info) => set({ info }),
      setOffsets: (offsets) => set({ offsets }),
    }),
    // Same key prefix as the other saved data, so everything the game stores sits together.
    { name: 'omni-flight:controller:v1', partialize: (s) => ({ offsets: s.offsets }) },
  ),
);

/** True while the controller is connected and packets are arriving. */
export const isLiveInfo = (info: SerialInfo): boolean => info.status === 'connected' && info.signal === 'live';
