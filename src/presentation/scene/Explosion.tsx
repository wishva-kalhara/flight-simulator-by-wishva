'use client';

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Color, DoubleSide, type Group, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial, type PointLight } from 'three';
import { groundHeightAt } from '@/game/terrain';
import { runtime } from './runtime';

const FIRE = 12;
const SMOKE = 9;
const DEBRIS = 16;
const GRAVITY = 30;

// Colours above 1 glow through the bloom pass (its threshold is 1).
const CORE = new Color(2.6, 2.2, 1.4);
const FLAME = new Color(2.2, 0.95, 0.25);
const EMBER = new Color(1.1, 0.28, 0.08);
const DEBRIS_COLORS = ['#F4F7FB', '#FFB627', '#243447'];

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
/** 0 before `start`, rising to 1 at `end`. */
const span = (t: number, start: number, end: number) => clamp01((t - start) / (end - start));

interface Piece {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spinX: number;
  spinY: number;
  size: number;
}

/**
 * The ground-crash explosion: a flash, a fireball, a shockwave along the ground,
 * pieces of the plane flying off and smoke rising. It plays while runtime.crash is set.
 */
export function Explosion() {
  const group = useRef<Group>(null);
  const flames = useRef<Mesh[]>([]);
  const wave = useRef<Mesh>(null);
  const light = useRef<PointLight>(null);
  const smoke = useRef<Mesh[]>([]);
  const debris = useRef<Mesh[]>([]);
  const current = useRef<unknown>(null);
  const state = useMemo(
    () => ({
      ground: 0,
      flames: Array.from({ length: FIRE }, () => ({ x: 0, y: 0, z: 0, delay: 0, life: 1, size: 1 })),
      smoke: Array.from({ length: SMOKE }, () => ({ x: 0, z: 0, rise: 0, delay: 0, size: 0 })),
      pieces: Array.from({ length: DEBRIS }, (): Piece => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spinX: 0, spinY: 0, size: 1 })),
    }),
    [],
  );

  useFrame((_, rawDt) => {
    const g = group.current;
    const crash = runtime.crash;
    if (!g) return;
    g.visible = crash !== null;
    if (!crash) {
      current.current = null;
      return;
    }
    const dt = Math.min(rawDt, 0.05);
    const { x, y, z } = crash.position;

    if (current.current !== crash) {
      // A new crash: scatter the smoke and the pieces afresh.
      current.current = crash;
      g.position.set(x, y, z);
      state.ground = groundHeightAt(x, z) - y;
      state.flames.forEach((f, i) => {
        // The first puffs are the hot core, the later ones spread wider and start a little later.
        const spread = i < 3 ? 1 : 3.2;
        f.x = (Math.random() - 0.5) * 2 * spread;
        f.y = Math.random() * spread;
        f.z = (Math.random() - 0.5) * 2 * spread;
        f.delay = i < 3 ? 0 : Math.random() * 0.18;
        f.life = 0.55 + Math.random() * 0.5;
        f.size = i < 3 ? 1.6 + Math.random() : 1.2 + Math.random() * 1.8;
      });
      state.smoke.forEach((s) => {
        s.x = (Math.random() - 0.5) * 6;
        s.z = (Math.random() - 0.5) * 6;
        s.rise = 5 + Math.random() * 6;
        s.delay = 0.1 + Math.random() * 0.35;
        s.size = 2.5 + Math.random() * 2.5;
      });
      state.pieces.forEach((p) => {
        const angle = Math.random() * Math.PI * 2;
        const out = 8 + Math.random() * 14;
        p.x = 0;
        p.y = 0.5;
        p.z = 0;
        p.vx = Math.cos(angle) * out;
        p.vz = Math.sin(angle) * out;
        p.vy = 10 + Math.random() * 16;
        p.spinX = (Math.random() - 0.5) * 20;
        p.spinY = (Math.random() - 0.5) * 20;
        p.size = 0.35 + Math.random() * 0.6;
      });
    }
    const t = crash.age;

    // Fireball: a cluster of fire puffs that swell fast, drift up and burn out.
    flames.current.forEach((m, i) => {
      const f = state.flames[i]!;
      const age = t - f.delay;
      const k = age / f.life;
      m.visible = age > 0 && k < 1;
      if (!m.visible) return;
      m.scale.setScalar(Math.max(0.001, f.size * (0.4 + 1.1 * easeOut(age / 0.3))));
      m.position.set(f.x * (1 + k), 1 + f.y + k * 4, f.z * (1 + k));
      m.rotation.set(t * 2 + i, t * 3 + i, 0);
      (m.material as MeshBasicMaterial).opacity = 1 - span(k, 0.35, 1);
    });

    // Shockwave along the ground.
    if (wave.current) {
      const w = easeOut(t / 0.7);
      wave.current.position.y = state.ground + 0.15;
      wave.current.scale.setScalar(1 + w * 22);
      (wave.current.material as MeshBasicMaterial).opacity = 0.8 * (1 - span(t, 0.05, 0.7));
    }

    // The flash lights up the ground and the camera side of nearby hills.
    if (light.current) light.current.intensity = 900 * (1 - span(t, 0, 0.6)) ** 2;

    // Smoke puffs rise, swell and thin out.
    smoke.current.forEach((m, i) => {
      const s = state.smoke[i]!;
      const k = span(t, s.delay, s.delay + 1.5);
      m.visible = t > s.delay;
      m.position.set(s.x * (1 + k), 2 + s.rise * easeOut(k), s.z * (1 + k));
      m.scale.setScalar(s.size * (0.4 + k * 1.2));
      (m.material as MeshStandardMaterial).opacity = 0.7 * Math.sin(Math.PI * Math.min(1, k * 1.15));
    });

    // Pieces of the plane fly off, tumble and drop to the ground.
    debris.current.forEach((m, i) => {
      const p = state.pieces[i]!;
      if (p.y > state.ground + p.size * 0.5) {
        p.vy -= GRAVITY * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        m.rotation.x += p.spinX * dt;
        m.rotation.y += p.spinY * dt;
      } else {
        p.y = state.ground + p.size * 0.5;
      }
      m.position.set(p.x, p.y, p.z);
      m.scale.setScalar(p.size);
    });
  });

  return (
    <group ref={group} visible={false}>
      <pointLight ref={light} color="#FF9A3C" intensity={0} distance={90} decay={2} position={[0, 4, 0]} />
      {state.flames.map((_, i) => (
        <mesh
          key={i}
          ref={(m) => {
            if (m) flames.current[i] = m;
          }}
          renderOrder={i < 3 ? 2 : 1}
        >
          <icosahedronGeometry args={[1, 0]} />
          <meshBasicMaterial color={i < 3 ? CORE : i < 8 ? FLAME : EMBER} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
      <mesh ref={wave} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.8, 1, 48]} />
        <meshBasicMaterial color={FLAME} transparent depthWrite={false} side={DoubleSide} toneMapped={false} />
      </mesh>
      {state.smoke.map((_, i) => (
        <mesh
          key={i}
          ref={(m) => {
            if (m) smoke.current[i] = m;
          }}
        >
          <icosahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color="#3B4350" flatShading transparent depthWrite={false} roughness={1} />
        </mesh>
      ))}
      {state.pieces.map((_, i) => (
        <mesh
          key={i}
          ref={(m) => {
            if (m) debris.current[i] = m;
          }}
        >
          <boxGeometry args={[1, 0.3, 0.8]} />
          <meshStandardMaterial color={DEBRIS_COLORS[i % DEBRIS_COLORS.length]} flatShading />
        </mesh>
      ))}
    </group>
  );
}
