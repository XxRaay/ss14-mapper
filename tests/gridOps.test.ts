import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyWorldTileBatch,
  applyWorldTileOp,
  findGridsTouchingTile,
  mergeGrids,
  mergeGridsByWorldPos,
  splitSingleGridKeepingLargest,
} from '../src/engine/gridOps.ts';
import type { PlacedTile, SerializedGridData, TileProto } from '../src/types/ss14.ts';

const tileProtos = new Map<string, TileProto>([
  ['Space', { id: 'Space', name: 'Space', rawName: 'Space', category: 'space', sprite: null, variants: 1, isSpace: true, isSubFloor: false }],
  ['FloorSteel', { id: 'FloorSteel', name: 'FloorSteel', rawName: 'FloorSteel', category: 'floors', sprite: null, variants: 1, isSpace: false, isSubFloor: false }],
  ['Plating', { id: 'Plating', name: 'Plating', rawName: 'Plating', category: 'plating', sprite: null, variants: 1, isSpace: false, isSubFloor: true }],
]);

const steel: PlacedTile = { id: 'FloorSteel', variant: 0 };

function emptyGrid(uid = 2, offsetX = 0, offsetY = 0): SerializedGridData {
  return {
    uid,
    name: `grid-${uid}`,
    offsetX,
    offsetY,
    isShuttle: false,
    hasAtmos: true,
    visible: true,
    tiles: new Map(),
    decals: [],
    entities: [],
  };
}

