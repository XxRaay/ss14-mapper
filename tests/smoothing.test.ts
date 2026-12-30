import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateCornerFill, rotationIndexToRsiDir, type TileLookup } from '../src/engine/smoothing.ts';
import type { EntityProto, PlacedEntity } from '../src/types/ss14.ts';

function makeWallProto(id: string, key = 'walls', additionalKeys: string[] = []): EntityProto {
  return {
    id,
    name: id,
    rawName: id,
    suffix: null,
    category: 'walls',
    folder: '',
    spritePath: null,
    spriteState: null,
    layers: [],
    drawDepth: 0,
    placementMode: 'SnapgridCenter',
    airtight: true,
    iconSmooth: { key, additionalKeys, mode: 'Corners', base: 'solid' },
    cableVis: null,
  };
}

function makeLookup(ents: PlacedEntity[], protos: EntityProto[]): TileLookup {
  const byTile = new Map<string, PlacedEntity[]>();
  for (const e of ents) {
    const k = `${Math.round(e.x)},${Math.round(e.y)}`;
    const list = byTile.get(k) ?? [];
    list.push(e);
    byTile.set(k, list);
  }
  const pMap = new Map(protos.map((p) => [p.id, p]));
  return {
    getEntitiesAtTile: (tx, ty) => byTile.get(`${tx},${ty}`) ?? [],
    getProto: (id) => pMap.get(id),
  };
}

describe('IconSmooth & rotationIndexToRsiDir', () => {
  const wall = makeWallProto('WallSolid');
  const glass = makeWallProto('Window', 'windows');
  const rwall = makeWallProto('WallReinforced', 'rwalls', ['walls']);

  it('maps SS14 cardinal rotation indices to RSI directions', () => {
    assert.equal(rotationIndexToRsiDir(0), 'South');
    assert.equal(rotationIndexToRsiDir(1), 'West');
    assert.equal(rotationIndexToRsiDir(2), 'North');
    assert.equal(rotationIndexToRsiDir(3), 'East');
    assert.equal(rotationIndexToRsiDir(4), 'South');
    assert.equal(rotationIndexToRsiDir(-1), 'East');
  });

  it('returns [0,0,0,0] for isolated wall', () => {
    const ents: PlacedEntity[] = [{ uid: 1, protoId: 'WallSolid', x: 0, y: 0, rotation: 0 }];
    const corners = calculateCornerFill(wall, 0, 0, 0, makeLookup(ents, [wall]));
    assert.deepEqual(corners, [0, 0, 0, 0]);
  });

  it('returns [7,7,7,7] when surrounded on all 8 sides', () => {
    const ents: PlacedEntity[] = [];
    let uid = 1;
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) {
        ents.push({ uid: uid++, protoId: 'WallSolid', x, y, rotation: 0 });
      }
    }
    const corners = calculateCornerFill(wall, 0, 0, 0, makeLookup(ents, [wall]));
    assert.deepEqual(corners, [7, 7, 7, 7]);
  });

  it('computes exact N+E corner flags (NE=CCW|CW=5, NW=CW=4, SE=CCW=1, SW=0)', () => {
    const ents: PlacedEntity[] = [
      { uid: 1, protoId: 'WallSolid', x: 0, y: 0, rotation: 0 },
      { uid: 2, protoId: 'WallSolid', x: 0, y: 1, rotation: 0 }, // N
      { uid: 3, protoId: 'WallSolid', x: 1, y: 0, rotation: 0 }, // E
    ];
    const lookup = makeLookup(ents, [wall]);
    assert.deepEqual(calculateCornerFill(wall, 0, 0, 0, lookup), [5, 4, 0, 1]);
    // Rotating 180° (North=2) flips (NE,NW,SW,SE) -> (SW,SE,NE,NW)
    assert.deepEqual(calculateCornerFill(wall, 0, 0, 2, lookup), [0, 1, 5, 4]);
  });

  it('isolates different smoothKeys and honors additionalKeys', () => {
    const ents: PlacedEntity[] = [
      { uid: 1, protoId: 'WallReinforced', x: 0, y: 0, rotation: 0 },
      { uid: 2, protoId: 'Window', x: 0, y: 1, rotation: 0 }, // different key -> ignored
      { uid: 3, protoId: 'WallSolid', x: 1, y: 0, rotation: 0 }, // in additionalKeys -> connects East!
    ];
    const lookup = makeLookup(ents, [wall, glass, rwall]);
    // Only East connects -> NE=CW(4), SE=CCW(1)
    assert.deepEqual(calculateCornerFill(rwall, 0, 0, 0, lookup), [4, 0, 0, 1]);
  });

  it('supports Corvax/upstream cw1 (CornerSpriteSmoothing) with swapped 1 <-> 4 bits', () => {
    const gold: EntityProto = {
      ...wall,
      id: 'WallGold',
      iconSmooth: { key: 'walls', additionalKeys: [], mode: 'Corners', base: 'gold', cornerStyle: 'cw1' },
    };
    const ents: PlacedEntity[] = [
      { uid: 1, protoId: 'WallGold', x: 0, y: 0, rotation: 0 },
      { uid: 2, protoId: 'WallGold', x: 0, y: 1, rotation: 0 }, // N
      { uid: 3, protoId: 'WallGold', x: 1, y: 0, rotation: 0 }, // E
    ];
    // N+E with CW=1, CCW=4 -> NE=CW|CCW=5, NW=CW=1, SW=0, SE=CCW=4
    assert.deepEqual(calculateCornerFill(gold, 0, 0, 0, makeLookup(ents, [gold])), [5, 1, 0, 4]);
  });

  it('supports Corvax/upstream cardinal (CardinalCornerSpriteSmoothing) state mapping', () => {
    const solid: EntityProto = {
      ...wall,
      id: 'WallSolid',
      iconSmooth: { key: 'walls', additionalKeys: [], mode: 'Corners', base: 'wall', cornerStyle: 'cardinal' },
    };
    const ents: PlacedEntity[] = [
      { uid: 1, protoId: 'WallSolid', x: 0, y: 0, rotation: 0 },
      { uid: 2, protoId: 'WallSolid', x: 0, y: 1, rotation: 0 }, // N
      { uid: 3, protoId: 'WallSolid', x: 1, y: 0, rotation: 0 }, // E
    ];
    // N+E (no NE): NE=inner(5), NW=cw(1), SW=outer(0), SE=ccw(2)
    assert.deepEqual(calculateCornerFill(solid, 0, 0, 0, makeLookup(ents, [solid])), [5, 1, 0, 2]);
    // Surrounded on all 8 sides -> [6, 6, 6, 6]
    const all: PlacedEntity[] = [];
    let uid = 1;
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) {
        all.push({ uid: uid++, protoId: 'WallSolid', x, y, rotation: 0 });
      }
    }
    assert.deepEqual(calculateCornerFill(solid, 0, 0, 0, makeLookup(all, [solid])), [6, 6, 6, 6]);
  });
});
