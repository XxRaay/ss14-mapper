import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  isAllowedLocalHost,
  isTrustedMutatingRequest,
  PayloadTooLargeError,
  readJsonBody,
} from '../server/vite-plugin-ss14.ts';
import { SS14Repository } from '../server/ss14-loader.ts';
import { parseParallaxLayers } from '../server/ss14-parallax.ts';
import {
  buildClipboardFromSelection,
  instantiateClipboardEntities,
  rotateClipboardData,
} from '../src/engine/clipboardOps.ts';
import { applyWorldTileOp, mergeGridsByWorldPos } from '../src/engine/gridOps.ts';
import { exportSS14MapYaml, importSS14MapYaml } from '../src/engine/ss14MapIO.ts';
import { packChunk, packCoord } from '../src/engine/spatial.ts';
import { parseVvEntityYaml, serializeVvEntityYaml } from '../src/engine/vv.ts';
import type { EntityProto, PlacedEntity, SerializedGridData, TileProto } from '../src/types/ss14.ts';

describe('Server security & stream hardening', () => {
  it('validates Host header against DNS rebinding', () => {
    assert.equal(isAllowedLocalHost('localhost:5174'), true);
    assert.equal(isAllowedLocalHost('127.0.0.1:5174'), true);
    assert.equal(isAllowedLocalHost('[::1]:5174'), true);
    assert.equal(isAllowedLocalHost('localhost'), true);
    assert.equal(isAllowedLocalHost('evil.example.com'), false);
    assert.equal(isAllowedLocalHost('127.0.0.1.attacker.com:5174'), false);
    assert.equal(isAllowedLocalHost('localhost.evil.net'), false);
  });

  it('blocks CSRF on mutating API requests', () => {
    // Missing or text/plain Content-Type (HTML form / no-cors fetch)
    assert.equal(
      isTrustedMutatingRequest({ 'content-type': 'text/plain' }, true).ok,
      false
    );
    // Cross-site Sec-Fetch-Site
    assert.equal(
      isTrustedMutatingRequest(
        { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
        true
      ).ok,
      false
    );
    // External Origin
    assert.equal(
      isTrustedMutatingRequest(
        { 'content-type': 'application/json', origin: 'https://evil.example' },
        true
      ).ok,
      false
    );
    // Legitimate local request
    assert.equal(
      isTrustedMutatingRequest(
        {
          'content-type': 'application/json; charset=utf-8',
          origin: 'http://127.0.0.1:5174',
          'sec-fetch-site': 'same-origin',
        },
        true
      ).ok,
      true
    );
  });

  it('reassembles split multi-byte UTF-8 chunks and destroys oversized streams', async () => {
    // Split Cyrillic UTF-8 bytes mid-codepoint across chunks
    const payloadStr = JSON.stringify({ ss14Root: 'D:\\Игры\\space-station-14', locale: 'ru-RU' });
    const fullBuf = Buffer.from(payloadStr, 'utf-8');
    // Find first Cyrillic multi-byte byte (0xD0 / 0xD1) and split right after it
    const splitIdx = fullBuf.findIndex((b) => b === 0xd0 || b === 0xd1) + 1;
    assert.ok(splitIdx > 1);

    const mockReq = Object.assign(new EventEmitter(), { destroyed: false, destroy() { this.destroyed = true; } });
    const p = readJsonBody(mockReq as any, 1024);
    mockReq.emit('data', fullBuf.subarray(0, splitIdx));
    mockReq.emit('data', fullBuf.subarray(splitIdx));
    mockReq.emit('end');
    const parsed = await p;
    assert.equal(parsed.ss14Root, 'D:\\Игры\\space-station-14');

    // Oversized body immediately destroys stream and rejects with PayloadTooLargeError
    const bigReq = Object.assign(new EventEmitter(), { destroyed: false, destroy() { this.destroyed = true; } });
    const pBig = readJsonBody(bigReq as any, 32);
    bigReq.emit('data', Buffer.alloc(64, 0x61));
    await assert.rejects(pBig, PayloadTooLargeError);
    assert.equal(bigReq.destroyed, true);
  });

  it('restricts resolveTextureFile to image extensions and blocks parallax configPath traversal', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ss14-sec-ext-'));
    try {
      const resDir = path.join(tmpRoot, 'Resources');
      const texDir = path.join(resDir, 'Textures');
      fs.mkdirSync(texDir, { recursive: true });
      fs.writeFileSync(path.join(texDir, 'sprite.png'), 'pngdata');
      fs.writeFileSync(path.join(texDir, 'meta.json'), '{}');
      fs.writeFileSync(path.join(tmpRoot, 'outside.toml'), '[[layers]]\ntype = "clear"\ncolor = "#123456"\n');

      const repo = new SS14Repository(tmpRoot, 'en-US', tmpRoot);
      assert.ok(repo.resolveTextureFile('sprite.png')?.endsWith('sprite.png'));
      // Non-image files must not be served by /api/tex/
      assert.equal(repo.resolveTextureFile('meta.json'), null);

      // Parallax configPath traversal outside Resources/ must be rejected
      const layers = parseParallaxLayers(
        tmpRoot,
        [{ slowness: 0.5, texture: { configPath: '../outside.toml' } }],
        new Map()
      );
      assert.equal(layers.length, 0);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('Engine & Map I/O regression fixes', () => {
  const tileProtos = new Map<string, TileProto>([
    ['Space', { id: 'Space', name: 'Space', rawName: 'Space', category: 'space', variants: 1, isSpace: true, isSubfloor: false }],
    ['FloorSteel', { id: 'FloorSteel', name: 'FloorSteel', rawName: 'FloorSteel', category: 'floors', sprite: 'Tiles/steel.png', variants: 1, isSpace: false, isSubfloor: false }],
  ]);
  const entityProtos = new Map<string, EntityProto>();

  it('preserves entity components, missingComponents, and remaps internal DeviceLinkSource links on clipboard copy/paste', () => {
    const entities: PlacedEntity[] = [
      {
        uid: 10,
        protoId: 'SignalButton',
        x: 1,
        y: 2,
        rotation: 0,
        rawRotRad: 0.5,
        rawComponents: [
          {
            type: 'DeviceLinkSource',
            linkedPorts: {
              '11': [{ source: 'Pressed', sink: 'Toggle' }],
              '999': [{ source: 'Pressed', sink: 'ExternalOnly' }],
            },
          },
        ],
      },
      {
        uid: 11,
        protoId: 'Airlock',
        x: 2,
        y: 2,
        rotation: 1,
        rawComponents: [{ type: 'AccessReader', access: [['Command']] }, { type: 'DeviceLinkSink' }],
        missingComponents: ['DoorBolt'],
      },
    ];

    const cb = buildClipboardFromSelection({ x0: 1, y0: 2, x1: 2, y1: 2 }, new Map(), [], entities);
    let nextUid = 50;
    const pasted = instantiateClipboardEntities(cb.entities, () => nextUid++);

    assert.equal(pasted.length, 2);
    assert.equal(pasted[0].uid, 50);
    assert.equal(pasted[1].uid, 51);
    // Internal link 10 -> 11 remapped to 50 -> 51; external link to 999 stripped!
    const dls = pasted[0].rawComponents?.find((c) => c.type === 'DeviceLinkSource');
    assert.deepEqual(dls?.linkedPorts, { '51': [{ source: 'Pressed', sink: 'Toggle' }] });
    // AccessReader and missingComponents preserved on pasted airlock!
    assert.deepEqual(pasted[1].rawComponents?.find((c) => c.type === 'AccessReader')?.access, [['Command']]);
    assert.deepEqual(pasted[1].missingComponents, ['DoorBolt']);

    // Rotating clipboard clears non-cardinal rawRotRad on rotatable entities
    const rotated = rotateClipboardData(cb, entityProtos);
    assert.equal(rotated.entities[0].ent.rawRotRad, undefined);
  });

  it('remaps DeviceLinkSource.linkedPorts when merging two grids with overlapping local entity UIDs', () => {
    const gridA: SerializedGridData = {
      uid: 2,
      name: 'gridA',
      offsetX: 0,
      offsetY: 0,
      isShuttle: false,
      hasAtmos: true,
      visible: true,
      tiles: new Map([['0,0', { id: 'FloorSteel', variant: 0 }]]),
      decals: [],
      entities: [
        { uid: 1, protoId: 'CrateA', x: 0, y: 0, rotation: 0 },
        { uid: 2, protoId: 'LockerA', x: 0, y: 0, rotation: 0 },
      ],
    };
    const gridB: SerializedGridData = {
      uid: 3,
      name: 'gridB',
      offsetX: 4,
      offsetY: 0,
      isShuttle: false,
      hasAtmos: true,
      visible: true,
      tiles: new Map([['0,0', { id: 'FloorSteel', variant: 0 }]]),
      decals: [],
      entities: [
        {
          uid: 1,
          protoId: 'ButtonB',
          x: 0,
          y: 0,
          rotation: 0,
          rawComponents: [
            { type: 'DeviceLinkSource', linkedPorts: { '2': [{ source: 'Pressed', sink: 'Open' }] } },
          ],
        },
        {
          uid: 2,
          protoId: 'DoorB',
          x: 0,
          y: 0,
          rotation: 0,
          rawComponents: [{ type: 'DeviceLinkSink' }],
        },
      ],
    };

    const merged = mergeGridsByWorldPos(gridA, gridB);
    const btnB = merged.entities.find((e) => e.protoId === 'ButtonB')!;
    const doorB = merged.entities.find((e) => e.protoId === 'DoorB')!;
    assert.notEqual(doorB.uid, 2); // DoorB received new UID 4
    const dls = btnB.rawComponents?.find((c) => c.type === 'DeviceLinkSource');
    assert.deepEqual(dls?.linkedPorts, { [String(doorB.uid)]: [{ source: 'Pressed', sink: 'Open' }] });
  });

  it('populates an empty active starter grid instead of orphaning pre-placed entities', () => {
    const starterGrid: SerializedGridData = {
      uid: 2,
      name: 'grid-2',
      offsetX: 0,
      offsetY: 0,
      isShuttle: false,
      hasAtmos: true,
      visible: true,
      tiles: new Map(),
      decals: [],
      entities: [{ uid: 1, protoId: 'WallSolid', x: 5, y: -3, rotation: 0 }],
    };

    const res = applyWorldTileOp([starterGrid], 2, 5, -3, { id: 'FloorSteel', variant: 0 }, tileProtos);
    assert.equal(res.changed, true);
    assert.equal(res.grids.length, 1);
    assert.equal(res.activeGridUid, 2);
    assert.equal(res.grids[0].entities.length, 1);
    assert.equal(res.grids[0].tiles.get('5,-3')?.id, 'FloorSteel');
  });

  it('preserves string types for numeric/boolean-like YAML scalars and exports valid empty Grid YAML', () => {
    const emptyGridExport = exportSS14MapYaml([], {
      category: 'Grid',
      fixGridAtmos: false,
      entityProtos,
      tileProtos,
    });
    assert.ok(emptyGridExport.yaml.includes('entities: []'));
    const parsedEmpty = importSS14MapYaml(emptyGridExport.yaml, { entityProtos, tileProtos });
    assert.equal(parsedEmpty.grids.length, 0);

    const grid: SerializedGridData = {
      uid: 2,
      name: '123',
      offsetX: 0,
      offsetY: 0,
      isShuttle: false,
      hasAtmos: false,
      visible: true,
      tiles: new Map([['0,0', { id: 'FloorSteel', variant: 0 }]]),
      decals: [],
      entities: [
        {
          uid: 1,
          protoId: 'Paper',
          x: 0,
          y: 0,
          rotation: 0,
          rawComponents: [
            {
              type: 'Label',
              currentLabel: '007',
              boolText: 'true',
              nullText: 'null',
              yesText: 'yes',
            },
          ],
        },
      ],
    };

    const exp = exportSS14MapYaml([grid], { category: 'Map', fixGridAtmos: false, entityProtos, tileProtos });
    const re = importSS14MapYaml(exp.yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(re.grids[0].name, '123');
    const lbl = re.grids[0].entities[0].rawComponents?.find((c) => c.type === 'Label')!;
    assert.strictEqual(lbl.currentLabel, '007');
    assert.strictEqual(lbl.boolText, 'true');
    assert.strictEqual(lbl.nullText, 'null');
    assert.strictEqual(lbl.yesText, 'yes');
  });

  it('round-trips VV entity YAML cleanly when missingComponents is non-empty', () => {
    const yaml = serializeVvEntityYaml(
      [{ type: 'Label', currentLabel: 'Bridge' }],
      ['WarpPoint', 'AccessReader']
    );
    const parsed = parseVvEntityYaml(yaml);
    assert.deepEqual(parsed.components, [{ type: 'Label', currentLabel: 'Bridge' }]);
    assert.deepEqual(parsed.missingComponents, ['WarpPoint', 'AccessReader']);
  });

  it('packs large 26-bit signed coordinates without 16-bit wrap-around collisions', () => {
    assert.notEqual(packCoord(0, 0), packCoord(65536, 0));
    assert.notEqual(packCoord(-40000, 120000), packCoord(25536, -10768));
    assert.notEqual(packChunk(-50000, 50000), packChunk(15536, -15536));
  });
});