describe('RobustToolbox live grid operations (gridOps)', () => {
  it('creates the first grid directly at the clicked coordinate when starting with 0 grids', () => {
    const res = applyWorldTileOp([], 0, 10, -5, steel, tileProtos);
    assert.equal(res.changed, true);
    assert.equal(res.grids.length, 1);
    assert.equal(res.createdGridUid, 2);
    assert.equal(res.activeGridUid, 2);
    assert.equal(res.grids[0].offsetX, 10);
    assert.equal(res.grids[0].offsetY, -5);
    assert.equal(res.grids[0].tiles.get('0,0')?.id, 'FloorSteel');
  });

  it('immediately creates a NEW grid when placing a tile in empty space (not adjacent to any existing tile)', () => {
    const g1 = emptyGrid(2, 0, 0);
    g1.tiles.set('0,0', steel);

    // Diagonal (1,1) is NOT orthogonally adjacent in SS14 -> must create new grid!
    const diag = applyWorldTileOp([g1], 2, 1, 1, steel, tileProtos);
    assert.equal(diag.grids.length, 2);
    assert.ok(diag.createdGridUid !== undefined && diag.createdGridUid !== 2);
    assert.equal(diag.activeGridUid, diag.createdGridUid);
    const ng = diag.grids.find((g) => g.uid === diag.createdGridUid)!;
    assert.equal(ng.offsetX, 1);
    assert.equal(ng.offsetY, 1);
    assert.equal(ng.tiles.size, 1);
    assert.equal(ng.tiles.get('0,0')?.id, 'FloorSteel');

    // Orthogonal neighbor (1,0) MUST extend grid #2 instead of creating a new one!
    const ortho = applyWorldTileOp([g1], 2, 1, 0, steel, tileProtos);
    assert.equal(ortho.grids.length, 1);
    assert.equal(ortho.createdGridUid, undefined);
    assert.equal(ortho.grids[0].tiles.size, 2);
    assert.equal(ortho.grids[0].tiles.get('1,0')?.id, 'FloorSteel');
  });

  it('mirrors RobustToolbox SimpleSplit, DonutSplit, and TriSplit on erase', () => {
    // SimpleSplit: 3x1 line, erase middle (1,0) -> 2 grids (largest keeps uid 2)
    let g = emptyGrid(2);
    g.tiles.set('0,0', steel);
    g.tiles.set('1,0', steel);
    g.tiles.set('2,0', steel);
    let res = applyWorldTileOp([g], 2, 1, 0, null, tileProtos);
    assert.equal(res.grids.length, 2);
    assert.equal(res.splitGridUids?.length, 1);

    // DonutSplit: 3x3, erase center -> still 1; erase top-mid -> still 1; erase bot-mid -> 2!
    let donut = emptyGrid(2);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) donut.tiles.set(`${x},${y}`, steel);
    res = applyWorldTileOp([donut], 2, 1, 1, null, tileProtos);
    assert.equal(res.grids.length, 1);
    res = applyWorldTileOp(res.grids, 2, 1, 2, null, tileProtos);
    assert.equal(res.grids.length, 1);
    res = applyWorldTileOp(res.grids, 2, 1, 0, null, tileProtos);
    assert.equal(res.grids.length, 2);

    // TriSplit: T-shape (0,0),(1,0),(2,0),(1,1), erase (1,0) -> 3 grids!
    let tShape = emptyGrid(2);
    tShape.tiles.set('0,0', steel);
    tShape.tiles.set('1,0', steel);
    tShape.tiles.set('2,0', steel);
    tShape.tiles.set('1,1', steel);
    tShape.entities.push({ uid: 1, protoId: 'WallSolid', x: 2, y: 0, rotation: 0 });
    res = applyWorldTileOp([tShape], 2, 1, 0, null, tileProtos);
    assert.equal(res.grids.length, 3);
    // Entity on (2,0) stays attached to whichever grid owns world (2,0)!
    const owner = res.grids.find((x) => x.entities.length === 1)!;
    assert.ok(owner.tiles.has(`${Math.round(owner.entities[0].x)},${Math.round(owner.entities[0].y)}`));
  });

  it('removes a grid automatically when its last tile is erased (down to 0 grids!)', () => {
    const g1 = emptyGrid(2, 0, 0);
    g1.tiles.set('0,0', steel);
    const g2 = emptyGrid(3, 10, 0);
    g2.tiles.set('0,0', steel);

    const res1 = applyWorldTileOp([g1, g2], 3, 10, 0, null, tileProtos);
    assert.equal(res1.changed, true);
    assert.equal(res1.removedGridUid, 3);
    assert.equal(res1.grids.length, 1);
    assert.equal(res1.activeGridUid, 2);

    const res2 = applyWorldTileOp(res1.grids, 2, 0, 0, null, tileProtos);
    assert.equal(res2.changed, true);
    assert.equal(res2.removedGridUid, 2);
    assert.equal(res2.grids.length, 0);
    assert.equal(res2.activeGridUid, 0);
  });

  it('merges two grids by world position or explicit offset + rotation (mirroring GridMerge_Tests.cs)', () => {
    // Same as RobustToolbox GridMerge_Tests: two 1x3 vertical bars
    const g1 = emptyGrid(2, 0, 0);
    const g2 = emptyGrid(3, 5, 0);
    for (let y = 0; y < 3; y++) {
      g1.tiles.set(`0,${y}`, steel);
      g2.tiles.set(`0,${y}`, steel);
    }
    g2.entities.push({ uid: 1, protoId: 'WallSolid', x: 0, y: 2, rotation: 0 });
    g2.decals.push({ uid: 1, id: 'Dirt', x: 0, y: 1, color: '#FFFFFFFF', angle: 0, zIndex: 0, cleanable: true });

    // 1) Merge at relative world position -> tiles at x=0 and x=5
    const byWorld = mergeGridsByWorldPos(g1, g2);
    assert.equal(byWorld.tiles.size, 6);
    assert.ok(byWorld.tiles.has('0,0') && byWorld.tiles.has('5,2'));
    assert.equal(byWorld.entities.length, 1);
    assert.equal(byWorld.entities[0].x, 5);
    assert.equal(byWorld.entities[0].y, 2);
    assert.equal(byWorld.decals.length, 1);
    assert.equal(byWorld.decals[0].x, 5);

    // 2) Merge side-by-side with offset (-1, 0), rot 0
    const side = mergeGrids(g1, g2, -1, 0, 0);
    assert.equal(side.tiles.size, 6);
    assert.ok(side.tiles.has('-1,0') && side.tiles.has('-1,2'));

    // 3) Merge rotated 90° CW with offset (1, 3): (0,0)->(1,3), (0,2)->(3,3)
    const rot = mergeGrids(g1, g2, 1, 3, 1);
    assert.equal(rot.tiles.size, 6);
    assert.ok(rot.tiles.has('1,3') && rot.tiles.has('2,3') && rot.tiles.has('3,3'));
    assert.equal(rot.entities[0].rotation, 1);
    assert.equal(rot.decals[0].angle, 90);
  });

  it('auto-merges two separate grids when bridging them if autoMergeOnBridge=true', () => {
    const g1 = emptyGrid(2, 0, 0);
    g1.tiles.set('0,0', steel);
    const g2 = emptyGrid(3, 2, 0);
    g2.tiles.set('0,0', steel);
    g2.entities.push({ uid: 1, protoId: 'Table', x: 0, y: 0, rotation: 0 });

    const { direct, adjacent } = findGridsTouchingTile([g1, g2], 1, 0, tileProtos);
    assert.equal(direct.length, 0);
    assert.equal(adjacent.length, 2);

    // Default (false): keeps 2 grids separate (matches RobustToolbox PlacementManager)
    const noMerge = applyWorldTileOp([g1, g2], 2, 1, 0, steel, tileProtos, { autoMergeOnBridge: false });
    assert.equal(noMerge.grids.length, 2);
    assert.equal(noMerge.mergedGridUids, undefined);

    // Opt-in autoMergeOnBridge (true): glues #3 right into #2!
    const merged = applyWorldTileOp([g1, g2], 2, 1, 0, steel, tileProtos, { autoMergeOnBridge: true });
    assert.equal(merged.grids.length, 1);
    assert.deepEqual(merged.mergedGridUids, [3]);
    assert.equal(merged.grids[0].tiles.size, 3);
    assert.ok(merged.grids[0].tiles.has('0,0'));
    assert.ok(merged.grids[0].tiles.has('1,0'));
    assert.ok(merged.grids[0].tiles.has('2,0'));
    assert.equal(merged.grids[0].entities.length, 1);
    assert.equal(merged.grids[0].entities[0].x, 2);
  });

  it('splitSingleGridKeepingLargest preserves origUid, extraComponents, and childEntities on largest island', () => {
    const g = emptyGrid(8364, 0.5, 0.5);
    g.origUid = 8364;
    g.name = 'Boxstation';
    g.extraComponents = [{ type: 'BecomesStation', id: 'Boxstation' }];
    g.childEntities = [{ origUid: 77, protoId: 'Wrench', rawComponents: [] }];
    for (let x = 0; x < 5; x++) g.tiles.set(`${x},0`, steel); // 5 tiles
    g.tiles.set('10,0', steel); // 1 detached tile

    let next = 9000;
    const { primary, spawned } = splitSingleGridKeepingLargest(g, tileProtos, () => next++);
    assert.equal(primary.uid, 8364);
    assert.equal(primary.origUid, 8364);
    assert.equal(primary.extraComponents?.length, 1);
    assert.equal(primary.childEntities?.length, 1);
    assert.equal(primary.tiles.size, 5);
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0].offsetX, 10.5);
    assert.equal(spawned[0].offsetY, 0.5);
    assert.equal(spawned[0].tiles.size, 1);
  });

  it('applyWorldTileBatch keeps shapes drawn in empty space exact and 4-connected in ONE grid', () => {
    // 1) Straight vertical line of 8 tiles drawn in empty space at x=10, y=5..12
    const lineEntries = Array.from({ length: 8 }, (_, i) => ({ wx: 10, wy: 5 + i, tile: steel }));
    const lineRes = applyWorldTileBatch([], 0, lineEntries, tileProtos);
    assert.equal(lineRes.grids.length, 1);
    assert.equal(lineRes.grids[0].offsetX, 10);
    assert.equal(lineRes.grids[0].offsetY, 5);
    assert.equal(lineRes.grids[0].tiles.size, 8);
    for (let i = 0; i < 8; i++) {
      assert.ok(lineRes.grids[0].tiles.has(`0,${i}`), `Missing tile 0,${i}`);
    }

    // 2) Hollow rectangle drawn in arbitrary shuffled order in empty space -> still ONE grid!
    const rectCells = [
      { wx: 0, wy: 0, tile: steel },
      { wx: 3, wy: 3, tile: steel }, // opposite corner first!
      { wx: 1, wy: 0, tile: steel },
      { wx: 2, wy: 0, tile: steel },
      { wx: 3, wy: 0, tile: steel },
      { wx: 3, wy: 1, tile: steel },
      { wx: 3, wy: 2, tile: steel },
      { wx: 0, wy: 1, tile: steel },
      { wx: 0, wy: 2, tile: steel },
      { wx: 0, wy: 3, tile: steel },
      { wx: 1, wy: 3, tile: steel },
      { wx: 2, wy: 3, tile: steel },
    ];
    const rectRes = applyWorldTileBatch([], 0, rectCells, tileProtos);
    assert.equal(rectRes.grids.length, 1);
    assert.equal(rectRes.grids[0].tiles.size, 12);
    assert.equal(rectRes.splitGridUids, undefined);

    // 3) Starting with an existing grid far away at (100, 200), a new line at (10, 5..9) must NOT drift!
    const existing = emptyGrid(2, 100, 200);
    existing.tiles.set('0,0', steel);
    const secondLine = Array.from({ length: 5 }, (_, i) => ({ wx: 10, wy: 5 + i, tile: steel }));
    const res2 = applyWorldTileBatch([existing], 2, secondLine, tileProtos);
    assert.equal(res2.grids.length, 2);
    const added = res2.grids.find((g) => g.uid !== 2)!;
    assert.equal(added.offsetX, 10);
    assert.equal(added.offsetY, 5);
    assert.equal(added.tiles.size, 5);
    for (let i = 0; i < 5; i++) {
      assert.ok(added.tiles.has(`0,${i}`));
    }
  });
});
