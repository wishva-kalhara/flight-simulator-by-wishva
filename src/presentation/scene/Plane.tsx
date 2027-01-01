'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group, Mesh } from 'three';
import { runtime } from './runtime';

const WHITE = '#F4F7FB';
const AMBER = '#FFB627';
const DARK = '#243447';

/** A small low-poly plane built from boxes and cones. Its nose points along -Z. */
export function Plane() {
  const group = useRef<Group>(null);
  const prop = useRef<Mesh>(null);

  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    // After a ground crash the plane is gone: the explosion takes its place.
    g.visible = runtime.crash === null;
    const p = runtime.session.plane;
    g.position.set(p.position.x, p.position.y, p.position.z);
    // Yaw, then pitch, then roll (see src/game/math.ts for the heading convention).
    g.rotation.set(p.pitch, -p.heading, -p.bank, 'YXZ');
    if (prop.current) prop.current.rotation.z += dt * 40;
  });

  return (
    <group ref={group}>
      {/* fuselage */}
      <mesh position={[0, 0, 0]}>
        <boxGeometry args={[1, 1, 4.6]} />
        <meshStandardMaterial color={WHITE} flatShading roughness={0.6} />
      </mesh>
      {/* nose */}
      <mesh position={[0, 0, -2.75]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.62, 0.9, 6]} />
        <meshStandardMaterial color={AMBER} flatShading />
      </mesh>
      {/* cockpit */}
      <mesh position={[0, 0.62, -0.6]}>
        <boxGeometry args={[0.7, 0.35, 1.2]} />
        <meshStandardMaterial color="#5ED3F3" flatShading roughness={0.2} metalness={0.2} />
      </mesh>
      {/* wings */}
      <mesh position={[0, -0.05, -0.4]}>
        <boxGeometry args={[7.2, 0.14, 1.3]} />
        <meshStandardMaterial color={WHITE} flatShading />
      </mesh>
      {/* wing tips */}
      <mesh position={[3.45, -0.05, -0.4]}>
        <boxGeometry args={[0.3, 0.16, 1.32]} />
        <meshStandardMaterial color={AMBER} flatShading />
      </mesh>
      <mesh position={[-3.45, -0.05, -0.4]}>
        <boxGeometry args={[0.3, 0.16, 1.32]} />
        <meshStandardMaterial color={AMBER} flatShading />
      </mesh>
      {/* tail plane and fin */}
      <mesh position={[0, 0.05, 2.1]}>
        <boxGeometry args={[2.6, 0.12, 0.8]} />
        <meshStandardMaterial color={WHITE} flatShading />
      </mesh>
      <mesh position={[0, 0.75, 2.05]}>
        <boxGeometry args={[0.12, 1.3, 0.9]} />
        <meshStandardMaterial color={AMBER} flatShading />
      </mesh>
      {/* propeller */}
      <mesh ref={prop} position={[0, 0, -3.25]}>
        <boxGeometry args={[2.2, 0.16, 0.06]} />
        <meshStandardMaterial color={DARK} />
      </mesh>
    </group>
  );
}
