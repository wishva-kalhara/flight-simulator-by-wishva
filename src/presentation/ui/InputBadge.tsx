'use client';

import { isLiveInfo, useController } from '@/presentation/store/controller';
import { isTiltSource } from '@/input/types';
import { useSettings } from '@/presentation/store/settings';

/** Which input flies the plane, and whether the controller is sending data. */
export function useInputBadge(): { label: string; dot: string } {
  const source = useSettings((s) => s.inputSource);
  const info = useController((s) => s.info);
  if (!isTiltSource(source)) return { label: 'Keyboard', dot: 'dot-cyan' };
  const name = source === 'wifi' ? 'Controller · Wi-Fi' : 'Controller';
  if (isLiveInfo(info)) return { label: name, dot: 'dot-green' };
  if (info.status === 'connecting' || (info.status === 'connected' && info.signal === 'waiting')) {
    return { label: `${name} · connecting`, dot: 'dot-cyan' };
  }
  return { label: `${name} · no signal`, dot: 'dot-red' };
}
