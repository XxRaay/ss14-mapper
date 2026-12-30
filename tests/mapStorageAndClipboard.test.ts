import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deserializeSavedMap, serializeSavedMap } from '../src/engine/mapStorage.ts';
import { MAX_HISTORY_LENGTH, pushHistoryEntry, type HistoryEntry } from '../src/engine/history.ts';
import { buildClipboardFromSelection, rotateClipboardData } from '../src/engine/clipboardOps.ts';
import { SS14Repository } from '../server/ss14-loader.ts';
import type { EntityProto, SerializedGridData } from '../src/types/ss14.ts';

describe('mapStorage serialization', () => {
  it('preserves origUid, extraComponents, and childEntities across v2 round-trip', () => {
    const grids: SerializedGridData[] = [
      {
        uid: 42,
        name: 'station',
        offsetX: 1.5,
        offsetY: -2.25,
        isShuttle: false,
        hasAtmos: true,
        visible: true,
        origUid: 9001,
        extraComponents: [{ type: 'BecomesStation', id: 'Box' }],
        childEntities: [{ origUid: 777, protoId: 'GridChildTest', rawComponents: [{ type: 'Transform' }] }],
        tiles: new Map([['0,0', { id: 'FloorSteel', variant: 2 }]]),
        decals: [{ uid: 1, id: 'Warning', x: 0, y: 0, color: '#FFFFFFFF', angle: 90, zIndex: 1, cleanable: true }],
        entities: [{ uid: 10, protoId: 'WallSolid', x: 0, y: 0, rotation: 0 }],
      },
    ];

    const raw = serializeSavedMap(42, grids, 11, 2);
    const jsonRoundTrip = JSON.parse(JSON.stringify(raw));
    const restored = deserializeSavedMap(jsonRoundTrip);

    assert.ok(restored);
    assert.equal(restored.activeGridUid, 42);
    assert.equal(restored.nextUid, 11);
    assert.equal(restored.nextDecalUid, 2);
    assert.equal(restored.grids.length, 1);

    const g = restored.grids[0];
    assert.equal(g.origUid, 9001);
    assert.deepEqual(g.extraComponents, [{ type: 'BecomesStation', id: 'Box' }]);
    assert.deepEqual(g.childEntities, [
      { origUid: 777, protoId: 'GridChildTest', rawComponents: [{ type: 'Transform' }] },
    ]);
    assert.deepEqual(g.tiles.get('0,0'), { id: 'FloorSteel', variant: 2 });
    assert.equal(g.decals.length, 1);
    assert.equal(g.entities.length, 1);
  });

  it('migrates legacy v1 single-grid payload and ignores corrupted values', () => {
    assert.equal(deserializeSavedMap(null), null);
    assert.equal(deserializeSavedMap({ v: 99 }), null);

    const restored = deserializeSavedMap({
      v: 1,
      tiles: [['1,2', { id: 'Plating', variant: 0 }]],
      decals: [],
      entities: [],
      nextUid: 5,
      nextDecalUid: 3,
    });
    assert.ok(restored);
    assert.equal(restored.grids.length, 1);
    assert.deepEqual(restored.grids[0].tiles.get('1,2'), { id: 'Plating', variant: 0 });
    assert.equal(restored.nextUid, 5);
    assert.equal(restored.nextDecalUid, 3);
  });
});

describe('history helper', () => {
  it('caps stack length at MAX_HISTORY_LENGTH', () => {
    const stack: HistoryEntry[] = [];
    for (let i = 0; i < MAX_HISTORY_LENGTH + 15; i++) {
      pushHistoryEntry(stack, { kind: 'tile', key: `${i},0`, prev: undefined, next: { id: 'Plating', variant: 0 } });
    }
    assert.equal(stack.length, MAX_HISTORY_LENGTH);
    assert.equal(stack[0].kind, 'tile');
    assert.equal((stack[0] as Extract<HistoryEntry, { kind: 'tile' }>).key, '15,0');
  });
});

describe('clipboardOps', () => {
  it('builds selection clipboard and rotates 90 deg CW honoring noRot', () => {
    const tiles = new Map([
      ['0,0', { id: 'FloorSteel', variant: 0 }],
      ['2,0', { id: 'Plating', variant: 1 }],
    ]);
    const decals = [{ uid: 1, id: 'Arrow', x: 1, y: 0, color: '#FFFFFF', angle: 0, zIndex: 0, cleanable: false }];
    const entities = [
      { uid: 1, protoId: 'RotatableEnt', x: 0, y: 0, rotation: 1 },
      { uid: 2, protoId: 'FixedEnt', x: 2, y: 0, rotation: 0 },
    ];
    const protoMap = new Map<string, EntityProto>([
      ['FixedEnt', { id: 'FixedEnt', noRot: true } as EntityProto],
      ['RotatableEnt', { id: 'RotatableEnt', noRot: false } as EntityProto],
    ]);

    const cb = buildClipboardFromSelection({ x0: 0, y0: 0, x1: 2, y1: 1 }, tiles, decals, entities);
    assert.equal(cb.width, 3);
    assert.equal(cb.height, 2);
    assert.equal(cb.tiles.length, 2);
    assert.equal(cb.decals.length, 1);
    assert.equal(cb.entities.length, 2);

    const rot = rotateClipboardData(cb, protoMap);
    assert.equal(rot.width, 2);
    assert.equal(rot.height, 3);
    assert.equal(rot.decals[0].dec.angle, 90);
    const rEnt = rot.entities.find((e) => e.ent.protoId === 'RotatableEnt')!;
    const fEnt = rot.entities.find((e) => e.ent.protoId === 'FixedEnt')!;
    assert.equal(rEnt.ent.rotation, 2);
    assert.equal(fEnt.ent.rotation, 0);
  });
});

