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

function isNonSpaceTile(tile: PlacedTile | undefined, tileProtos: Map<string, TileProto>): boolean {
  if (!tile) return false;
  const tp = tileProtos.get(tile.id);
  return !(tp?.isSpace || tile.id === 'Space');
}

function getLocalNonSpaceTile(
  grid: SerializedGridData,
  lx: number,
  ly: number,
  tileProtos: Map<string, TileProto>
): PlacedTile | undefined {
  const t = grid.tiles.get(tileKey(lx, ly));
  return isNonSpaceTile(t, tileProtos) ? t : undefined;
}

/**
 * Compute world-space integer grid coordinates for a grid's origin.
 */
export function gridBaseX(g: SerializedGridData): number {
  return Math.round(g.offsetX);
}

export function gridBaseY(g: SerializedGridData): number {
  return Math.round(g.offsetY);
}

/**
 * Find all grids that either contain a non-space tile at world `(wx, wy)`
 * OR have a non-space tile orthogonally adjacent (N/S/E/W) to `(wx, wy)`.
 * Matches RobustToolbox `MapManager.TryFindGridAt` + 4-connected adjacency.
 */
export function findGridsTouchingTile(
  grids: SerializedGridData[],
  wx: number,
  wy: number,
  tileProtos: Map<string, TileProto>
): { direct: SerializedGridData[]; adjacent: SerializedGridData[] } {
  const direct: SerializedGridData[] = [];
  const adjacent: SerializedGridData[] = [];

  for (const g of grids) {
    if (g.tiles.size === 0) continue;
    const lx = wx - gridBaseX(g);
    const ly = wy - gridBaseY(g);
    if (getLocalNonSpaceTile(g, lx, ly, tileProtos)) {
      direct.push(g);
      continue;
    }
    let touches = false;
    for (let i = 0; i < 4; i++) {
      if (getLocalNonSpaceTile(g, lx + DIRS[i][0], ly + DIRS[i][1], tileProtos)) {
        touches = true;
        break;
      }
    }
    if (touches) adjacent.push(g);
  }

  return { direct, adjacent };
}

/**
 * Rotate a local point `(x, y)` by `rotSteps * 90°` CW around `(0, 0)` (SS14 cardinal rotation).
 * Matches RobustToolbox `GridFixtureSystem.Merge` transform math:
 * - rotSteps 0: (x, y)
 * - rotSteps 1 (90° CW / -90° CCW): (y, -x)
 * - rotSteps 2 (180°): (-x, -y)
 * - rotSteps 3 (270° CW / +90° CCW): (-y, x)
 */
function rotatePointCW(x: number, y: number, rotSteps: number): [number, number] {
  const r = ((rotSteps % 4) + 4) % 4;
  if (r === 0) return [x, y];
  if (r === 1) return [y, -x];
  if (r === 2) return [-x, -y];
  return [-y, x];
}

/**
 * Exact 1:1 port of RobustToolbox `GridFixtureSystem.Merge(gridA, gridB, offset, rotation)`.
 * Merges `gridB` INTO `gridA` (returning a new cloned `gridA` so undo/immutability stay safe).
 *
 * `offsetX, offsetY` is `gridB`'s origin relative to `gridA`'s origin (in integer tiles).
 * `rotSteps` is clockwise 90° steps applied to `gridB` around tile `(0, 0)` before offset.
 */
