import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { coordHashRng, getShapeCells, pickWeighted } from '../src/engine/shapes.ts';
import { computeTileFloodFill } from '../src/engine/floodfill.ts';
import type { EntityProto, PlacedEntity, PlacedTile } from '../src/types/ss14.ts';

const wallProto: EntityProto = {
  id: 'WallSolid',
  name: 'Wall',
  rawName: 'Wall',
  suffix: null,
  category: 'walls',
  folder: '',
  spritePath: null,
  spriteState: null,
  layers: [],
  drawDepth: 0,
  placementMode: 'SnapgridCenter',
  airtight: true,
  iconSmooth: null,
  cableVis: null,
};

describe('shapes & RNG', () => {
  it('builds filled and outlined rectangles', () => {
    assert.equal(getShapeCells('rect-fill', 0, 0, 3, 2).length, 12);
    assert.equal(getShapeCells('rect-outline', 0, 0, 3, 2).length, 10);
    // Reversed corners produce identical counts
    assert.equal(getShapeCells('rect-fill', 3, 2, 0, 0).length, 12);
  });

  it('builds Bresenham lines (single, horizontal, diagonal)', () => {
    assert.deepEqual(getShapeCells('line', 5, 5, 5, 5), [{ x: 5, y: 5 }]);
    assert.equal(getShapeCells('line', 0, 0, 4, 0).length, 5);
    assert.equal(getShapeCells('line', 0, 0, 4, 4).length, 5);
  });

  it('builds filled and outlined circles', () => {
    const filled = getShapeCells('circle-fill', 0, 0, 4, 4);
    const outline = getShapeCells('circle-outline', 0, 0, 4, 4);
    assert.ok(filled.length > outline.length);
    assert.ok(outline.length > 0);
  });

  it('coordHashRng is deterministic and bounded in [0, 1)', () => {
    const a = coordHashRng(42, 10, -20);
    const b = coordHashRng(42, 10, -20);
    const c = coordHashRng(43, 10, -20);
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.ok(a >= 0 && a < 1);
  });

  it('pickWeighted handles empty, zero-weight, and weighted items', () => {
    assert.equal(pickWeighted([], 0.5), null);
    const items = [
      { id: 'a', weight: 1 },
      { id: 'b', weight: 9 },
    ];
    assert.equal(pickWeighted(items, 0.05)?.id, 'a');
    assert.equal(pickWeighted(items, 0.5)?.id, 'b');
    assert.equal(pickWeighted([{ id: 'z', weight: 0 }], 0.5)?.id, 'z');
  });
});

describe('computeTileFloodFill', () => {
  it('fills an enclosed room and stops at airtight walls', () => {
    const tiles = new Map<string, PlacedTile>();
    const entityByTile = new Map<string, PlacedEntity[]>();
    const protos = new Map([['WallSolid', wallProto]]);

    for (let y = 0; y <= 4; y++) {
      for (let x = 0; x <= 4; x++) {
        tiles.set(`${x},${y}`, { id: 'FloorSteel', variant: 0 });
        if (x === 0 || x === 4 || y === 0 || y === 4) {
          entityByTile.set(`${x},${y}`, [{ uid: x * 10 + y, protoId: 'WallSolid', x, y, rotation: 0 }]);
        }
      }
    }

    const res = computeTileFloodFill(2, 2, tiles, entityByTile, protos);
    assert.equal(res.truncated, false);
    assert.equal(res.cells.length, 9); // 3x3 interior!
  });

  it('stops at tile type boundary and returns empty if starting on a wall', () => {
    const tiles = new Map<string, PlacedTile>([
      ['0,0', { id: 'FloorSteel', variant: 0 }],
      ['1,0', { id: 'FloorSteel', variant: 0 }],
      ['2,0', { id: 'Plating', variant: 0 }],
    ]);
    const entityByTile = new Map<string, PlacedEntity[]>([
      ['9,9', [{ uid: 1, protoId: 'WallSolid', x: 9, y: 9, rotation: 0 }]],
    ]);
    const protos = new Map([['WallSolid', wallProto]]);

    assert.equal(computeTileFloodFill(0, 0, tiles, entityByTile, protos).cells.length, 2);
    assert.equal(computeTileFloodFill(9, 9, tiles, entityByTile, protos).cells.length, 0);
  });

  it('truncates cleanly at maxCells bound', () => {
    const tiles = new Map<string, PlacedTile>();
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) {
        tiles.set(`${x},${y}`, { id: 'FloorSteel', variant: 0 });
      }
    }
    const res = computeTileFloodFill(10, 10, tiles, new Map(), new Map(), 25);
    assert.equal(res.truncated, true);
    assert.equal(res.cells.length, 25);
  });
});