describe('SS14Repository path traversal hardening', () => {
  it('blocks sibling prefix collision, null bytes, and malformed URI encoding', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ss14-loader-sec-'));
    try {
      const texDir = path.join(tmpRoot, 'Resources', 'Textures');
      const siblingDir = path.join(tmpRoot, 'Resources', 'Textures_secret');
      fs.mkdirSync(texDir, { recursive: true });
      fs.mkdirSync(siblingDir, { recursive: true });
      const okFile = path.join(texDir, 'ok.png');
      const secretFile = path.join(siblingDir, 'leak.png');
      fs.writeFileSync(okFile, 'ok');
      fs.writeFileSync(secretFile, 'secret');
      fs.writeFileSync(path.join(siblingDir, 'meta.json'), JSON.stringify({ size: { x: 32, y: 32 }, states: [] }));

      const repo = new SS14Repository(tmpRoot, 'en-US', tmpRoot);
      assert.equal(repo.resolveTextureFile('ok.png'), okFile);
      assert.equal(repo.resolveTextureFile('../Textures_secret/leak.png'), null);
      assert.equal(repo.resolveTextureFile('%E0%A4%A'), null);
      assert.equal(repo.resolveTextureFile('ok.png%00.txt'), null);
      assert.equal(repo.getRsiMeta('../Textures_secret'), null);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('SS14Repository modern IconSmooth & YAML flow indentation', () => {
  it('parses Corvax/upstream IconSmooth.states tags and multiline flow masks', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ss14-loader-smooth-'));
    try {
      const protoDir = path.join(tmpRoot, 'Resources', 'Prototypes', 'Entities', 'Structures', 'Walls');
      fs.mkdirSync(protoDir, { recursive: true });
      fs.mkdirSync(path.join(tmpRoot, 'Resources', 'Textures'), { recursive: true });
      fs.writeFileSync(
        path.join(protoDir, 'walls.yml'),
        [
          '- type: entity',
          '  id: WallTestCardinal',
          '  name: test cardinal wall',
          '  components:',
          '  - type: Sprite',
          '    sprite: Structures/Walls/solid.rsi',
          '  - type: IconSmooth',
          '    key: walls',
          '    states:',
          '    - !type:CardinalCornerSpriteSmoothing',
          '      mask: [ walls ]',
          '      altMask: [',
          '        windows,',
          '        walls-marble,',
          '      ]',
          '      base: wall',
          '- type: entity',
          '  id: WallTestDiag',
          '  name: test diag wall',
          '  components:',
          '  - type: Sprite',
          '    sprite: Structures/Walls/shuttle-diagonal.rsi',
          '  - type: IconSmooth',
          '    key: walls',
          '    states:',
          '    - !type:DiagonalSpriteSmoothing',
          '      mask: [ walls, windows ]',
          '      base: state',
          '- type: entity',
          '  id: PuddleTestDir',
          '  name: test dir puddle',
          '  components:',
          '  - type: Sprite',
          '    sprite: Fluids/puddle.rsi',
          '  - type: IconSmooth',
          '    key: puddles',
          '    states:',
          '    - !type:DirectionSpriteSmoothing',
          '      mask: [ walls, puddles ]',
          '      base: splat',
          '- type: entity',
          '  id: FoamTestEdge',
          '  name: test edge foam',
          '  components:',
          '  - type: Sprite',
          '    sprite: Effects/foam.rsi',
          '  - type: IconSmooth',
          '    key: foam',
          '    states:',
          '    - !type:EdgeSpriteSmoothing',
          '      mask: [ foam, walls ]',
          '      base: foam-',
          '- type: entity',
          '  id: AirlockTestKeyOnly',
          '  name: test key-only airlock',
          '  components:',
          '  - type: Sprite',
          '    sprite: Structures/Doors/Airlocks/Standard/airlock-external.rsi',
          '  - type: IconSmooth',
          '    key: doors',
          '',
        ].join('\n')
      );

      const repo = new SS14Repository(tmpRoot, 'en-US', tmpRoot);
      const idx = repo.getIndex(true);
      assert.equal(idx.stats.errors, 0);

      const cardinal = idx.entities.find((e) => e.id === 'WallTestCardinal');
      assert.deepEqual(cardinal?.iconSmooth, {
        mode: 'Corners',
        key: 'walls',
        additionalKeys: ['windows', 'walls-marble'],
        base: 'wall',
        shader: undefined,
        cornerStyle: 'cardinal',
      });

      const diag = idx.entities.find((e) => e.id === 'WallTestDiag');
      assert.equal(diag?.iconSmooth?.mode, 'Diagonal');
      assert.equal(diag?.iconSmooth?.base, 'state');

      const dir = idx.entities.find((e) => e.id === 'PuddleTestDir');
      assert.equal(dir?.iconSmooth?.mode, 'CardinalFlags');
      assert.equal(dir?.iconSmooth?.base, 'splat');

      const edge = idx.entities.find((e) => e.id === 'FoamTestEdge');
      assert.equal(edge?.iconSmooth?.mode, 'NoSprite');
      assert.equal(edge?.iconSmooth?.base, 'foam-');

      const airlock = idx.entities.find((e) => e.id === 'AirlockTestKeyOnly');
      assert.equal(airlock?.iconSmooth?.mode, 'NoSprite');
      assert.equal(airlock?.iconSmooth?.key, 'doors');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
