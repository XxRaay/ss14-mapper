import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { splitGridIntoConnectedIslands } from '../src/engine/gridSplit.ts';
import { importSS14MapYaml } from '../src/engine/ss14MapIO.ts';
import type { PlacedTile, SerializedGridData, TileProto } from '../src/types/ss14.ts';

const spaceTileProto: TileProto = {
  id: 'Space',
  name: 'Space',
  rawName: 'Space',
  category: 'space',
  sprite: null,
  variants: 1,
  isSpace: true,
  isSubFloor: false,
};

const steelTileProto: TileProto = {
  id: 'FloorSteel',
  name: 'Steel Floor',
  rawName: 'Steel Floor',
  category: 'floors',
  sprite: null,
  variants: 1,
  isSpace: false,
  isSubFloor: false,
};

const tileProtos = new Map<string, TileProto>([
  ['Space', spaceTileProto],
  ['FloorSteel', steelTileProto],
]);

function makeRectTiles(x0: number, y0: number, x1: number, y1: number, id = 'FloorSteel'): Map<string, PlacedTile> {
  const m = new Map<string, PlacedTile>();
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      m.set(`${x},${y}`, { id, variant: 0 });
    }
  }
  return m;
}

function makeGrid(overrides: Partial<SerializedGridData>): SerializedGridData {
  return {
    uid: 2,
    name: 'test-grid',
    offsetX: 0,
    offsetY: 0,
    isShuttle: false,
    hasAtmos: true,
    visible: true,
    tiles: new Map(),
    decals: [],
    entities: [],
    ...overrides,
  };
}

