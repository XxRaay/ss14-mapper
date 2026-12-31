import type { EntityProto, PlacedDecal, PlacedEntity, PlacedTile } from '../types/ss14.ts';

export const SPATIAL_CHUNK_SIZE = 16;

// 26-bit signed integer packing into a 52-bit exact IEEE-754 safe integer:
// Supports signed coordinates in [-33_554_432, +33_554_431] with ZERO string allocations or 16-bit wrap collisions!
const COORD_BIAS = 0x2000000; // 33,554,432 (2^25)
const COORD_STRIDE = 0x4000000; // 67,108,864 (2^26)
const MIN_PACKED = -COORD_BIAS;
const MAX_PACKED = COORD_BIAS - 1;

function clamp26(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const t = Math.trunc(n);
  if (t < MIN_PACKED) return MIN_PACKED;
  if (t > MAX_PACKED) return MAX_PACKED;
  return t;
}

export function packCoord(x: number, y: number): number {
  return (clamp26(x) + COORD_BIAS) * COORD_STRIDE + (clamp26(y) + COORD_BIAS);
}

export function packChunk(cx: number, cy: number): number {
  return (clamp26(cx) + COORD_BIAS) * COORD_STRIDE + (clamp26(cy) + COORD_BIAS);
}

export function toChunk(v: number): number {
  return Math.floor(v / SPATIAL_CHUNK_SIZE);
}

export interface GridSpatialCache {
  tilesByChunk: Map<number, Array<{ tx: number; ty: number; tile: PlacedTile }>>;
  decalsByChunk: Map<number, PlacedDecal[]>;
  entitiesByChunk: Map<number, PlacedEntity[]>;
  entitiesByTile: Map<number, PlacedEntity[]>;
  opaqueTiles: Set<number>; // packed world-local tile coords (walls/solid doors, NOT windows)
  lightEntities: PlacedEntity[];
}

export function buildGridSpatialCache(
  tiles: Map<string, PlacedTile>,
  decals: PlacedDecal[],
  entities: PlacedEntity[],
  entityProtos: Map<string, EntityProto>
): GridSpatialCache {
  const tilesByChunk = new Map<number, Array<{ tx: number; ty: number; tile: PlacedTile }>>();
  const decalsByChunk = new Map<number, PlacedDecal[]>();
  const entitiesByChunk = new Map<number, PlacedEntity[]>();
  const entitiesByTile = new Map<number, PlacedEntity[]>();
  const opaqueTiles = new Set<number>();
  const lightEntities: PlacedEntity[] = [];

  for (const [k, tile] of tiles.entries()) {
    const comma = k.indexOf(',');
    const tx = Number(k.slice(0, comma));
    const ty = Number(k.slice(comma + 1));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
    const ck = packChunk(toChunk(tx), toChunk(ty));
    let bucket = tilesByChunk.get(ck);
    if (!bucket) {
      bucket = [];
      tilesByChunk.set(ck, bucket);
    }
    bucket.push({ tx, ty, tile });
  }

  for (let i = 0; i < decals.length; i++) {
    const d = decals[i];
    const ck = packChunk(toChunk(Math.round(d.x)), toChunk(Math.round(d.y)));
    let bucket = decalsByChunk.get(ck);
    if (!bucket) {
      bucket = [];
      decalsByChunk.set(ck, bucket);
    }
    bucket.push(d);
  }

  for (let i = 0; i < entities.length; i++) {
    const e = entities[i];
    const tx = Math.round(e.x);
    const ty = Math.round(e.y);
    const ck = packChunk(toChunk(tx), toChunk(ty));
    let cBucket = entitiesByChunk.get(ck);
    if (!cBucket) {
      cBucket = [];
      entitiesByChunk.set(ck, cBucket);
    }
    cBucket.push(e);

    const tk = packCoord(tx, ty);
    let tBucket = entitiesByTile.get(tk);
    if (!tBucket) {
      tBucket = [];
      entitiesByTile.set(tk, tBucket);
    }
    tBucket.push(e);

    const ep = entityProtos.get(e.protoId);
    if (ep) {
      if (ep.airtight && ep.category !== 'windows') {
        opaqueTiles.add(tk);
      }
      if (ep.pointLight?.enabled) {
        lightEntities.push(e);
      }
    }
  }

  return { tilesByChunk, decalsByChunk, entitiesByChunk, entitiesByTile, opaqueTiles, lightEntities };
}