export function mergeGrids(
  gridA: SerializedGridData,
  gridB: SerializedGridData,
  offsetX: number,
  offsetY: number,
  rotSteps = 0
): SerializedGridData {
  const r = ((rotSteps % 4) + 4) % 4;
  const tiles = new Map<string, PlacedTile>(gridA.tiles);
  const decals: PlacedDecal[] = gridA.decals.map((d) => ({ ...d }));
  const entities: PlacedEntity[] = gridA.entities.map((e) => ({
    ...e,
    rawComponents: e.rawComponents ? JSON.parse(JSON.stringify(e.rawComponents)) : undefined,
    missingComponents: e.missingComponents ? [...e.missingComponents] : undefined,
  }));
  const childEntities = [
    ...(gridA.childEntities ?? []),
    ...(gridB.childEntities ?? []),
  ];

  // Track max UIDs so merged decals/entities never collide inside gridA
  let nextDecUid = 1;
  for (const d of decals) if (d.uid >= nextDecUid) nextDecUid = d.uid + 1;
  let nextEntUid = 1;
  for (const e of entities) if (e.uid >= nextEntUid) nextEntUid = e.uid + 1;

  // 1. Merge tiles (rotate tile center `(tx, ty)` then add integer offset)
  for (const [k, tile] of gridB.tiles.entries()) {
    const comma = k.indexOf(',');
    const tx = Math.round(Number(k.slice(0, comma)));
    const ty = Math.round(Number(k.slice(1 + comma)));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
    const [rx, ry] = rotatePointCW(tx, ty, r);
    const nx = rx + Math.round(offsetX);
    const ny = ry + Math.round(offsetY);
    tiles.set(tileKey(nx, ny), { ...tile });
  }

  // 2. Merge decals
  for (const d of gridB.decals) {
    const [rx, ry] = rotatePointCW(d.x, d.y, r);
    decals.push({
      ...d,
      uid: nextDecUid++,
      x: rx + offsetX,
      y: ry + offsetY,
      angle: (((d.angle + r * 90) % 360) + 360) % 360,
    });
  }

  // 3. Merge entities (pre-assigning UIDs so DeviceLinkSource.linkedPorts in gridB remap cleanly!)
  const gridBUidRemap = new Map<number, number>();
  const mergedFromB: PlacedEntity[] = [];
  for (const e of gridB.entities) {
    const assignedUid = nextEntUid++;
    gridBUidRemap.set(e.uid, assignedUid);
    const [rx, ry] = rotatePointCW(e.x, e.y, r);
    const rotated = r !== 0;
    mergedFromB.push({
      ...e,
      uid: assignedUid,
      x: rx + offsetX,
      y: ry + offsetY,
      rotation: (e.rotation + r) % 4,
      rawRotRad: rotated ? undefined : e.rawRotRad,
      rawComponents: e.rawComponents ? JSON.parse(JSON.stringify(e.rawComponents)) : undefined,
      missingComponents: e.missingComponents ? [...e.missingComponents] : undefined,
    });
  }
  for (const ent of mergedFromB) {
    if (ent.rawComponents) {
      for (const comp of ent.rawComponents) {
        if (comp?.type === 'DeviceLinkSource' && comp.linkedPorts && typeof comp.linkedPorts === 'object' && !Array.isArray(comp.linkedPorts)) {
          const remappedPorts: Record<string, any> = {};
          for (const [oldSinkKey, pairs] of Object.entries(comp.linkedPorts)) {
            const mapped = gridBUidRemap.get(Number(oldSinkKey));
            remappedPorts[mapped !== undefined ? String(mapped) : oldSinkKey] = pairs;
          }
          comp.linkedPorts = remappedPorts;
        }
      }
    }
    entities.push(ent);
  }

  return {
    ...gridA,
    tiles,
    decals,
    entities,
    childEntities: childEntities.length > 0 ? childEntities : undefined,
  };
}

/**
 * Convenience helper: merge `gridB` into `gridA` at their current relative world position.
 */
export function mergeGridsByWorldPos(
  gridA: SerializedGridData,
  gridB: SerializedGridData
): SerializedGridData {
  const relX = gridBaseX(gridB) - gridBaseX(gridA);
  const relY = gridBaseY(gridB) - gridBaseY(gridA);
  return mergeGrids(gridA, gridB, relX, relY, 0);
}

/**
 * Split a SINGLE grid in place matching RobustToolbox `GridFixtureSystem.CheckSplits`:
 * - Keeps the LARGEST island as the original grid (`grid.uid`, `name`, `origUid`, `extraComponents`, `childEntities`).
 * - Splits smaller island(s) off into brand-new grid objects.
 */
