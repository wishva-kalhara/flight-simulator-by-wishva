'use client';

import { Canvas } from '@react-three/fiber';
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

const DPR: Record<Quality, number | [number, number]> = { low: 1, medium: [1, 1.5], high: [1, 2] };

/** The 3D view. Quality changes the pixel ratio, antialiasing, bloom and the number of trees. */
export default function Scene() {
  const quality = useSettings((s) => s.quality);
  return (
    <Canvas
      className="scene"
      dpr={DPR[quality]}
      gl={{ antialias: quality !== 'low', powerPreference: 'high-performance' }}
      camera={{ fov: 65, near: 0.5, far: 2500, position: [0, 50, 15] }}
    >
      <color attach="background" args={[HORIZON]} />
      <fog attach="fog" args={[HORIZON, 260, 880]} />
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
