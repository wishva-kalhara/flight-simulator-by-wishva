'use client';

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Color, MeshStandardMaterial, TorusGeometry, Vector3, type Mesh } from 'three';
import { RINGS } from '@/game/config';
import { nextRing } from '@/game/session';
import { runtime } from './runtime';

/** More than RINGS.ahead, so passed rings can fade out while new ones appear. */
const POOL = 12;
const PASS_FADE = 0.6;
const MISS_FADE = 1.0;
const Z_AXIS = new Vector3(0, 0, 1);

const NEXT = new Color('#FFB627');
const LATER = new Color('#FFC94D');
const PASSED = new Color('#3DDC84');
const MISSED = new Color('#FF6B6B');

/**
 * Draws the session's rings from a fixed pool of meshes. The next ring glows brightest and
 * shows a faint inner circle for the "perfect" zone; passed rings flash green and grow, missed
 * rings turn red and fade.
 */
export function Rings() {
  const meshes = useRef<(Mesh | null)[]>([]);
  const perfect = useRef<Mesh>(null);
  const geometry = useMemo(() => new TorusGeometry(1, 0.085, 10, 64), []);
  const materials = useMemo(
    () =>
      Array.from(
        { length: POOL },
        () => new MeshStandardMaterial({ color: NEXT, emissive: NEXT, transparent: true, toneMapped: false }),
      ),
    [],
  );
  const normal = useMemo(() => new Vector3(), []);

  useFrame(() => {
    const s = runtime.session;
    const next = nextRing(s);
    let slot = 0;
    let pendingIndex = 0;

    for (const ring of s.rings) {
      if (slot >= POOL) break;
      const mesh = meshes.current[slot];
      const mat = materials[slot];
      slot++;
      if (!mesh) continue;

      let scale = ring.radius;
      if (ring.status === 'pending') {
        const isNext = ring === next;
        mat.color.copy(isNext ? NEXT : LATER);
        mat.emissive.copy(isNext ? NEXT : LATER);
        mat.emissiveIntensity = isNext ? 2.4 : 0.7;
        mat.opacity = isNext ? 1 : Math.max(0.35, 0.85 - pendingIndex * 0.1);
        pendingIndex++;
      } else {
        const age = s.time - ring.judgedAt;
        const passed = ring.status === 'passed';
        const t = age / (passed ? PASS_FADE : MISS_FADE);
        if (t >= 1) {
          mesh.visible = false;
          continue;
        }
        const c = passed ? PASSED : MISSED;
        mat.color.copy(c);
        mat.emissive.copy(c);
        mat.emissiveIntensity = passed ? 3 * (1 - t) + 0.5 : 1.2;
        mat.opacity = 1 - t;
        if (passed) scale *= 1 + 0.5 * t;
      }

      mesh.visible = true;
      mesh.position.set(ring.center.x, ring.center.y, ring.center.z);
      mesh.quaternion.setFromUnitVectors(Z_AXIS, normal.set(ring.normal.x, ring.normal.y, ring.normal.z));
      mesh.scale.setScalar(scale);
    }
    for (; slot < POOL; slot++) {
      const mesh = meshes.current[slot];
      if (mesh) mesh.visible = false;
    }

    const p = perfect.current;
    if (p) {
      p.visible = !!next;
      if (next) {
        p.position.set(next.center.x, next.center.y, next.center.z);
        p.quaternion.setFromUnitVectors(Z_AXIS, normal.set(next.normal.x, next.normal.y, next.normal.z));
        p.scale.setScalar(next.radius * RINGS.perfectFraction);
      }
    }
  });

  return (
    <group>
      {materials.map((m, i) => (
        <mesh
          key={i}
          ref={(el) => {
            meshes.current[i] = el;
          }}
          geometry={geometry}
          material={m}
          visible={false}
        />
      ))}
      <mesh ref={perfect} visible={false}>
        <torusGeometry args={[1, 0.05, 6, 40]} />
        <meshBasicMaterial color="#5ED3F3" transparent opacity={0.55} toneMapped={false} />
      </mesh>
    </group>
  );
}
