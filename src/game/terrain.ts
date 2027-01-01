import { createRng, randRange } from './math';

/**
 * The endless low-poly landscape is built from square tiles. Each tile's hills, trees and clouds
 * come from a seeded random generator keyed by the tile's coordinates, so the same tile always
 * looks the same. The ground-collision check uses the same hills the renderer draws.
 */
export const TILE_SIZE = 200;
export const HILL_MAX_HEIGHT = 10;

export interface Hill {
  x: number;
  z: number;
  radius: number;
  height: number;
}

export interface Tree {
  x: number;
  y: number;
  z: number;
  height: number;
}

export interface Cloud {
  x: number;
  y: number;
  z: number;
  size: number;
}

const tileRng = (tx: number, tz: number, salt: number) =>
  createRng((Math.imul(tx, 73856093) ^ Math.imul(tz, 19349663) ^ Math.imul(salt, 83492791)) >>> 0);

export const tileOf = (v: number): number => Math.floor(v / TILE_SIZE);

export const hillsInTile = (tx: number, tz: number): Hill[] => {
  const rng = tileRng(tx, tz, 1);
  const count = Math.floor(rng() * 3); // 0–2 hills
  const hills: Hill[] = [];
  for (let i = 0; i < count; i++) {
    hills.push({
      x: (tx + randRange(rng, 0.15, 0.85)) * TILE_SIZE,
      z: (tz + randRange(rng, 0.15, 0.85)) * TILE_SIZE,
      radius: randRange(rng, 30, 70),
      height: randRange(rng, 4, HILL_MAX_HEIGHT),
    });
  }
  return hills;
};

/** Ground height at a point: 0 on the flat, higher on a hill (each hill is the top half of an ellipsoid). */
export const groundHeightAt = (x: number, z: number): number => {
  const tx = tileOf(x);
  const tz = tileOf(z);
  let h = 0;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (const hill of hillsInTile(tx + dx, tz + dz)) {
        const d2 = ((x - hill.x) ** 2 + (z - hill.z) ** 2) / (hill.radius * hill.radius);
        if (d2 < 1) h = Math.max(h, hill.height * Math.sqrt(1 - d2));
      }
    }
  }
  return h;
};

export const treesInTile = (tx: number, tz: number, perTile: number): Tree[] => {
  const rng = tileRng(tx, tz, 2);
  const trees: Tree[] = [];
  for (let i = 0; i < perTile; i++) {
    const x = (tx + rng()) * TILE_SIZE;
    const z = (tz + rng()) * TILE_SIZE;
    trees.push({ x, y: groundHeightAt(x, z), z, height: randRange(rng, 5, 10) });
  }
  return trees;
};

export const cloudsInTile = (tx: number, tz: number): Cloud[] => {
  const rng = tileRng(tx, tz, 3);
  if (rng() > 0.45) return [];
  return [
    {
      x: (tx + rng()) * TILE_SIZE,
      y: randRange(rng, 95, 150),
      z: (tz + rng()) * TILE_SIZE,
      size: randRange(rng, 10, 22),
    },
  ];
};
