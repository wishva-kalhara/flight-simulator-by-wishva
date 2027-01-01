'use client';

import { isLiveInfo, useController } from '@/presentation/store/controller';
import { useSettings } from '@/presentation/store/settings';

/** Which input flies the plane, and whether the controller is sending data. */
export function useInputBadge(): { label: string; dot: string } {
  const source = useSettings((s) => s.inputSource);
  const info = useController((s) => s.info);
  if (source !== 'serial') return { label: 'Keyboard', dot: 'dot-cyan' };
  if (isLiveInfo(info)) return { label: 'Controller', dot: 'dot-green' };
  if (info.status === 'connecting' || (info.status === 'connected' && info.signal === 'waiting')) {
    return { label: 'Controller · connecting', dot: 'dot-cyan' };
  }
  return { label: 'Controller · no signal', dot: 'dot-red' };
}