export function splitSingleGridKeepingLargest(
  grid: SerializedGridData,
  tileProtos: Map<string, TileProto>,
  allocUid: () => number
): { primary: SerializedGridData; spawned: SerializedGridData[] } {
  const localTiles = new Map<string, { tx: number; ty: number; tile: PlacedTile }>();
  for (const [k, tile] of grid.tiles.entries()) {
    if (!isNonSpaceTile(tile, tileProtos)) continue;
    const comma = k.indexOf(',');
    const tx = Math.round(Number(k.slice(0, comma)));
    const ty = Math.round(Number(k.slice(comma + 1)));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
    localTiles.set(tileKey(tx, ty), { tx, ty, tile });
  }

  if (localTiles.size <= 1) {
    return { primary: grid, spawned: [] };
  }

  const visited = new Set<string>();
  const islands: Array<{
    coords: Array<{ tx: number; ty: number; tile: PlacedTile }>;
    minX: number;
    minY: number;
  }> = [];

  for (const [startKey, startItem] of localTiles.entries()) {
    if (visited.has(startKey)) continue;
    visited.add(startKey);
    const queue: Array<[number, number]> = [[startItem.tx, startItem.ty]];
    const coords: Array<{ tx: number; ty: number; tile: PlacedTile }> = [];
    let minX = startItem.tx;
    let minY = startItem.ty;
    let head = 0;

    while (head < queue.length) {
      const [cx, cy] = queue[head++];
      const item = localTiles.get(tileKey(cx, cy))!;
      coords.push(item);
      if (cx < minX) minX = cx;
      if (cy < minY) minY = cy;
      for (let i = 0; i < 4; i++) {
        const nx = cx + DIRS[i][0];
        const ny = cy + DIRS[i][1];
        const nk = tileKey(nx, ny);
        if (visited.has(nk) || !localTiles.has(nk)) continue;
        visited.add(nk);
        queue.push([nx, ny]);
      }
    }
    islands.push({ coords, minX, minY });
  }

  if (islands.length <= 1) {
    return { primary: grid, spawned: [] };
  }

  // Largest island stays the original grid (matching GridFixtureSystem.cs!)
  islands.sort((a, b) => b.coords.length - a.coords.length);
  const tileToIsl = new Map<string, number>();
  for (let i = 0; i < islands.length; i++) {
    for (const c of islands[i].coords) tileToIsl.set(tileKey(c.tx, c.ty), i);
  }

  const nearestIsland = (lx: number, ly: number): number => {
    const rx = Math.round(lx);
    const ry = Math.round(ly);
    const exact = tileToIsl.get(tileKey(rx, ry));
    if (exact !== undefined) return exact;
    for (let i = 0; i < 4; i++) {
      const nb = tileToIsl.get(tileKey(rx + DIRS[i][0], ry + DIRS[i][1]));
      if (nb !== undefined) return nb;
    }
    return 0;
  };

  // Primary keeps original origin (no jump!)
  const primaryTiles = new Map<string, PlacedTile>();
  for (const c of islands[0].coords) primaryTiles.set(tileKey(c.tx, c.ty), { ...c.tile });
  const primary: SerializedGridData = {
    ...grid,
    tiles: primaryTiles,
    decals: [],
    entities: [],
  };

  // Spawned islands shift cleanly to their own bottom-left origin `(0, 0)`
  const spawned: SerializedGridData[] = islands.slice(1).map((isl) => {
    const uid = allocUid();
    const tiles = new Map<string, PlacedTile>();
    for (const c of isl.coords) tiles.set(tileKey(c.tx - isl.minX, c.ty - isl.minY), { ...c.tile });
    return {
      uid,
      name: `grid-${uid}`,
      offsetX: grid.offsetX + isl.minX,
      offsetY: grid.offsetY + isl.minY,
      isShuttle: false,
      hasAtmos: grid.hasAtmos,
      visible: grid.visible,
      tiles,
      decals: [],
      entities: [],
    };
  });

  for (const d of grid.decals) {
    const idx = nearestIsland(d.x, d.y);
    if (idx === 0) primary.decals.push({ ...d });
    else spawned[idx - 1].decals.push({ ...d, x: d.x - islands[idx].minX, y: d.y - islands[idx].minY });
  }
  for (const e of grid.entities) {
    const idx = nearestIsland(e.x, e.y);
    if (idx === 0) primary.entities.push({ ...e });
    else spawned[idx - 1].entities.push({ ...e, x: e.x - islands[idx].minX, y: e.y - islands[idx].minY });
  }

  return { primary, spawned };
}

