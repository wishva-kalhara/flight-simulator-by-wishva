'use client';

import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Vector3 } from 'three';
import { distance } from '@/game/math';
import { nextRing } from '@/game/session';
import { useGame } from '@/presentation/store/game';
import { runtime } from './runtime';

const EDGE = 56;

/**
 * Moves the HUD's next-ring marker (a DOM element) over the next ring every frame.
 * When the ring is off screen, the marker sticks to the screen edge and points toward it.
 */
export function RingMarker() {
  const v = useMemo(() => new Vector3(), []);
  const toRing = useMemo(() => new Vector3(), []);
  const forward = useMemo(() => new Vector3(), []);

  useFrame(({ camera, size }) => {
    const el = runtime.marker;
    if (!el) return;
    const ring = nextRing(runtime.session);
    if (useGame.getState().phase !== 'playing' || !ring) {
      el.style.visibility = 'hidden';
      return;
    }

    v.set(ring.center.x, ring.center.y + ring.radius + 1.2, ring.center.z);
    camera.getWorldDirection(forward);
    const behind = toRing.copy(v).sub(camera.position).dot(forward) < 0;
    v.project(camera);
    let x = (v.x * 0.5 + 0.5) * size.width;
    let y = (-v.y * 0.5 + 0.5) * size.height;
    if (behind) {
      // A point behind the camera projects mirrored; flip it back and push it to the edge.
      x = size.width - x;
      y = size.height + EDGE;
    }
    const cx = size.width / 2;
    const cy = size.height / 2;
    const off = behind || x < EDGE || x > size.width - EDGE || y < EDGE + 60 || y > size.height - EDGE;
    let angle = 0;
    if (off) {
      angle = (Math.atan2(y - cy, x - cx) * 180) / Math.PI - 90;
      x = Math.min(size.width - EDGE, Math.max(EDGE, x));
      y = Math.min(size.height - EDGE, Math.max(EDGE + 60, y));
    }

    el.style.visibility = 'visible';
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    if (runtime.markerLabel) {
      runtime.markerLabel.textContent = `${Math.round(distance(runtime.session.plane.position, ring.center))} m`;
    }
    if (runtime.markerArrow) runtime.markerArrow.style.transform = `rotate(${angle.toFixed(0)}deg)`;
  });

  return null;
}
