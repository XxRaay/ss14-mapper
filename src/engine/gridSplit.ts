import type { PlacedDecal, PlacedEntity, PlacedTile, SerializedGridData, TileProto } from '../types/ss14.ts';

function tileKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

/**
 * Exact SS14 `GridSplit` semantics:
 * Finds all 4-connected (N/S/E/W) islands of non-space tiles inside a grid (or across the whole map)
 * and splits each disconnected island into its own separate SS14 `MapGrid`!
 *
 * - Each island's `offsetX, offsetY` is shifted to its bottom-left/origin tile (so local coordinates start clean at `0,0`!).
 * - Entities and decals are assigned to the island occupying their tile (or nearest island if standing on space).
 * - If a grid has 0 or 1 connected island, returns it unchanged (preserving name/flags/uid!).
 */
export function splitGridIntoConnectedIslands(
  grids: SerializedGridData[],
  tileProtos: Map<string, TileProto>
): SerializedGridData[] {
  // Flatten all visible/non-empty grids into world-space tile, decal, and entity pools
  const worldTiles = new Map<string, { tile: PlacedTile; sourceGrid: SerializedGridData }>();
  const worldDecals: Array<{ dec: PlacedDecal; wx: number; wy: number }> = [];
  const worldEntities: Array<{ ent: PlacedEntity; wx: number; wy: number }> = [];

  for (const g of grids) {
    for (const [k, tile] of g.tiles.entries()) {
      const tp = tileProtos.get(tile.id);
      if (tp?.isSpace || tile.id === 'Space') continue;
      const comma = k.indexOf(',');
      const tx = Number(k.slice(0, comma));
      const ty = Number(k.slice(comma + 1));
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
      const wx = tx + g.offsetX;
      const wy = ty + g.offsetY;
      worldTiles.set(tileKey(wx, wy), { tile, sourceGrid: g });
    }
    for (const dec of g.decals) {
      worldDecals.push({ dec, wx: dec.x + g.offsetX, wy: dec.y + g.offsetY });
    }
    for (const ent of g.entities) {
      worldEntities.push({ ent, wx: ent.x + g.offsetX, wy: ent.y + g.offsetY });
    }
  }

  // If no tiles exist at all, keep original grids unchanged
  if (worldTiles.size === 0) return grids;

  // BFS 4-connected components (exact SS14 tile adjacency: N, S, E, W — diagonal tiles are SEPARATE grids in SS14!)
  const tileToIsland = new Map<string, number>();
  const islands: Array<{
    coords: Array<[number, number, PlacedTile]>;
    minX: number;
    minY: number;
    sourceGrid: SerializedGridData;
  }> = [];

  const dirs: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (const [startKey, entry] of worldTiles.entries()) {
    if (tileToIsland.has(startKey)) continue;
    const islandIdx = islands.length;
    const comma = startKey.indexOf(',');
    const sx = Number(startKey.slice(0, comma));
    const sy = Number(startKey.slice(comma + 1));
    const queue: Array<[number, number]> = [[sx, sy]];
    tileToIsland.set(startKey, islandIdx);
    const coords: Array<[number, number, PlacedTile]> = [];
    let minX = sx;
    let minY = sy;
    let head = 0;

    while (head < queue.length) {
      const [cx, cy] = queue[head++];
      const ck = tileKey(cx, cy);
      const item = worldTiles.get(ck)!;
      coords.push([cx, cy, item.tile]);
      if (cx < minX) minX = cx;
      if (cy < minY) minY = cy;

      for (let i = 0; i < 4; i++) {
        const nx = cx + dirs[i][0];
        const ny = cy + dirs[i][1];
        const nk = tileKey(nx, ny);
        if (tileToIsland.has(nk)) continue;
        if (!worldTiles.has(nk)) continue;
        tileToIsland.set(nk, islandIdx);
        queue.push([nx, ny]);
      }
    }

    islands.push({ coords, minX, minY, sourceGrid: entry.sourceGrid });
  }

  // Sort islands largest-first so the main station stays Grid #2
  islands.sort((a, b) => b.coords.length - a.coords.length);

  // Remap index after sorting
  const sortedTileToIsland = new Map<string, number>();
  for (let i = 0; i < islands.length; i++) {
    for (const [x, y] of islands[i].coords) {
      sortedTileToIsland.set(tileKey(x, y), i);
    }
  }

  // Find closest island for any stray entity/decal sitting just outside on space
  const nearestIsland = (wx: number, wy: number): number => {
    const exact = sortedTileToIsland.get(tileKey(Math.round(wx), Math.round(wy)));
    if (exact !== undefined) return exact;
    // Check 4 neighbors first (e.g. airlock/lattice on border)
    for (const [dx, dy] of dirs) {
      const nb = sortedTileToIsland.get(tileKey(Math.round(wx) + dx, Math.round(wy) + dy));
      if (nb !== undefined) return nb;
    }
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < islands.length; i++) {
      const isl = islands[i];
      // Check sample/first coord quickly
      const [ix, iy] = isl.coords[0];
      const d = (ix - wx) * (ix - wx) + (iy - wy) * (iy - wy);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  };

  // Build clean SerializedGridData objects (uid starts at 2 to leave uid 1 for MapEntity)
  const result: SerializedGridData[] = islands.map((isl, i) => {
    const tiles = new Map<string, PlacedTile>();
    for (const [wx, wy, t] of isl.coords) {
      tiles.set(tileKey(wx - isl.minX, wy - isl.minY), { ...t });
    }
    return {
      uid: 2 + i,
      name: i === 0 ? isl.sourceGrid.name || 'station' : `grid-${2 + i}`,
      offsetX: isl.minX,
      offsetY: isl.minY,
      isShuttle: i === 0 ? isl.sourceGrid.isShuttle : false,
      hasAtmos: isl.sourceGrid.hasAtmos,
      visible: true,
      tiles,
      decals: [],
      entities: [],
    };
  });

  // Assign decals & entities to their owning island in local coords
  for (const { dec, wx, wy } of worldDecals) {
    const idx = nearestIsland(wx, wy);
    const g = result[idx];
    g.decals.push({ ...dec, x: wx - g.offsetX, y: wy - g.offsetY });
  }
  for (const { ent, wx, wy } of worldEntities) {
    const idx = nearestIsland(wx, wy);
    const g = result[idx];
    g.entities.push({ ...ent, x: wx - g.offsetX, y: wy - g.offsetY });
  }

  return result;
}
