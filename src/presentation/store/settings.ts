import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { InputSourceId } from '@/input/types';
import { servedByController } from '@/input/wifi';

export type Quality = 'low' | 'medium' | 'high';

export interface Settings {
  inputSource: InputSourceId;
  /** Multiplies roll and pitch input, 0.5–2. */
  sensitivity: number;
  /** Controller only (Phase 2): tilt below this many degrees counts as 0. */
  deadZone: number;
  /** Controller only (Phase 2): tilt that gives full input, in degrees. */
  maxTilt: number;
  invertPitch: boolean;
  quality: Quality;
  /** 0–1 */
  volume: number;
}

export const DEFAULT_SETTINGS: Settings = {
  // On the page the controller serves, the player came to fly with it: no setup step.
  inputSource: servedByController() ? 'wifi' : 'keyboard',
  sensitivity: 1,
  deadZone: 3,
  maxTilt: 35,
  invertPitch: false,
  quality: 'medium',
  volume: 0.7,
};

interface SettingsStore extends Settings {
  set: (patch: Partial<Settings>) => void;
  reset: () => void;
}

/** Player settings, saved in localStorage ("Saved on this device"). */
export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      set: (patch) => set(patch),
      reset: () => set(DEFAULT_SETTINGS),
    }),
    // merge keeps new settings at their defaults for players who saved settings before they existed,
    // and drops wifiHost, which firmware 0.2 used before the controller had its own hotspot.
    {
      name: 'omni-flight:settings:v1',
      merge: (saved, current) => {
        const { wifiHost: _old, ...rest } = (saved ?? {}) as Partial<Settings> & { wifiHost?: string };
        return { ...current, ...rest };
      },
    },
  ),
);
