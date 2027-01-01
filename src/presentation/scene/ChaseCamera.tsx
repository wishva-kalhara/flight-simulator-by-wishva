'use client';

import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { PerspectiveCamera, Vector3 } from 'three';
import { isBoosting } from '@/game/flight';
import { damp, forwardFrom } from '@/game/math';
import { runtime } from './runtime';

const DISTANCE = 15;
const HEIGHT = 4.5;
const LOOK_AHEAD = 24;
const FOV = 65;
const BOOST_FOV = 75;

/** Follows the plane from behind and a little above, with some lag so turns feel smooth. */
export function ChaseCamera() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const desired = useRef(new Vector3());
  const look = useRef(new Vector3());
  const lastSession = useRef<unknown>(null);

  useFrame((_, dt) => {
    const s = runtime.session;
    const p = s.plane;
    // The camera looks along the heading, with only half the plane's pitch, so climbs stay readable.
    const f = forwardFrom(p.heading, p.pitch * 0.5);
    desired.current.set(p.position.x - f.x * DISTANCE, p.position.y - f.y * DISTANCE + HEIGHT, p.position.z - f.z * DISTANCE);
    const ahead = forwardFrom(p.heading, p.pitch);
    const target = look.current.set(
      p.position.x + ahead.x * LOOK_AHEAD,
      p.position.y + ahead.y * LOOK_AHEAD + 1.5,
      p.position.z + ahead.z * LOOK_AHEAD,
    );

    if (lastSession.current !== s) {
      // New run or new attract flight: jump straight behind the plane.
      lastSession.current = s;
      camera.position.copy(desired.current);
    } else {
      const k = 1 - Math.exp(-6 * Math.min(dt, 0.05));
      camera.position.lerp(desired.current, k);
    }
    camera.lookAt(target);

    const fov = damp(camera.fov, isBoosting(p) ? BOOST_FOV : FOV, 4, Math.min(dt, 0.05));
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }, -1);

  return null;
}
