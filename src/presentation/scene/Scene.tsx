'use client';

import { useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { useSettings, type Quality } from '@/presentation/store/settings';
import { Bursts } from './Bursts';
import { ChaseCamera } from './ChaseCamera';
import { Explosion } from './Explosion';
import { GameLoop } from './GameLoop';
import { Plane } from './Plane';
import { RingMarker } from './RingMarker';
import { Rings } from './Rings';
import { HORIZON, World } from './World';

/** The sharpest pixel ratio each quality allows. */
const MAX_DPR: Record<Quality, number> = { low: 1, medium: 1.5, high: 2 };
/**
 * The most pixels each quality draws per frame, in millions. A phone's screen is small, so it gets its
 * full sharpness; a laptop or monitor has 2-8x the pixels, so its view is drawn smaller and stretched
 * (the GPU cost grows with every pixel, and bloom doubles it).
 */
const PIXEL_BUDGET: Record<Quality, number> = { low: 0.6, medium: 1.2, high: 2.4 };
const MIN_DPR = 0.5;

/** The pixel ratio that keeps this window inside the quality's pixel budget. */
export function budgetDpr(quality: Quality, width: number, height: number, deviceDpr: number): number {
  const fit = Math.sqrt((PIXEL_BUDGET[quality] * 1e6) / Math.max(1, width * height));
  return Math.max(MIN_DPR, Math.min(deviceDpr, MAX_DPR[quality], fit));
}

function useBudgetDpr(quality: Quality): number {
  const [dpr, setDpr] = useState(1);
  useEffect(() => {
    const update = () => setDpr(budgetDpr(quality, innerWidth, innerHeight, devicePixelRatio || 1));
    update();
    addEventListener('resize', update);
    return () => removeEventListener('resize', update);
  }, [quality]);
  return dpr;
}

/** The 3D view. Quality changes the pixel budget, antialiasing, bloom and the number of trees. */
export default function Scene() {
  const quality = useSettings((s) => s.quality);
  const budget = useBudgetDpr(quality);
  // Drops further, in steps, if the frame rate still falls (a weak laptop GPU); recovers when it can.
  const [scale, setScale] = useState(1);
  const dpr = Math.max(MIN_DPR, budget * scale);
  return (
    <Canvas
      className="scene"
      dpr={dpr}
      gl={{ antialias: quality !== 'low', powerPreference: 'high-performance' }}
      camera={{ fov: 65, near: 0.5, far: 2500, position: [0, 50, 15] }}
    >
      <color attach="background" args={[HORIZON]} />
      <fog attach="fog" args={[HORIZON, 260, 880]} />
      <PerformanceMonitor
        onDecline={() => setScale((v) => Math.max(0.5, v - 0.15))}
        onIncline={() => setScale((v) => Math.min(1, v + 0.1))}
      />
      <GameLoop />
      <ChaseCamera />
      <World />
      <Rings />
      <Bursts />
      <Plane />
      <Explosion />
      <RingMarker />
      {quality !== 'low' && (
        <EffectComposer multisampling={quality === 'high' ? 4 : 0}>
          <Bloom mipmapBlur luminanceThreshold={1} luminanceSmoothing={0.2} intensity={0.8} />
        </EffectComposer>
      )}
    </Canvas>
  );
}
