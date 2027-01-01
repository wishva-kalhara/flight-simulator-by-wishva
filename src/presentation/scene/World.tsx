'use client';

import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { BackSide, Color, Object3D, ShaderMaterial, type InstancedMesh, type Mesh } from 'three';
import { cloudsInTile, hillsInTile, tileOf, treesInTile } from '@/game/terrain';
import { useSettings, type Quality } from '@/presentation/store/settings';
import { runtime } from './runtime';

export const HORIZON = '#CFEAF6';
const ZENITH = '#4FA6E0';
const GROUND = '#86C774';
const HILL = '#6DB862';
const CROWN = '#3E8E4E';
const TRUNK = '#8A5A3C';

/** Tiles drawn in each direction around the plane (fog hides the edge). */
const RADIUS = 4;
const TILES = (RADIUS * 2 + 1) ** 2;
const MAX_HILLS = TILES * 2;
export const TREES_PER_TILE: Record<Quality, number> = { low: 4, medium: 8, high: 14 };
const MAX_TREES = TILES * TREES_PER_TILE.high;
const PUFFS = 3;
const MAX_PUFFS = TILES * PUFFS;

type TileData = {
  hills: ReturnType<typeof hillsInTile>;
  trees: ReturnType<typeof treesInTile>;
  clouds: ReturnType<typeof cloudsInTile>;
};
const tileCache = new Map<string, TileData>();
const CACHE_LIMIT = TILES * 4;

/** Terrain for one tile, generated once and kept (the generators are deterministic). */
const tileData = (tx: number, tz: number, perTile: number): TileData => {
  const key = `${tx},${tz},${perTile}`;
  let data = tileCache.get(key);
  if (!data) {
    if (tileCache.size > CACHE_LIMIT) tileCache.clear();
    data = { hills: hillsInTile(tx, tz), trees: treesInTile(tx, tz, perTile), clouds: cloudsInTile(tx, tz) };
    tileCache.set(key, data);
  }
  return data;
};

const skyMaterial = () =>
  new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { horizon: { value: new Color(HORIZON) }, zenith: { value: new Color(ZENITH) } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 horizon;
      uniform vec3 zenith;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        gl_FragColor = vec4(mix(horizon, zenith, pow(h, 0.55)), 1.0);
      }`,
  });

/**
 * The endless landscape: a sky dome, flat ground, hills, trees and clouds. It is rebuilt from
 * src/game/terrain.ts whenever the plane crosses into a new tile.
 */
export function World() {
  const camera = useThree((s) => s.camera);
  const quality = useSettings((s) => s.quality);
  const perTile = TREES_PER_TILE[quality];

  const sky = useRef<Mesh>(null);
  const ground = useRef<Mesh>(null);
  const hills = useRef<InstancedMesh>(null);
  const trunks = useRef<InstancedMesh>(null);
  const crowns = useRef<InstancedMesh>(null);
  const clouds = useRef<InstancedMesh>(null);
  const built = useRef({ tx: NaN, tz: NaN, perTile: -1 });
  const dummy = useMemo(() => new Object3D(), []);
  const skyMat = useMemo(skyMaterial, []);

  useFrame(() => {
    sky.current?.position.copy(camera.position);
    const p = runtime.session.plane.position;
    ground.current?.position.set(p.x, 0, p.z);

    const tx = tileOf(p.x);
    const tz = tileOf(p.z);
    const b = built.current;
    if (tx === b.tx && tz === b.tz && perTile === b.perTile) return;
    if (!hills.current || !trunks.current || !crowns.current || !clouds.current) return;
    built.current = { tx, tz, perTile };

    let nh = 0;
    let nt = 0;
    let nc = 0;
    for (let dx = -RADIUS; dx <= RADIUS; dx++) {
      for (let dz = -RADIUS; dz <= RADIUS; dz++) {
        const tile = tileData(tx + dx, tz + dz, perTile);
        for (const h of tile.hills) {
          dummy.position.set(h.x, 0, h.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(h.radius, h.height, h.radius);
          dummy.updateMatrix();
          hills.current.setMatrixAt(nh++, dummy.matrix);
        }
        for (const t of tile.trees) {
          dummy.rotation.set(0, t.x * 13.1, 0);
          dummy.position.set(t.x, t.y + t.height * 0.15, t.z);
          dummy.scale.set(1, t.height * 0.3, 1);
          dummy.updateMatrix();
          trunks.current.setMatrixAt(nt, dummy.matrix);
          dummy.position.set(t.x, t.y + t.height * 0.3 + t.height * 0.35, t.z);
          dummy.scale.set(t.height * 0.32, t.height * 0.7, t.height * 0.32);
          dummy.updateMatrix();
          crowns.current.setMatrixAt(nt++, dummy.matrix);
        }
        for (const c of tile.clouds) {
          for (let i = 0; i < PUFFS; i++) {
            const off = (i - 1) * c.size * 0.8;
            const s = c.size * (i === 1 ? 1 : 0.7);
            dummy.position.set(c.x + off, c.y + (i === 1 ? c.size * 0.15 : 0), c.z + off * 0.3);
            dummy.rotation.set(c.x, c.z, 0);
            dummy.scale.set(s, s * 0.6, s * 0.8);
            dummy.updateMatrix();
            clouds.current.setMatrixAt(nc++, dummy.matrix);
          }
        }
      }
    }
    for (const [mesh, n] of [
      [hills.current, nh],
      [trunks.current, nt],
      [crowns.current, nt],
      [clouds.current, nc],
    ] as const) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      <mesh ref={sky} material={skyMat} frustumCulled={false} renderOrder={-1}>
        <sphereGeometry args={[1500, 24, 12]} />
      </mesh>
      <hemisphereLight args={['#E4F4FF', '#5E8A4C', 1.15]} />
      <directionalLight position={[120, 200, 80]} intensity={1.7} color="#FFF4DE" />

      <mesh ref={ground} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[4000, 4000]} />
        <meshStandardMaterial color={GROUND} roughness={1} />
      </mesh>
      <instancedMesh ref={hills} args={[undefined, undefined, MAX_HILLS]} frustumCulled={false}>
        <sphereGeometry args={[1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={HILL} flatShading roughness={1} />
      </instancedMesh>
      <instancedMesh ref={trunks} args={[undefined, undefined, MAX_TREES]} frustumCulled={false}>
        <cylinderGeometry args={[0.35, 0.45, 1, 5]} />
        <meshStandardMaterial color={TRUNK} flatShading />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[undefined, undefined, MAX_TREES]} frustumCulled={false}>
        <coneGeometry args={[1, 1, 6]} />
        <meshStandardMaterial color={CROWN} flatShading roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={clouds} args={[undefined, undefined, MAX_PUFFS]} frustumCulled={false}>
        <icosahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#FFFFFF" flatShading emissive="#DDEBF5" emissiveIntensity={0.35} />
      </instancedMesh>
    </group>
  );
}
