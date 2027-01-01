'use client';

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, type Points } from 'three';
import type { Vec3 } from '@/game/math';
import { runtime } from './runtime';

const MAX = 320;
const PER_BURST = 56;
const LIFE = 0.9;
const HIDDEN_Y = -1e5;

const AMBER = new Color('#FFC94D');
const WHITE = new Color('#FFF6D8');
const ORANGE = new Color('#FF9A3C');

/** Sparks that fly out of a ring when you pass it (and out of the plane when it crashes). */
export function Bursts() {
  const points = useRef<Points>(null);
  const state = useMemo(() => {
    const positions = new Float32Array(MAX * 3).fill(HIDDEN_Y);
    const colors = new Float32Array(MAX * 3);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    return {
      geometry,
      positions,
      colors,
      velocity: new Float32Array(MAX * 3),
      base: new Float32Array(MAX * 3),
      life: new Float32Array(MAX),
      cursor: 0,
    };
  }, []);

  const spawn = (center: Vec3, normal: Vec3 | null, radius: number, color: Color, count: number) => {
    // Two directions across the ring's plane, to spread the sparks around its rim.
    const n = normal ?? { x: 0, y: 1, z: 0 };
    const ux = Math.abs(n.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    const a = normalize(cross(n, ux));
    const b = cross(n, a);
    for (let i = 0; i < count; i++) {
      const k = state.cursor;
      state.cursor = (state.cursor + 1) % MAX;
      const angle = Math.random() * Math.PI * 2;
      const dx = Math.cos(angle) * a.x + Math.sin(angle) * b.x;
      const dy = Math.cos(angle) * a.y + Math.sin(angle) * b.y;
      const dz = Math.cos(angle) * a.z + Math.sin(angle) * b.z;
      const speed = 8 + Math.random() * 14;
      state.positions[k * 3] = center.x + dx * radius;
      state.positions[k * 3 + 1] = center.y + dy * radius;
      state.positions[k * 3 + 2] = center.z + dz * radius;
      state.velocity[k * 3] = dx * speed + (Math.random() - 0.5) * 4;
      state.velocity[k * 3 + 1] = dy * speed + (Math.random() - 0.5) * 4;
      state.velocity[k * 3 + 2] = dz * speed + (Math.random() - 0.5) * 4;
      state.base[k * 3] = color.r;
      state.base[k * 3 + 1] = color.g;
      state.base[k * 3 + 2] = color.b;
      state.life[k] = LIFE * (0.7 + Math.random() * 0.3);
    }
  };

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    for (const e of runtime.events) {
      if (e.type === 'pass') spawn(e.ring.center, e.ring.normal, e.ring.radius, e.perfect ? WHITE : AMBER, PER_BURST);
      if (e.type === 'crash') spawn(runtime.session.plane.position, null, 1, ORANGE, PER_BURST);
    }
    const drag = Math.exp(-2.5 * dt);
    for (let k = 0; k < MAX; k++) {
      if (state.life[k] <= 0) continue;
      state.life[k] -= dt;
      const i = k * 3;
      if (state.life[k] <= 0) {
        state.positions[i + 1] = HIDDEN_Y;
        continue;
      }
      state.velocity[i] *= drag;
      state.velocity[i + 1] *= drag;
      state.velocity[i + 2] *= drag;
      state.positions[i] += state.velocity[i] * dt;
      state.positions[i + 1] += state.velocity[i + 1] * dt;
      state.positions[i + 2] += state.velocity[i + 2] * dt;
      // With additive blending, a darker colour is a more transparent spark.
      const fade = state.life[k] / LIFE;
      state.colors[i] = state.base[i] * fade;
      state.colors[i + 1] = state.base[i + 1] * fade;
      state.colors[i + 2] = state.base[i + 2] * fade;
    }
    state.geometry.attributes.position!.needsUpdate = true;
    state.geometry.attributes.color!.needsUpdate = true;
  });

  return (
    <points ref={points} geometry={state.geometry} frustumCulled={false}>
      <pointsMaterial
        size={0.7}
        vertexColors
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
        toneMapped={false}
      />
    </points>
  );
}

const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const normalize = (v: Vec3): Vec3 => {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};
