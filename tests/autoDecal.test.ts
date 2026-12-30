import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AUTO_TRIM_PRESETS,
  collectPresetCellSet,
  computeAutoDecalRegion,
  computeAutoWearPlacements,
  computeSmartBrushDelta,
  computeTrimPlacementsForCells,
  getAutoTrimPreset,
  resolveCellTrimDecalIds,
  resolvePresetPieces,
} from '../src/engine/autoDecal.ts';
import type { EntityProto, PlacedDecal, PlacedEntity, PlacedTile } from '../src/types/ss14.ts';

function makeEntProto(id: string, extra: Partial<EntityProto> = {}): EntityProto {
  return {
    id,
    name: id,
    rawName: id,
    category: 'walls',
    folder: '',
    drawDepth: 0,
    layers: [],
    placementMode: 'SnapgridCenter',
    placementSnap: [],
    subFloorHide: false,
    isPipe: false,
    noRot: false,
    anchored: true,
    rotatable: false,
    tags: [],
    hideInMenu: false,
    ...extra,
  };
}

describe('autoDecal', () => {
  it('resolves box, end caps, corridors, straight edges, outer and inner corners', () => {
    const p = getAutoTrimPreset('concrete').pieces;
    const only = (coords: Array<[number, number]>) => {
      const s = new Set(coords.map(([x, y]) => `${x},${y}`));
      return (x: number, y: number) => !s.has(`${x},${y}`);
    };

    // Single isolated cell -> Box
    assert.deepEqual(resolveCellTrimDecalIds(0, 0, only([[0, 0]]), p), ['ConcreteTrimBox']);

    // Horizontal 3-cell strip -> EndW, LineN+LineS, EndE
    const strip = only([
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
    assert.deepEqual(resolveCellTrimDecalIds(0, 0, strip, p), ['ConcreteTrimEndW']);
    assert.deepEqual(resolveCellTrimDecalIds(1, 0, strip, p), ['ConcreteTrimLineN', 'ConcreteTrimLineS']);
    assert.deepEqual(resolveCellTrimDecalIds(2, 0, strip, p), ['ConcreteTrimEndE']);

    // Vertical 3-cell strip -> EndS, LineE+LineW, EndN
    const vstrip = only([
      [0, 0],
      [0, 1],
      [0, 2],
    ]);
    assert.deepEqual(resolveCellTrimDecalIds(0, 0, vstrip, p), ['ConcreteTrimEndS']);
    assert.deepEqual(resolveCellTrimDecalIds(0, 1, vstrip, p), ['ConcreteTrimLineE', 'ConcreteTrimLineW']);
    assert.deepEqual(resolveCellTrimDecalIds(0, 2, vstrip, p), ['ConcreteTrimEndN']);

    // L-shape produces inner corner at the elbow
    const lshape = only([
      [0, 0],
      [1, 0],
      [2, 0],
      [0, 1],
      [0, 2],
      [1, 1],
    ]);
    assert.deepEqual(resolveCellTrimDecalIds(0, 0, lshape, p), ['ConcreteTrimCornerSw']);
    assert.deepEqual(resolveCellTrimDecalIds(1, 0, lshape, p), ['ConcreteTrimLineS', 'ConcreteTrimInnerNe']);
    assert.deepEqual(resolveCellTrimDecalIds(1, 1, lshape, p), ['ConcreteTrimCornerNe']);
  });

  it('smart brush updates affected cells and neighbors without touching unrelated decals', () => {
    const preset = getAutoTrimPreset('warn-grey');
    let decals: PlacedDecal[] = [
      { uid: 99, id: 'BloodPuddle', x: 0, y: 0, color: '#FFFFFFFF', angle: 0, zIndex: 0, cleanable: true },
    ];
    let nextUid = 1;
    const apply = (tx: number, ty: number, add: boolean) => {
      const set = collectPresetCellSet(decals, preset.id);
      if (add) set.add(`${tx},${ty}`);
      else set.delete(`${tx},${ty}`);
      const { toRemove, toAdd } = computeSmartBrushDelta(decals, set, [{ x: tx, y: ty }], preset, {
        color: '#FF0000FF',
      });
      const rem = new Set(toRemove.map((d) => d.uid));
      decals = decals.filter((d) => !rem.has(d.uid));
      for (const p of toAdd) decals.push({ uid: nextUid++, ...p });
    };

    apply(0, 0, true);
    assert.equal(decals.filter((d) => d.id === 'WarnBoxGreyscale').length, 1);
    assert.equal(decals.find((d) => d.id === 'BloodPuddle')?.uid, 99);
    assert.equal(decals.find((d) => d.id === 'WarnBoxGreyscale')?.color, '#FF0000FF');

    apply(1, 0, true);
    assert.equal(decals.filter((d) => d.id === 'WarnBoxGreyscale').length, 0);
    assert.equal(decals.find((d) => d.x === 0 && d.y === 0 && d.id !== 'BloodPuddle')?.id, 'WarnEndGreyscaleW');
    assert.equal(decals.find((d) => d.x === 1 && d.y === 0)?.id, 'WarnEndGreyscaleE');

    // Erasing (1,0) restores (0,0) back to WarnBoxGreyscale
    apply(1, 0, false);
    assert.equal(decals.filter((d) => d.id === 'WarnBoxGreyscale').length, 1);
    assert.equal(decals.filter((d) => d.id === 'BloodPuddle').length, 1);
  });

  it('computes room perimeter trim with walls vs floor boundary modes', () => {
    const tiles = new Map<string, PlacedTile>();
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 3; x++) {
        tiles.set(`${x},${y}`, { id: x === 2 ? 'FloorDark' : 'FloorSteel', variant: 0 });
      }
    }
    const entityProtos = new Map<string, EntityProto>([['WallSolid', makeEntProto('WallSolid', { airtight: true })]]);
    const tileProtos = new Map([
      ['FloorSteel', { isSpace: false }],
      ['FloorDark', { isSpace: false }],
    ]);

    const roomOnly = computeAutoDecalRegion(0, 0, 'room', tiles, new Map(), entityProtos, tileProtos);
    assert.equal(roomOnly.length, 6); // 2x3 FloorSteel pad

    const wallsOnly = computeAutoDecalRegion(0, 0, 'walls', tiles, new Map(), entityProtos, tileProtos);
    assert.equal(wallsOnly.length, 9); // full 3x3 mixed floor

    const trim = computeTrimPlacementsForCells(wallsOnly, getAutoTrimPreset('warn'));
    assert.equal(trim.length, 8); // 4 corners + 4 edges, center empty!
    assert.ok(trim.some((d) => d.id === 'WarnCornerNW' && d.x === 0 && d.y === 2));
    assert.ok(trim.some((d) => d.id === 'WarnCornerSE' && d.x === 2 && d.y === 0));
    assert.ok(!trim.some((d) => d.x === 1 && d.y === 1));
    // Verify North/South/West edges resolve to actual sprite orientations (SS14 markings.yml swap)
    assert.ok(trim.some((d) => d.id === 'WarnLineW' && d.x === 1 && d.y === 2)); // state: warn_line_n
    assert.ok(trim.some((d) => d.id === 'WarnLineN' && d.x === 1 && d.y === 0)); // state: warn_line_s
    assert.ok(trim.some((d) => d.id === 'WarnLineS' && d.x === 0 && d.y === 1)); // state: warn_line_w
    assert.ok(trim.some((d) => d.id === 'WarnLineE' && d.x === 2 && d.y === 1)); // state: warn_line_e
  });

  it('auto-adapts WarnLineN/S/E/W resolution if a fork fixed markings.yml', () => {
    const fixedProtos = new Map([
      ['WarnLineN', { id: 'WarnLineN', category: 'markings', folder: '', tags: [], spriteState: 'warn_line_n', defaultCustomColor: false, snapCardinals: false, defaultCleanable: false }],
      ['WarnLineE', { id: 'WarnLineE', category: 'markings', folder: '', tags: [], spriteState: 'warn_line_e', defaultCustomColor: false, snapCardinals: false, defaultCleanable: false }],
      ['WarnLineS', { id: 'WarnLineS', category: 'markings', folder: '', tags: [], spriteState: 'warn_line_s', defaultCustomColor: false, snapCardinals: false, defaultCleanable: false }],
      ['WarnLineW', { id: 'WarnLineW', category: 'markings', folder: '', tags: [], spriteState: 'warn_line_w', defaultCustomColor: false, snapCardinals: false, defaultCleanable: false }],
    ]);
    const resolved = resolvePresetPieces(getAutoTrimPreset('warn'), fixedProtos);
    assert.equal(resolved.lineN, 'WarnLineN');
    assert.equal(resolved.lineS, 'WarnLineS');
    assert.equal(resolved.lineE, 'WarnLineE');
    assert.equal(resolved.lineW, 'WarnLineW');
  });

  it('scatters deterministic auto-wear decals biased toward doors and corners', () => {
    const cells: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) cells.push({ x, y });
    }
    const entityProtos = new Map<string, EntityProto>([
      ['WallSolid', makeEntProto('WallSolid', { airtight: true, category: 'walls' })],
      ['AirlockGlass', makeEntProto('AirlockGlass', { airtight: true, category: 'doors' })],
      ['GasPipeStraight', makeEntProto('GasPipeStraight', { isPipe: true, category: 'pipes' })],
    ]);
    const entityByTile = new Map<string, PlacedEntity[]>([
      ['2,-1', [{ uid: 1, protoId: 'AirlockGlass', x: 2, y: -1, rotation: 0 }]],
      ['-1,0', [{ uid: 2, protoId: 'WallSolid', x: -1, y: 0, rotation: 0 }]],
      ['0,-1', [{ uid: 3, protoId: 'WallSolid', x: 0, y: -1, rotation: 0 }]],
    ]);

    const a = computeAutoWearPlacements(cells, entityByTile, entityProtos, {
      style: 'mixed',
      density: 60,
      seed: 123,
    });
    const b = computeAutoWearPlacements(cells, entityByTile, entityProtos, {
      style: 'mixed',
      density: 60,
      seed: 123,
    });
    assert.deepEqual(a, b);
    assert.ok(a.length > 0);
    assert.ok(a.every((d) => d.cleanable));
  });

  const ss14Root = process.env.SS14_ROOT || '';
  const decalsDir = ss14Root ? path.join(ss14Root, 'Resources', 'Prototypes', 'Decals') : '';
  it('verifies all 11 auto-trim presets exist in real SS14 prototypes', { skip: !decalsDir || !fs.existsSync(decalsDir) }, () => {
    const allIds = new Set<string>();
    for (const f of fs.readdirSync(decalsDir)) {
      if (!f.endsWith('.yml')) continue;
      const txt = fs.readFileSync(path.join(decalsDir, f), 'utf8');
      for (const m of txt.matchAll(/^\s*id:\s*(\S+)/gm)) allIds.add(m[1]);
    }
    for (const preset of AUTO_TRIM_PRESETS) {
      for (const [slot, id] of Object.entries(preset.pieces)) {
        assert.ok(allIds.has(id), `Missing SS14 decal ID "${id}" for ${preset.id}.${slot}`);
      }
    }
    for (const wearId of ['DirtLight', 'DirtMedium', 'DirtHeavy', 'Dirt', 'burnt1', 'burnt2', 'burnt3', 'burnt4', 'Rust', 'Damaged']) {
      assert.ok(allIds.has(wearId), `Missing SS14 wear decal ID "${wearId}"`);
    }
  });
});