export interface TileOpResult {
  grids: SerializedGridData[];
  activeGridUid: number;
  changed: boolean;
  createdGridUid?: number;
  mergedGridUids?: number[];
  splitGridUids?: number[];
  removedGridUid?: number;
}

/**
 * RobustToolbox-accurate live tile placement / erasure across all grids on the map:
 * - Placing a non-space tile in empty space (not adjacent to any existing tile)
 *   IMMEDIATELY creates a new `MapGrid` at `(wx, wy)` (or initializes an empty starter grid).
 * - Placing a tile touching 1 grid extends that grid directly.
 * - Placing a tile touching 2+ grids extends the largest/first grid, and if `autoMergeOnBridge`
 *   is enabled, merges the other touching grid(s) into it (`GridFixtureSystem.Merge`).
 * - Erasing a tile removes it from its owning grid, deletes the grid if completely empty
 *   (when another grid remains), and immediately runs `CheckSplits` if disconnected!
 */
export function applyWorldTileOp(
  grids: SerializedGridData[],
  activeGridUid: number,
  wx: number,
  wy: number,
  nextTile: PlacedTile | null,
  tileProtos: Map<string, TileProto>,
  options: { autoMergeOnBridge?: boolean } = {}
): TileOpResult {
  const usedUids = new Set(grids.map((g) => g.uid));
  let nextUid = Math.max(2, ...grids.map((g) => g.uid + 1));
  const allocUid = () => {
    while (usedUids.has(nextUid)) nextUid++;
    const u = nextUid++;
    usedUids.add(u);
    return u;
  };

  const { direct, adjacent } = findGridsTouchingTile(grids, wx, wy, tileProtos);

  // === ERASE TO SPACE ===
  if (!nextTile || !isNonSpaceTile(nextTile, tileProtos)) {
    if (direct.length === 0) {
      return { grids, activeGridUid, changed: false };
    }
    const target = direct.find((g) => g.uid === activeGridUid) ?? direct[0];
    const lx = wx - gridBaseX(target);
    const ly = wy - gridBaseY(target);
    const k = tileKey(lx, ly);
    if (!target.tiles.has(k)) return { grids, activeGridUid, changed: false };

    const nextTiles = new Map(target.tiles);
    nextTiles.delete(k);
    const updatedTarget: SerializedGridData = { ...target, tiles: nextTiles };

    // Remove completely empty grid (even if it's the last one -> 0 grids in empty space!)
    if (nextTiles.size === 0 && updatedTarget.entities.length === 0 && updatedTarget.decals.length === 0) {
      const remaining = grids.filter((g) => g.uid !== target.uid);
      const nextActive = remaining.length === 0 ? 0 : activeGridUid === target.uid ? remaining[0].uid : activeGridUid;
      return {
        grids: remaining,
        activeGridUid: nextActive,
        changed: true,
        removedGridUid: target.uid,
      };
    }

    // Check real-time GridSplit!
    const { primary, spawned } = splitSingleGridKeepingLargest(updatedTarget, tileProtos, allocUid);
    const nextGrids = grids.map((g) => (g.uid === target.uid ? primary : g));
    if (spawned.length > 0) {
      nextGrids.push(...spawned);
    }
    return {
      grids: nextGrids,
      activeGridUid,
      changed: true,
      splitGridUids: spawned.length > 0 ? spawned.map((s) => s.uid) : undefined,
    };
  }

  // === PLACE NON-SPACE TILE ===
  // Case 1: Directly on an existing grid's tile -> replace it in place!
  if (direct.length > 0) {
    const target = direct.find((g) => g.uid === activeGridUid) ?? direct[0];
    const lx = wx - gridBaseX(target);
    const ly = wy - gridBaseY(target);
    const k = tileKey(lx, ly);
    const prev = target.tiles.get(k);
    if (prev && prev.id === nextTile.id) {
      return { grids, activeGridUid, changed: false };
    }
    const nextTiles = new Map(target.tiles);
    nextTiles.set(k, { ...nextTile });
    const nextGrids = grids.map((g) => (g.uid === target.uid ? { ...g, tiles: nextTiles } : g));
    return { grids: nextGrids, activeGridUid: target.uid, changed: true };
  }

  // Case 2: Adjacent to 1 or more existing grids!
  if (adjacent.length > 0) {
    // Prefer the largest touching grid (or active grid if it's touching)
    const sorted = [...adjacent].sort((a, b) => {
      if (a.uid === activeGridUid) return -1;
      if (b.uid === activeGridUid) return 1;
      return b.tiles.size - a.tiles.size;
    });
    let primary = sorted[0];
    const lx = wx - gridBaseX(primary);
    const ly = wy - gridBaseY(primary);
    const nextTiles = new Map(primary.tiles);
    nextTiles.set(tileKey(lx, ly), { ...nextTile });
    primary = { ...primary, tiles: nextTiles };

    const mergedIds: number[] = [];
    if (options.autoMergeOnBridge && sorted.length > 1) {
      for (let i = 1; i < sorted.length; i++) {
        primary = mergeGridsByWorldPos(primary, sorted[i]);
        mergedIds.push(sorted[i].uid);
      }
    }

    const mergedSet = new Set(mergedIds);
    const nextGrids = grids
      .filter((g) => !mergedSet.has(g.uid))
      .map((g) => (g.uid === primary.uid ? primary : g));

    return {
      grids: nextGrids,
      activeGridUid: primary.uid,
      changed: true,
      mergedGridUids: mergedIds.length > 0 ? mergedIds : undefined,
    };
  }

  // Case 2.5: Active grid exists with 0 tiles (created via "+ New Grid" or by placing entities/decals first!)
  const emptyActive = grids.find((g) => g.uid === activeGridUid && g.tiles.size === 0);
  if (emptyActive) {
    const hasContent = emptyActive.entities.length > 0 || emptyActive.decals.length > 0;
    const updated: SerializedGridData = hasContent
      ? {
          ...emptyActive,
          tiles: new Map([[tileKey(wx - gridBaseX(emptyActive), wy - gridBaseY(emptyActive)), { ...nextTile }]]),
        }
      : {
          ...emptyActive,
          offsetX: wx,
          offsetY: wy,
          tiles: new Map([[tileKey(0, 0), { ...nextTile }]]),
        };
    return {
      grids: grids.map((g) => (g.uid === emptyActive.uid ? updated : g)),
      activeGridUid: emptyActive.uid,
      changed: true,
    };
  }

  // Case 3: Floating in EMPTY SPACE (touches 0 grids) -> RobustToolbox PlacementManager.CreateGridEntity!
  // Always creates a brand-new MapGrid at (wx, wy) with local tile (0, 0).
  const newUid = allocUid();
  const newGrid: SerializedGridData = {
    uid: newUid,
    name: `grid-${newUid}`,
    offsetX: wx,
    offsetY: wy,
    isShuttle: false,
    hasAtmos: true,
    visible: true,
    tiles: new Map([[tileKey(0, 0), { ...nextTile }]]),
    decals: [],
    entities: [],
  };

  return {
    grids: [...grids, newGrid],
    activeGridUid: newUid,
    changed: true,
    createdGridUid: newUid,
  };
}

