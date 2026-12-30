import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildGridSpatialCache, packChunk, packCoord, toChunk } from '../src/engine/spatial.ts';
import { getMessages, localeToUiLang } from '../src/i18n.ts';
import type { EntityProto } from '../src/types/ss14.ts';

describe('spatial index', () => {
  it('packs signed coordinates and chunks with zero collisions', () => {
    const seen = new Set<number>();
    for (let y = -100; y <= 100; y += 7) {
      for (let x = -100; x <= 100; x += 7) {
        const k = packCoord(x, y);
        assert.ok(!seen.has(k), `Collision at ${x},${y}`);
        seen.add(k);
      }
    }
    assert.equal(toChunk(-1), -1);
    assert.equal(toChunk(-16), -1);
    assert.equal(toChunk(-17), -2);
    assert.equal(toChunk(15), 0);
    assert.equal(toChunk(16), 1);
    assert.notEqual(packChunk(-1, 0), packChunk(0, 0));
  });

  it('indexes chunks, opaque walls (excluding windows), and PointLight entities', () => {
    const protos = new Map<string, EntityProto>([
      [
        'WallSolid',
        {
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
        },
      ],
      [
        'Window',
        {
          id: 'Window',
          name: 'Window',
          rawName: 'Window',
          suffix: null,
          category: 'windows',
          folder: '',
          spritePath: null,
          spriteState: null,
          layers: [],
          drawDepth: 0,
          placementMode: 'SnapgridCenter',
          airtight: true,
          iconSmooth: null,
          cableVis: null,
        },
      ],
      [
        'Lamp',
        {
          id: 'Lamp',
          name: 'Lamp',
          rawName: 'Lamp',
          suffix: null,
          category: 'objects',
          folder: '',
          spritePath: null,
          spriteState: null,
          layers: [],
          drawDepth: 0,
          placementMode: 'SnapgridCenter',
          airtight: false,
          iconSmooth: null,
          cableVis: null,
          pointLight: { enabled: true, color: '#FFFFFF', radius: 6, energy: 1.5, soft: true, offsetX: 0, offsetY: 0 },
        },
      ],
    ]);

    const cache = buildGridSpatialCache(
      new Map([
        ['0,0', { id: 'FloorSteel', variant: 0 }],
        ['20,0', { id: 'FloorSteel', variant: 0 }],
      ]),
      [{ uid: 1, id: 'Dirt', x: 20.1, y: 0, color: '#FFFFFFFF', angle: 0, zIndex: 0, cleanable: true }],
      [
        { uid: 1, protoId: 'WallSolid', x: 0, y: 0, rotation: 0 },
        { uid: 2, protoId: 'Window', x: 1, y: 0, rotation: 0 },
        { uid: 3, protoId: 'Lamp', x: 20, y: 0, rotation: 0 },
      ],
      protos
    );

    assert.equal(cache.tilesByChunk.size, 2);
    assert.equal(cache.decalsByChunk.get(packChunk(1, 0))?.length, 1);
    assert.equal(cache.opaqueTiles.has(packCoord(0, 0)), true);
    assert.equal(cache.opaqueTiles.has(packCoord(1, 0)), false); // windows transmit light!
    assert.equal(cache.lightEntities.length, 1);
  });
});

describe('i18n parity', () => {
  it('maps locales to UI language', () => {
    assert.equal(localeToUiLang('ru-RU'), 'ru');
    assert.equal(localeToUiLang('en-US'), 'en');
    assert.equal(localeToUiLang('nl-NL'), 'en');
  });

  it('keeps RU and EN dictionary keys 100% identical (including nested maps)', () => {
    const ru = getMessages('ru') as Record<string, any>;
    const en = getMessages('en') as Record<string, any>;
    assert.deepEqual(Object.keys(ru).sort(), Object.keys(en).sort());

    for (const k of Object.keys(ru)) {
      const rv = ru[k];
      const ev = en[k];
      assert.equal(typeof rv, typeof ev, `Type mismatch for i18n key: ${k}`);
      if (rv && typeof rv === 'object' && !Array.isArray(rv)) {
        assert.deepEqual(Object.keys(rv).sort(), Object.keys(ev).sort(), `Nested key mismatch in i18n.${k}`);
      }
      if (Array.isArray(rv)) {
        assert.equal(rv.length, ev.length, `Array length mismatch in i18n.${k}`);
      }
    }
  });
});
