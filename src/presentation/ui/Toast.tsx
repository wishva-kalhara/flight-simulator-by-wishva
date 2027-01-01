'use client';

import { useEffect, useState } from 'react';
import { useGame } from '@/presentation/store/game';

const SHOW_FOR_MS = 3200;

export function Toast() {
  const toast = useGame((s) => s.toast);
  const [visibleId, setVisibleId] = useState<number | null>(null);

  useEffect(() => {
    if (!toast) return;
    setVisibleId(toast.id);
    const t = window.setTimeout(() => setVisibleId(null), SHOW_FOR_MS);
    return () => window.clearTimeout(t);
  }, [toast]);

  if (!toast || visibleId !== toast.id) return null;
  return (
    <div key={toast.id} className="toast" role="status">
      {toast.text}
    </div>
  );
}
