import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRenderFilename,
  computeMapRenderBounds,
  computeRenderDimensions,
} from '../src/engine/mapRender.ts';
import type { SerializedGridData, TileProto } from '../src/types/ss14.ts';

const tileProtos = new Map<string, TileProto>([
  ['Space', { id: 'Space', name: 'Space', rawName: 'Space', category: 'space', sprite: null, variants: 1, isSpace: true, isSubfloor: false }],
  ['FloorSteel', { id: 'FloorSteel', name: 'FloorSteel', rawName: 'FloorSteel', category: 'floors', sprite: null, variants: 1, isSpace: false, isSubfloor: false }],
]);

describe('mapRender', () => {
  it('computes world bounds across all visible grids vs active grid only', () => {
    const g1: SerializedGridData = {
      uid: 2,
      name: 'Station',
      offsetX: 0,
      offsetY: 0,
      isShuttle: false,
      hasAtmos: false,
      visible: true,
      tiles: new Map([
        ['0,0', { id: 'FloorSteel', variant: 0 }],
        ['3,2', { id: 'FloorSteel', variant: 0 }],
        ['50,50', { id: 'Space', variant: 0 }], // ignored!
      ]),
      decals: [],
      entities: [],
    };
    const g2: SerializedGridData = {
      uid: 5,
      name: 'Shuttle',
      offsetX: 10,
      offsetY: -5,
      isShuttle: true,
      hasAtmos: false,
      visible: true,
      tiles: new Map([['1,1', { id: 'FloorSteel', variant: 0 }]]),
      decals: [],
      entities: [],
    };
    const hidden: SerializedGridData = {
      uid: 9,
      name: 'Hidden',
      offsetX: 100,
      offsetY: 100,
      isShuttle: false,
      hasAtmos: false,
      visible: false,
      tiles: new Map([['0,0', { id: 'FloorSteel', variant: 0 }]]),
      decals: [],
      entities: [],
    };

    const allBounds = computeMapRenderBounds([g1, g2, hidden], 2, 'all', 2, tileProtos);
    assert.ok(allBounds);
    assert.equal(allBounds.minX, -2);
    assert.equal(allBounds.maxX, 13);
    assert.equal(allBounds.minY, -6);
    assert.equal(allBounds.maxY, 4);
    assert.equal(allBounds.widthTiles, 16);
    assert.equal(allBounds.heightTiles, 11);

    const activeBounds = computeMapRenderBounds([g1, g2, hidden], 2, 'active', 0, tileProtos);
    assert.ok(activeBounds);
    assert.equal(activeBounds.minX, 0);
    assert.equal(activeBounds.maxX, 3);
    assert.equal(activeBounds.minY, 0);
    assert.equal(activeBounds.maxY, 2);
  });

  it('returns null on empty maps and clamps oversized render dimensions cleanly', () => {
    assert.equal(computeMapRenderBounds([], 0, 'all', 2, tileProtos), null);
    const bounds = { minX: 0, maxX: 999, minY: 0, maxY: 499, widthTiles: 1000, heightTiles: 500, centerX: 499.5, centerY: 249.5 };
    const dims = computeRenderDimensions(bounds, 32, 16384);
    assert.equal(dims.clamped, true);
    assert.equal(dims.width, 16384);
    assert.equal(dims.height, 8192);
    assert.ok(dims.effectivePxPerTile < 32);

    const fit = computeRenderDimensions(bounds, 8, 16384);
    assert.equal(fit.clamped, false);
    assert.equal(fit.width, 8000);
    assert.equal(fit.height, 4000);
  });

  it('sanitizes render filenames and picks matching extensions', () => {
    assert.equal(buildRenderFilename('box.yml', 'image/png'), 'box.png');
    assert.equal(buildRenderFilename('alpha:station/1', 'image/webp'), 'alpha_station_1.webp');
    assert.equal(buildRenderFilename('   ', 'image/jpeg'), 'ss14_map.jpg');
  });
});