describe('splitGridIntoConnectedIslands', () => {
  it('returns empty grid unchanged', () => {
    const g = makeGrid({ uid: 7, name: 'empty', offsetX: 3.5, offsetY: -1.25 });
    const out = splitGridIntoConnectedIslands([g], tileProtos);
    assert.equal(out.length, 1);
    assert.equal(out[0].uid, 7);
    assert.equal(out[0].offsetX, 3.5);
    assert.equal(out[0].offsetY, -1.25);
  });

  it('keeps a single connected island completely untouched (preserving metadata)', () => {
    const tiles = makeRectTiles(-5, -5, 5, 5);
    const g = makeGrid({
      uid: 8364,
      origUid: 8364,
      name: 'Boxstation',
      offsetX: 0.50032806,
      offsetY: 0.50115013,
      tiles,
      extraComponents: [{ type: 'BecomesStation', id: 'Boxstation' }],
      childEntities: [{ origUid: 99, protoId: 'BoxLethalshot', rawComponents: [] }],
      entities: [{ uid: 1, protoId: 'WallReinforced', x: 0, y: 0, rotation: 0 }],
    });

    const out = splitGridIntoConnectedIslands([g], tileProtos);
    assert.equal(out.length, 1);
    assert.equal(out[0].uid, 8364);
    assert.equal(out[0].origUid, 8364);
    assert.equal(out[0].offsetX, 0.50032806);
    assert.equal(out[0].offsetY, 0.50115013);
    assert.equal(out[0].extraComponents?.length, 1);
    assert.equal(out[0].childEntities?.length, 1);
    assert.equal(out[0].tiles.size, 121);
  });

  it('splits two disconnected boxes + one diagonal tile into 3 separate grids (4-connected)', () => {
    const tiles = new Map<string, PlacedTile>([
      ...makeRectTiles(0, 0, 2, 2), // 9 tiles
      ...makeRectTiles(10, 10, 11, 11), // 4 tiles
      ['3,3', { id: 'FloorSteel', variant: 0 }], // diagonal to (2,2) -> MUST be separate grid in SS14!
    ]);

    const g = makeGrid({
      uid: 2,
      name: 'main',
      offsetX: 0.25,
      offsetY: -0.75,
      tiles,
      entities: [
        { uid: 1, protoId: 'WallSolid', x: 1, y: 1, rotation: 0 },
        { uid: 2, protoId: 'WallSolid', x: 10, y: 11, rotation: 0 },
        { uid: 3, protoId: 'CableHV', x: 3, y: 3, rotation: 0 },
      ],
      decals: [
        { uid: 1, id: 'Dirt', x: 1, y: 1, color: '#FFFFFFFF', angle: 0, zIndex: 0, cleanable: true },
        { uid: 2, id: 'Dirt', x: 11, y: 10, color: '#FFFFFFFF', angle: 0, zIndex: 0, cleanable: true },
      ],
    });

    const out = splitGridIntoConnectedIslands([g], tileProtos);
    assert.equal(out.length, 3);
    assert.deepEqual(
      out.map((x) => x.tiles.size),
      [9, 4, 1]
    );
    // Exact fractional offsets shifted by integer minX/minY
    assert.equal(out[0].offsetX, 0.25);
    assert.equal(out[0].offsetY, -0.75);
    assert.equal(out[1].offsetX, 10.25);
    assert.equal(out[1].offsetY, 9.25);
    assert.equal(out[2].offsetX, 3.25);
    assert.equal(out[2].offsetY, 2.25);
    // Entities & decals moved into local coords of owning island
    assert.equal(out[0].entities.length, 1);
    assert.equal(out[1].entities.length, 1);
    assert.equal(out[1].entities[0].x, 0);
    assert.equal(out[1].entities[0].y, 1);
    assert.equal(out[2].entities.length, 1);
    assert.equal(out[2].entities[0].x, 0);
    assert.equal(out[2].entities[0].y, 0);
    assert.equal(out[0].decals.length, 1);
    assert.equal(out[1].decals.length, 1);
  });

  it('regression: fractional offsets on large negative coordinates NEVER shatter a single grid', () => {
    const tiles = makeRectTiles(-82, -103, 95, -80); // wide span crossing negative & positive X and negative Y
    const g = makeGrid({
      uid: 8364,
      offsetX: 0.50032806,
      offsetY: 0.50115013,
      tiles,
      entities: [
        { uid: 1, protoId: 'CableApcExtension', x: -7, y: -90, rotation: 0 },
        { uid: 2, protoId: 'CableMV', x: 0, y: -90, rotation: 0 },
        { uid: 3, protoId: 'WallReinforced', x: 50, y: -90, rotation: 0 },
      ],
    });

    const out = splitGridIntoConnectedIslands([g], tileProtos);
    assert.equal(out.length, 1);
    for (const k of out[0].tiles.keys()) {
      const [tx, ty] = k.split(',').map(Number);
      assert.ok(Number.isInteger(tx) && Number.isInteger(ty), `Non-integer tile key: ${k}`);
    }
    for (const e of out[0].entities) {
      assert.ok(out[0].tiles.has(`${Math.round(e.x)},${Math.round(e.y)}`), `Entity landed on space: ${e.protoId}`);
    }
  });

  it('never merges or leaks entities across separate input grids', () => {
    const g1 = makeGrid({
      uid: 2,
      name: 'station',
      offsetX: 0.5,
      offsetY: 0.5,
      tiles: makeRectTiles(0, 0, 3, 3),
      entities: [{ uid: 1, protoId: 'WallSolid', x: 1, y: 1, rotation: 0 }],
    });
    const g2 = makeGrid({
      uid: 3,
      name: 'shuttle',
      offsetX: 0.5,
      offsetY: 0.5, // overlapping coords on a separate grid!
      tiles: makeRectTiles(0, 0, 1, 1),
      entities: [{ uid: 2, protoId: 'Table', x: 0, y: 0, rotation: 0 }],
    });

    const out = splitGridIntoConnectedIslands([g1, g2], tileProtos);
    assert.equal(out.length, 2);
    assert.equal(out[0].tiles.size, 16);
    assert.equal(out[0].entities[0].protoId, 'WallSolid');
    assert.equal(out[1].tiles.size, 4);
    assert.equal(out[1].entities[0].protoId, 'Table');
  });

  it('assigns stray entity/decal on space near island to the closest island', () => {
    const tiles = new Map<string, PlacedTile>([
      ...makeRectTiles(0, 0, 2, 2),
      ...makeRectTiles(20, 20, 21, 21),
    ]);
    const g = makeGrid({
      tiles,
      entities: [{ uid: 1, protoId: 'AirlockGlass', x: 22, y: 20, rotation: 0 }],
      decals: [{ uid: 1, id: 'Dirt', x: -1, y: 0, color: '#FFFFFFFF', angle: 0, zIndex: 0, cleanable: false }],
    });

    const out = splitGridIntoConnectedIslands([g], tileProtos);
    assert.equal(out.length, 2);
    assert.equal(out[1].entities.length, 1);
    assert.equal(out[0].decals.length, 1);
  });

  it('ignores Space tiles during island detection', () => {
    const tiles = new Map<string, PlacedTile>([
      ['0,0', { id: 'FloorSteel', variant: 0 }],
      ['1,0', { id: 'Space', variant: 0 }],
      ['2,0', { id: 'FloorSteel', variant: 0 }],
    ]);
    const out = splitGridIntoConnectedIslands([makeGrid({ tiles })], tileProtos);
    assert.equal(out.length, 2);
    assert.equal(out[0].tiles.size, 1);
    assert.equal(out[1].tiles.size, 1);
  });

  const ss14Root = process.env.SS14_ROOT || '';
  const boxPath = ss14Root ? `${ss14Root}/Resources/Maps/box.yml` : '';
  it('real SS14 box.yml stays exactly 2 grids with 0 lost tiles/cables/walls', { skip: !boxPath || !fs.existsSync(boxPath) }, () => {
    const raw = fs.readFileSync(boxPath, 'utf8');
    const imp = importSS14MapYaml(raw, { entityProtos: new Map(), tileProtos, fixGridAtmos: true });
    const split = splitGridIntoConnectedIslands(imp.grids, tileProtos);
    assert.equal(split.length, 2);
    let nonInt = 0;
    let cablesOnSpace = 0;
    let wallsOnSpace = 0;
    for (const g of split) {
      for (const k of g.tiles.keys()) {
        const [x, y] = k.split(',').map(Number);
        if (!Number.isInteger(x) || !Number.isInteger(y)) nonInt++;
      }
      for (const e of g.entities) {
        if (!g.tiles.has(`${Math.round(e.x)},${Math.round(e.y)}`)) {
          if (/^Cable/.test(e.protoId)) cablesOnSpace++;
          if (/^Wall/.test(e.protoId)) wallsOnSpace++;
        }
      }
    }
    assert.equal(nonInt, 0);
    assert.equal(cablesOnSpace, 0);
    assert.equal(wallsOnSpace, 0);
  });
});