/**
 * Apply a batch of tile placements/erasures in IMMUTABLE WORLD coordinates.
 * Orders non-space placements by 4-connected BFS starting from cells touching existing grids,
 * so drawing a connected shape (line, rect, outline, circle, flood fill) in empty space never
 * shifts coordinates per tile or fragments temporarily into separate grids.
 */
export function applyWorldTileBatch(
  grids: SerializedGridData[],
  activeGridUid: number,
  entries: Array<{ wx: number; wy: number; tile: PlacedTile | null }>,
  tileProtos: Map<string, TileProto>,
  options: { autoMergeOnBridge?: boolean } = {}
): TileOpResult {
  if (entries.length === 0) return { grids, activeGridUid, changed: false };

  // Deduplicate by world tile coordinate (last entry wins)
  const byKey = new Map<string, { wx: number; wy: number; tile: PlacedTile | null }>();
  for (const e of entries) {
    byKey.set(tileKey(e.wx, e.wy), e);
  }

  const placements = new Map<string, { wx: number; wy: number; tile: PlacedTile }>();
  const erasures: Array<{ wx: number; wy: number }> = [];
  for (const [k, e] of byKey.entries()) {
    if (e.tile && isNonSpaceTile(e.tile, tileProtos)) {
      placements.set(k, { wx: e.wx, wy: e.wy, tile: e.tile });
    } else {
      erasures.push({ wx: e.wx, wy: e.wy });
    }
  }

  // BFS-order placements so every 4-connected component grows into ONE single grid
  const orderedPlacements: Array<{ wx: number; wy: number; tile: PlacedTile }> = [];
  if (placements.size > 0) {
    const visited = new Set<string>();
    const queue: string[] = [];

    // Prefer starting from cells that touch an existing grid
    for (const [k, p] of placements.entries()) {
      const touch = findGridsTouchingTile(grids, p.wx, p.wy, tileProtos);
      if (touch.direct.length > 0 || touch.adjacent.length > 0) {
        visited.add(k);
        queue.push(k);
      }
    }

    const drainQueue = () => {
      let head = 0;
      while (head < queue.length) {
        const ck = queue[head++];
        const item = placements.get(ck)!;
        orderedPlacements.push(item);
        for (let i = 0; i < 4; i++) {
          const nk = tileKey(item.wx + DIRS[i][0], item.wy + DIRS[i][1]);
          if (placements.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            queue.push(nk);
          }
        }
      }
      queue.length = 0;
    };

    drainQueue();
    for (const k of placements.keys()) {
      if (visited.has(k)) continue;
      visited.add(k);
      queue.push(k);
      drainQueue();
    }
  }

  let curGrids = grids;
  let curActiveUid = activeGridUid;
  let changed = false;
  let createdGridUid: number | undefined;
  let removedGridUid: number | undefined;
  const mergedSet = new Set<number>();
  const splitSet = new Set<number>();

  const runOp = (wx: number, wy: number, tile: PlacedTile | null) => {
    const res = applyWorldTileOp(curGrids, curActiveUid, wx, wy, tile, tileProtos, options);
    if (!res.changed) return;
    changed = true;
    curGrids = res.grids;
    curActiveUid = res.activeGridUid;
    if (res.createdGridUid !== undefined) createdGridUid = res.createdGridUid;
    if (res.removedGridUid !== undefined) removedGridUid = res.removedGridUid;
    if (res.mergedGridUids) for (const id of res.mergedGridUids) mergedSet.add(id);
    if (res.splitGridUids) for (const id of res.splitGridUids) splitSet.add(id);
  };

  for (const p of orderedPlacements) runOp(p.wx, p.wy, p.tile);
  for (const er of erasures) runOp(er.wx, er.wy, null);

  return {
    grids: curGrids,
    activeGridUid: curActiveUid,
    changed,
    createdGridUid,
    removedGridUid,
    mergedGridUids: mergedSet.size > 0 ? Array.from(mergedSet) : undefined,
    splitGridUids: splitSet.size > 0 ? Array.from(splitSet) : undefined,
  };
}
