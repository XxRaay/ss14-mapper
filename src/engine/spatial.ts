import type { EntityProto, PlacedDecal, PlacedEntity, PlacedTile } from '../types/ss14.ts';

export const SPATIAL_CHUNK_SIZE = 16;

// Pack signed 16-bit integer tile coordinates into one numeric key (ZERO string allocation!)
export function packCoord(x: number, y: number): number {
  return ((x + 32768) << 16) | ((y + 32768) & 0xffff);
}

export function packChunk(cx: number, cy: number): number {
  return ((cx + 32768) << 16) | ((cy + 32768) & 0xffff);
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
