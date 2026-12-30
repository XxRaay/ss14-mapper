import type { PlacedDecal, PlacedEntity, PlacedTile, SerializedGridData, TileProto } from '../types/ss14.ts';

function tileKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

const DIRS: Array<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Exact SS14 `GridSplit` semantics (lossless & integer-safe):
 * Splits each grid independently into 4-connected (N/S/E/W) islands of non-space tiles
 * using pure integer LOCAL tile coordinates — NEVER adding fractional `offsetX/offsetY`
 * into tile hash keys (which previously caused IEEE-754 drift on real SS14 maps like box.yml!).
 *
 * - If a grid already has 0 or 1 connected island, returns it COMPLETELY UNTOUCHED
 *   (preserving exact uid, origUid, fractional offsetX/offsetY, extraComponents, childEntities, etc.).
 * - If a grid has 2+ truly disconnected islands, splits ONLY that grid, preserving exact
 *   fractional offsets (`g.offsetX + minX`, `g.offsetY + minY`) and keeping entities/decals
 *   strictly within their owning grid!
 */
export function splitGridIntoConnectedIslands(
  grids: SerializedGridData[],
  tileProtos: Map<string, TileProto>
): SerializedGridData[] {
  const result: SerializedGridData[] = [];
  const usedUids = new Set<number>(grids.map((g) => g.uid));
  let nextNewUid = Math.max(2, ...grids.map((g) => g.uid + 1));
  const allocUid = () => {
    while (usedUids.has(nextNewUid)) nextNewUid++;
    const u = nextNewUid++;
    usedUids.add(u);
    return u;
  };

  for (const g of grids) {
    // Gather pure-integer local non-space tile coordinates for THIS grid only
    const localTiles = new Map<string, { tx: number; ty: number; tile: PlacedTile }>();
    for (const [k, tile] of g.tiles.entries()) {
      const tp = tileProtos.get(tile.id);
      if (tp?.isSpace || tile.id === 'Space') continue;
      const comma = k.indexOf(',');
      if (comma < 0) continue;
      const tx = Math.round(Number(k.slice(0, comma)));
      const ty = Math.round(Number(k.slice(comma + 1)));
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
      localTiles.set(tileKey(tx, ty), { tx, ty, tile });
    }

    if (localTiles.size === 0) {
      result.push(g);
      continue;
    }

    // BFS 4-connected components in pure integer local coordinates
    const tileToIsland = new Map<string, number>();
    const islands: Array<{
      coords: Array<{ tx: number; ty: number; tile: PlacedTile }>;
      minX: number;
      minY: number;
    }> = [];

    for (const [startKey, startEntry] of localTiles.entries()) {
      if (tileToIsland.has(startKey)) continue;
      const islandIdx = islands.length;
      const queue: Array<[number, number]> = [[startEntry.tx, startEntry.ty]];
      tileToIsland.set(startKey, islandIdx);
      const coords: Array<{ tx: number; ty: number; tile: PlacedTile }> = [];
      let minX = startEntry.tx;
      let minY = startEntry.ty;
      let head = 0;

      while (head < queue.length) {
        const [cx, cy] = queue[head++];
        const ck = tileKey(cx, cy);
        const item = localTiles.get(ck)!;
        coords.push(item);
        if (cx < minX) minX = cx;
        if (cy < minY) minY = cy;

        for (let i = 0; i < 4; i++) {
          const nx = cx + DIRS[i][0];
          const ny = cy + DIRS[i][1];
          const nk = tileKey(nx, ny);
          if (tileToIsland.has(nk) || !localTiles.has(nk)) continue;
          tileToIsland.set(nk, islandIdx);
          queue.push([nx, ny]);
        }
      }

      islands.push({ coords, minX, minY });
    }

    // Fast path: grid is already a single connected island -> keep 100% intact!
    if (islands.length <= 1) {
      result.push(g);
      continue;
    }

    // Multiple disconnected islands inside this grid -> sort largest-first
    islands.sort((a, b) => b.coords.length - a.coords.length);
    const sortedTileToIsland = new Map<string, number>();
    for (let i = 0; i < islands.length; i++) {
      for (const c of islands[i].coords) {
        sortedTileToIsland.set(tileKey(c.tx, c.ty), i);
      }
    }

    const nearestIsland = (lx: number, ly: number): number => {
      const rx = Math.round(lx);
      const ry = Math.round(ly);
      const exact = sortedTileToIsland.get(tileKey(rx, ry));
      if (exact !== undefined) return exact;
      // Check immediate 4-neighbors (e.g. door/lattice/pipe on boundary)
      for (let i = 0; i < 4; i++) {
        const nb = sortedTileToIsland.get(tileKey(rx + DIRS[i][0], ry + DIRS[i][1]));
        if (nb !== undefined) return nb;
      }
      // Check diagonal neighbors
      for (const [dx, dy] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        const nb = sortedTileToIsland.get(tileKey(rx + dx, ry + dy));
        if (nb !== undefined) return nb;
      }
      // Nearest island by closest tile distance
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < islands.length; i++) {
        const coords = islands[i].coords;
        const step = Math.max(1, Math.floor(coords.length / 64));
        for (let j = 0; j < coords.length; j += step) {
          const dx = coords[j].tx - lx;
          const dy = coords[j].ty - ly;
          const d = dx * dx + dy * dy;
          if (d < bestDist) {
            bestDist = d;
            best = i;
          }
        }
      }
      return best;
    };

    const splitOut: SerializedGridData[] = islands.map((isl, i) => {
      const tiles = new Map<string, PlacedTile>();
      for (const c of isl.coords) {
        // Pure integer subtraction -> guaranteed integer keys!
        tiles.set(tileKey(c.tx - isl.minX, c.ty - isl.minY), { ...c.tile });
      }
      const uid = i === 0 ? g.uid : allocUid();
      return {
        uid,
        name: i === 0 ? g.name || 'station' : `grid-${uid}`,
        offsetX: g.offsetX + isl.minX,
        offsetY: g.offsetY + isl.minY,
        isShuttle: i === 0 ? g.isShuttle : false,
        hasAtmos: g.hasAtmos,
        visible: g.visible,
        tiles,
        decals: [],
        entities: [],
        // Preserve station metadata / docking joints / rawAtmos / container contents on the primary island
        origUid: i === 0 ? g.origUid : undefined,
        extraComponents: i === 0 ? g.extraComponents : undefined,
        rawAtmos: i === 0 ? g.rawAtmos : undefined,
        childEntities: i === 0 ? g.childEntities : undefined,
      };
    });

    for (const dec of g.decals) {
      const idx = nearestIsland(dec.x, dec.y);
      const isl = islands[idx];
      splitOut[idx].decals.push({ ...dec, x: dec.x - isl.minX, y: dec.y - isl.minY } as PlacedDecal);
    }
    for (const ent of g.entities) {
      const idx = nearestIsland(ent.x, ent.y);
      const isl = islands[idx];
      splitOut[idx].entities.push({ ...ent, x: ent.x - isl.minX, y: ent.y - isl.minY } as PlacedEntity);
    }

    result.push(...splitOut);
  }

  return result;
}
