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
const SHAKE = 1.6;
const CRASH_DISTANCE = 30;
const CRASH_HEIGHT = 11;
const SHAKE_SECONDS = 0.7;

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

    const crash = runtime.crash;
    if (crash) {
      // After a crash, pull back and up, level with the heading, to watch the explosion.
      const level = forwardFrom(p.heading, 0);
      const c = crash.position;
      desired.current.set(c.x - level.x * CRASH_DISTANCE, c.y + CRASH_HEIGHT, c.z - level.z * CRASH_DISTANCE);
      target.set(c.x, c.y + 3, c.z);
    }

    if (lastSession.current !== s) {
      // New run or new attract flight: jump straight behind the plane.
      lastSession.current = s;
      camera.position.copy(desired.current);
    } else {
      const k = 1 - Math.exp(-(crash ? 3 : 6) * Math.min(dt, 0.05));
      camera.position.lerp(desired.current, k);
    }
    camera.lookAt(target);

    // A crash shakes the camera, strongest at the moment of impact.
    if (crash && crash.age < SHAKE_SECONDS) {
      const k = (1 - crash.age / SHAKE_SECONDS) ** 2 * SHAKE;
      camera.position.x += (Math.random() - 0.5) * k;
      camera.position.y += (Math.random() - 0.5) * k;
      camera.rotation.z += (Math.random() - 0.5) * k * 0.04;
    }

    const fov = damp(camera.fov, isBoosting(p) ? BOOST_FOV : FOV, 4, Math.min(dt, 0.05));
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }, -1);

  return null;
}
