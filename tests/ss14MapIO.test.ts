import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  computeFixGridAtmosModes,
  exportSS14MapYaml,
  FIX_GRID_ATMOS_MIXES,
  importSS14MapYaml,
} from '../src/engine/ss14MapIO.ts';
import type { EntityProto, PlacedTile, SerializedGridData, TileProto } from '../src/types/ss14.ts';

function makeTileProto(id: string, isSpace = false): TileProto {
  return { id, name: id, rawName: id, category: isSpace ? 'space' : 'floors', sprite: null, variants: 1, isSpace, isSubFloor: false };
}

function makeEntProto(id: string, extra: Partial<EntityProto> = {}): EntityProto {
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
    airtight: false,
    iconSmooth: null,
    cableVis: null,
    ...extra,
  };
}

const tileProtos = new Map<string, TileProto>([
  ['Space', makeTileProto('Space', true)],
  ['FloorSteel', makeTileProto('FloorSteel')],
  ['Plating', makeTileProto('Plating')],
]);

const entityProtos = new Map<string, EntityProto>([
  ['WallSolid', makeEntProto('WallSolid', { airtight: true })],
  ['AtmosFixBlockerMarker', makeEntProto('AtmosFixBlockerMarker', { atmosFixMode: 1 })],
  ['AtmosFixOxygenMarker', makeEntProto('AtmosFixOxygenMarker', { atmosFixMode: 2 })],
  ['AtmosFixPlasmaMarker', makeEntProto('AtmosFixPlasmaMarker', { atmosFixMode: 4 })],
  ['AtmosFixFreezerMarker', makeEntProto('AtmosFixFreezerMarker', { atmosFixMode: 6 })],
]);

describe('ss14MapIO', () => {
  it('round-trips Map v7 with negative coordinates, decals, pipes, and non-cardinal rotations', () => {
    const tiles = new Map<string, PlacedTile>([
      ['-17,-1', { id: 'FloorSteel', variant: 2 }],
      ['-16,-1', { id: 'Plating', variant: 1 }],
      ['0,0', { id: 'FloorSteel', variant: 0 }],
      ['1,0', { id: 'FloorSteel', variant: 3 }],
    ]);

    const grid: SerializedGridData = {
      uid: 2,
      origUid: 8364,
      name: 'AlphaStation',
      offsetX: 0.500328,
      offsetY: -1.25001,
      isShuttle: true,
      hasAtmos: true,
      visible: true,
      tiles,
      decals: [
        { uid: 1, id: 'DirtLight', x: -16.25, y: -0.75, color: '#AABBCC80', angle: 90, zIndex: 2, cleanable: true },
        { uid: 2, id: 'Arrows', x: 0.125, y: 0.25, color: '#FFFFFFFF', angle: 37.5, zIndex: -1, cleanable: false },
      ],
      entities: [
        { uid: 1, origUid: 100, protoId: 'WallSolid', x: -17, y: -1, rotation: 0 },
        { uid: 2, origUid: 101, protoId: 'GasPipeStraight', x: 0, y: 0, rotation: 1, color: '#0055CCFF' },
        { uid: 3, origUid: 102, protoId: 'Chair', x: 1.123456, y: 0, rotation: 0, rawRotRad: 0.785398 },
      ],
      extraComponents: [{ type: 'BecomesStation', id: 'Alpha' }],
    };

    const exp = exportSS14MapYaml([grid], {
      category: 'Map',
      fixGridAtmos: true,
      entityProtos,
      tileProtos,
    });

    assert.equal(exp.stats.grids, 1);
    assert.equal(exp.stats.tiles, 4);
    assert.equal(exp.stats.decals, 2);
    assert.equal(exp.stats.entities, 3);
    assert.equal(exp.stats.atmosTiles, 3); // WallSolid at -17,-1 is airtight!
    assert.ok(exp.yaml.includes('category: Map'));
    assert.ok(exp.yaml.includes('format: 7'));
    assert.ok(exp.yaml.includes('type: BecomesStation'));
    assert.ok(exp.yaml.includes('0: Space'));
    assert.ok(exp.yaml.includes('!type:SoundPathSpecifier'));

    const re = importSS14MapYaml(exp.yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(re.warnings.length, 0);
    assert.equal(re.grids.length, 1);
    const rg = re.grids[0];
    assert.equal(rg.name, 'AlphaStation');
    assert.equal(rg.isShuttle, true);
    assert.ok(Math.abs(rg.offsetX - 0.500328) < 1e-5);
    assert.ok(Math.abs(rg.offsetY - -1.25001) < 1e-5);
    assert.equal(rg.tiles.size, 4);
    assert.deepEqual(rg.tiles.get('-17,-1'), { id: 'FloorSteel', variant: 2 });
    assert.deepEqual(rg.tiles.get('-16,-1'), { id: 'Plating', variant: 1 });
    assert.equal(rg.decals.length, 2);
    const arrow = rg.decals.find((d) => d.id === 'Arrows')!;
    assert.ok(Math.abs(arrow.angle - 37.5) < 0.01);
    assert.equal(arrow.zIndex, -1);
    const dirt = rg.decals.find((d) => d.id === 'DirtLight')!;
    assert.equal(dirt.cleanable, true);
    assert.equal(dirt.color, '#AABBCC80');
    const chair = rg.entities.find((e) => e.protoId === 'Chair')!;
    assert.ok(Math.abs(chair.x - 1.123456) < 1e-5);
    assert.ok(chair.rawRotRad !== undefined && Math.abs(chair.rawRotRad - 0.785398) < 1e-5);
    const pipe = rg.entities.find((e) => e.protoId === 'GasPipeStraight')!;
    assert.equal(pipe.color, '#0055CCFF');
    assert.equal(pipe.rotation, 1);
    assert.ok(rg.extraComponents?.some((c) => c.type === 'BecomesStation'));
  });

  it('exports standalone Grid category with NO MapEntity and only the active grid', () => {
    const g1: SerializedGridData = {
      uid: 2,
      name: 'station',
      offsetX: 0,
      offsetY: 0,
      isShuttle: false,
      hasAtmos: true,
      visible: true,
      tiles: new Map([['0,0', { id: 'FloorSteel', variant: 0 }]]),
      decals: [],
      entities: [],
    };
    const g2: SerializedGridData = {
      uid: 5,
      name: 'arrivals-shuttle',
      offsetX: 0,
      offsetY: 0,
      isShuttle: true,
      hasAtmos: true,
      visible: true,
      tiles: new Map([['1,1', { id: 'Plating', variant: 0 }]]),
      decals: [],
      entities: [],
    };

    const exp = exportSS14MapYaml([g1, g2], {
      category: 'Grid',
      activeGridUid: 5,
      fixGridAtmos: false,
      entityProtos,
      tileProtos,
    });

    assert.equal(exp.stats.grids, 1);
    assert.ok(exp.yaml.includes('category: Grid'));
    assert.ok(exp.yaml.includes('maps: []'));
    assert.ok(exp.yaml.includes('orphans:\n- 1'));
    assert.ok(!exp.yaml.includes('name: Map Entity'));
    assert.ok(exp.yaml.includes('name: arrivals-shuttle'));
    assert.ok(!exp.yaml.includes('name: station'));
  });

  it('computes exact fixgridatmos modes including vacuum blocker & airtight exclusion', () => {
    const tiles = new Map<string, PlacedTile>([
      ['0,0', { id: 'FloorSteel', variant: 0 }], // standard air (0)
      ['1,0', { id: 'FloorSteel', variant: 0 }], // airtight wall -> excluded
      ['2,0', { id: 'FloorSteel', variant: 0 }], // vacuum (1)
      ['3,0', { id: 'FloorSteel', variant: 0 }], // oxygen GM (2)
      ['4,0', { id: 'FloorSteel', variant: 0 }], // plasma GM (4)
      ['5,0', { id: 'FloorSteel', variant: 0 }], // freezer (6)
      ['6,0', { id: 'Space', variant: 0 }], // space -> excluded
    ]);
    const entities = [
      { uid: 1, protoId: 'WallSolid', x: 1, y: 0, rotation: 0 },
      { uid: 2, protoId: 'AtmosFixBlockerMarker', x: 2, y: 0, rotation: 0 },
      { uid: 3, protoId: 'AtmosFixOxygenMarker', x: 3, y: 0, rotation: 0 },
      { uid: 4, protoId: 'AtmosFixPlasmaMarker', x: 4, y: 0, rotation: 0 },
      { uid: 5, protoId: 'AtmosFixFreezerMarker', x: 5, y: 0, rotation: 0 },
    ];
    const modes = computeFixGridAtmosModes(tiles, entities, entityProtos, tileProtos);
    assert.equal(modes.get('0,0'), 0);
    assert.equal(modes.has('1,0'), false);
    assert.equal(modes.get('2,0'), 1);
    assert.equal(modes.get('3,0'), 2);
    assert.equal(modes.get('4,0'), 4);
    assert.equal(modes.get('5,0'), 6);
    assert.equal(modes.has('6,0'), false);
    assert.equal(FIX_GRID_ATMOS_MIXES.length, 9);
  });

  it('imports maps where tileId 0 is NOT Space (e.g. 0: Plating)', () => {
    const tilesBuf = Buffer.alloc(256 * 7); // all zero => tileId 0 everywhere
    const b64 = tilesBuf.toString('base64');
    const yaml = `
meta:
  format: 7
  category: Grid
maps: []
grids:
- 1
tilemap:
  0: Plating
entities:
- proto: ""
  entities:
  - uid: 1
    components:
    - type: MapGrid
      chunks:
        0,0:
          ind: 0,0
          tiles: ${b64}
          version: 7
`;
    const res = importSS14MapYaml(yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(res.stats.tiles, 256);
    assert.equal(res.grids[0].tiles.get('0,0')?.id, 'Plating');
  });

  it('preserves !type:WeldJoint, !type:Container, !type:ContainerSlot, and InsideEntityStorage with remapped UIDs', () => {
    const tilesBuf = Buffer.alloc(256 * 7);
    tilesBuf.writeUInt32LE(1, 0);
    const b64 = tilesBuf.toString('base64');
    const yaml = `
meta:
  format: 7
  category: Map
maps:
- 780
grids:
- 8364
- 11906
tilemap:
  0: Space
  1: FloorSteel
entities:
- proto: ""
  entities:
  - uid: 780
    components:
    - type: Map
      mapPaused: True
  - uid: 8364
    components:
    - type: MetaData
      name: Main
    - type: Transform
      parent: 780
    - type: MapGrid
      chunks:
        0,0:
          ind: 0,0
          tiles: ${b64}
          version: 7
    - type: BecomesStation
      id: TestStation
    - type: Joint
      joints:
        dock1: !type:WeldJoint
          bodyA: 8364
          bodyB: 11906
          id: dock1
  - uid: 11906
    components:
    - type: MetaData
      name: Pod
    - type: Transform
      parent: 780
    - type: MapGrid
      chunks:
        0,0:
          ind: 0,0
          tiles: ${b64}
          version: 7
- proto: LockerBase
  entities:
  - uid: 500
    components:
    - type: Transform
      pos: 0.5,0.5
      parent: 8364
    - type: ContainerContainer
      containers:
        entity_storage: !type:Container
          showEnts: False
          occludes: True
          ents:
          - 501
        label_slot: !type:ContainerSlot
          showEnts: False
          ent: 502
- proto: Wrench
  entities:
  - uid: 501
    components:
    - type: Transform
      parent: 500
    - type: InsideEntityStorage
  - uid: 502
    components:
    - type: Transform
      parent: 500
`;
    const imp = importSS14MapYaml(yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(imp.grids[0].childEntities?.length, 2);

    const exp = exportSS14MapYaml(imp.grids, { category: 'Map', fixGridAtmos: false, entityProtos, tileProtos });
    assert.ok(exp.yaml.includes('!type:WeldJoint'));
    assert.ok(exp.yaml.includes('!type:Container'));
    assert.ok(exp.yaml.includes('!type:ContainerSlot'));
    assert.ok(exp.yaml.includes('type: InsideEntityStorage'));
    assert.ok(exp.yaml.includes('bodyA: 2'));
    assert.ok(exp.yaml.includes('bodyB: 3'));
    assert.ok(exp.yaml.includes('parent: 4')); // remapped LockerBase uid!
  });

  it('preserves inline empty !type:ContainerSlot {} entries inside ContainerContainer', () => {
    const yaml = `
meta:
  format: 7
  category: Map
maps:
- 1
grids:
- 2
tilemap:
  0: Space
  1: FloorSteel
entities:
- proto: ""
  entities:
  - uid: 1
    components:
    - type: Map
  - uid: 2
    components:
    - type: MetaData
      name: Grid
    - type: Transform
      parent: 1
    - type: MapGrid
      chunks: {}
- proto: SecretStash
  entities:
  - uid: 3
    components:
    - type: Transform
      pos: 0.5,0.5
      parent: 2
    - type: ContainerContainer
      containers:
        stash: !type:ContainerSlot {}
`;
    const imp = importSS14MapYaml(yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    const exp = exportSS14MapYaml(imp.grids, { category: 'Map', fixGridAtmos: false, entityProtos, tileProtos });
    assert.ok(exp.yaml.includes('stash: !type:ContainerSlot {}'));
  });

  it('remaps DeviceNetwork.deviceLists, DeviceList.devices, Docking.dockedWith and strips dangling ContainerContainer UIDs', () => {
    const yaml = `
meta:
  format: 7
  category: Map
maps:
- 1
grids:
- 2
tilemap:
  0: Space
  1: FloorSteel
entities:
- proto: ""
  entities:
  - uid: 1
    components:
    - type: Map
  - uid: 2
    components:
    - type: MetaData
      name: Grid
    - type: Transform
      parent: 1
    - type: MapGrid
      chunks: {}
- proto: GunSafe
  entities:
  - uid: 100
    components:
    - type: Transform
      pos: 0.5,0.5
      parent: 2
    - type: ContainerContainer
      containers:
        entity_storage: !type:Container
          ents:
          - 99999
        paper_label: !type:ContainerSlot
          ent: 88888
- proto: FirelockGlass
  entities:
  - uid: 200
    components:
    - type: Transform
      pos: 1.5,0.5
      parent: 2
    - type: DeviceNetwork
      deviceLists:
      - 300
      - 77777
- proto: AirAlarm
  entities:
  - uid: 300
    components:
    - type: Transform
      pos: 2.5,0.5
      parent: 2
    - type: DeviceList
      devices:
      - 200
      - 66666
- proto: AirlockGlassShuttle
  entities:
  - uid: 400
    components:
    - type: Transform
      pos: 3.5,0.5
      parent: 2
    - type: Docking
      dockedWith: 401
  - uid: 401
    components:
    - type: Transform
      pos: 4.5,0.5
      parent: 2
    - type: Docking
      dockedWith: 400
`;
    const imp = importSS14MapYaml(yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    const exp = exportSS14MapYaml(imp.grids, { category: 'Map', fixGridAtmos: false, entityProtos, tileProtos });
    // Dangling UIDs must NEVER leak into exported YAML
    assert.ok(!exp.yaml.includes('99999'));
    assert.ok(!exp.yaml.includes('88888'));
    assert.ok(!exp.yaml.includes('77777'));
    assert.ok(!exp.yaml.includes('66666'));
    // Valid cross-entity references must be cleanly remapped (import order:
    // 1=Map, 2=Grid, 3=GunSafe, 4=Firelock, 5=AirAlarm, 6=Airlock400, 7=Airlock401)
    assert.ok(exp.yaml.includes('deviceLists:\n      - 5'), exp.yaml);
    assert.ok(exp.yaml.includes('devices:\n      - 4'), exp.yaml);
    assert.ok(exp.yaml.includes('dockedWith: 7'), exp.yaml);
    assert.ok(exp.yaml.includes('dockedWith: 6'), exp.yaml);
    assert.ok(exp.yaml.includes('ents: []'), exp.yaml);
    assert.ok(exp.yaml.includes('ent: null'), exp.yaml);
  });

  it('imports, converts, and round-trips upstream ChunkEntity + DecalChunk decals without data loss', () => {
    const yaml = `
meta:
  format: 7
  category: Map
maps:
- 1
grids:
- 1653
tilemap:
  0: Space
  1: FloorSteel
entities:
- proto: ""
  entities:
  - uid: 1
    components:
    - type: Map
  - uid: 1653
    components:
    - type: MetaData
      name: UpstreamGrid
    - type: Transform
      parent: 1
    - type: MapGrid
      chunks: {}
  - uid: 9001
    components:
    - type: Transform
      parent: 1653
    - type: ChunkEntity
      root: 1653
      chunk: 0,1
    - type: DecalChunk
      maxDecalId: 2
      decals:
        version: 1
        nodes:
        - node:
            color: '#FFFFFFFF'
            id: Arrows
            cleanable: True
            zIndex: 2
            angle: -1.5707963267948966 rad
          decals:
            0: 1.5,33.5
            1: 2.5,34.5
  - uid: 9002
    components:
    - type: Transform
      parent: 1653
    - type: ChunkEntity
      root: 1653
      chunk: -1,0
    - type: DecalChunk
      maxDecalId: 3
      decals:
        version: 1
        nodes:
        - node:
            color: '#AABBCCFF'
            id: DirtLight
          decals:
            2: -5.5,0.5
`;
    const imp = importSS14MapYaml(yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(imp.warnings.length, 0);
    assert.equal(imp.decalFormat, 'DecalChunk');
    assert.equal(imp.stats.decals, 3);
    assert.equal(imp.grids[0].decals.length, 3);
    assert.equal(imp.grids[0].entities.length, 0);
    assert.equal(imp.grids[0].childEntities?.length ?? 0, 0);

    const arrow = imp.grids[0].decals.find((d) => d.id === 'Arrows')!;
    assert.equal(arrow.cleanable, true);
    assert.equal(arrow.zIndex, 2);
    assert.ok(Math.abs(arrow.angle - 90) < 0.01);

    // Export in upstream DecalChunk format -> emits ChunkEntity + DecalChunk, NO DecalGrid
    const expChunk = exportSS14MapYaml(imp.grids, {
      category: 'Map',
      decalFormat: 'DecalChunk',
      fixGridAtmos: false,
      entityProtos,
      tileProtos,
    });
    assert.ok(expChunk.yaml.includes('type: ChunkEntity'));
    assert.ok(expChunk.yaml.includes('type: DecalChunk'));
    assert.ok(!expChunk.yaml.includes('type: DecalGrid'));
    assert.ok(expChunk.yaml.includes('chunk: -1,0'));
    assert.ok(expChunk.yaml.includes('chunk: 0,1'));
    assert.ok(expChunk.yaml.includes('entityCount: 4')); // 1 Map + 1 Grid + 2 DecalChunk

    const reChunk = importSS14MapYaml(expChunk.yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(reChunk.warnings.length, 0);
    assert.equal(reChunk.decalFormat, 'DecalChunk');
    assert.equal(reChunk.stats.decals, 3);

    // Export in legacy DecalGrid format -> converts cleanly with 0 lost decals
    const expGrid = exportSS14MapYaml(imp.grids, {
      category: 'Map',
      decalFormat: 'DecalGrid',
      fixGridAtmos: false,
      entityProtos,
      tileProtos,
    });
    assert.ok(expGrid.yaml.includes('type: DecalGrid'));
    assert.ok(!expGrid.yaml.includes('type: DecalChunk'));
    const reGrid = importSS14MapYaml(expGrid.yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(reGrid.warnings.length, 0);
    assert.equal(reGrid.decalFormat, 'DecalGrid');
    assert.equal(reGrid.stats.decals, 3);
  });

  it('warns clearly on malformed DecalChunk nodes or missing root grid', () => {
    const yaml = `
meta:
  format: 7
  category: Map
maps:
- 1
grids:
- 2
tilemap:
  0: Space
entities:
- proto: ""
  entities:
  - uid: 1
    components:
    - type: Map
  - uid: 2
    components:
    - type: Transform
      parent: 1
    - type: MapGrid
      chunks: {}
  - uid: 99
    components:
    - type: ChunkEntity
      root: 999
      chunk: 0,0
    - type: DecalChunk
      decals:
        version: 1
        nodes: []
  - uid: 100
    components:
    - type: ChunkEntity
      root: 2
      chunk: 0,0
    - type: DecalChunk
      decals:
        version: 9
`;
    const imp = importSS14MapYaml(yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(imp.warnings.length, 2);
  });

  it('imports numeric decal IDs (e.g. crayon digits 0-9) and warns on decals missing id', () => {
    const yaml = `
meta:
  format: 7
  category: Map
maps:
- 1
grids:
- 2
tilemap:
  0: Space
entities:
- proto: ""
  entities:
  - uid: 1
    components:
    - type: Map
  - uid: 2
    components:
    - type: Transform
      parent: 1
    - type: MapGrid
      chunks: {}
    - type: DecalGrid
      chunkCollection:
        version: 2
        nodes:
        - node:
            color: '#FFFFFFFF'
            id: 5
          decals:
            0: 1.5,2.5
        - node:
            color: '#FFFFFFFF'
            id: 0
          decals:
            1: 3.5,4.5
        - node:
            color: '#FFFFFFFF'
          decals:
            2: 5.5,6.5
            3: 6.5,7.5
`;
    const imp = importSS14MapYaml(yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(imp.stats.decals, 2);
    assert.deepEqual(imp.grids[0].decals.map((d) => d.id), ['5', '0']);
    assert.equal(imp.warnings.length, 1);
    assert.ok(imp.warnings[0].includes('2'));

    const exp = exportSS14MapYaml(imp.grids, {
      category: 'Map',
      fixGridAtmos: false,
      entityProtos,
      tileProtos,
    });
    const re = importSS14MapYaml(exp.yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(re.warnings.length, 0);
    assert.deepEqual(re.grids[0].decals.map((d) => d.id), ['5', '0']);
  });

  it('exports and imports Map-level Parallax component matching SS14 ParallaxComponent', () => {
    const grid: SerializedGridData = {
      uid: 2,
      name: 'TestStation',
      offsetX: 0,
      offsetY: 0,
      isShuttle: false,
      hasAtmos: false,
      visible: true,
      tiles: new Map<string, PlacedTile>([['0,0', { id: 'FloorSteel', variant: 0 }]]),
      decals: [],
      entities: [],
    };

    // Custom parallax written on Map entity
    const expCustom = exportSS14MapYaml([grid], {
      category: 'Map',
      parallaxId: 'PlasmaStation',
      fixGridAtmos: false,
      entityProtos,
      tileProtos,
    });
    assert.ok(expCustom.yaml.includes('- type: Parallax\n      parallax: PlasmaStation'));
    const reCustom = importSS14MapYaml(expCustom.yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(reCustom.parallaxId, 'PlasmaStation');

    // Blank parallax must still be emitted explicitly (overrides Default)
    const expBlank = exportSS14MapYaml([grid], {
      category: 'Map',
      parallaxId: 'Blank',
      fixGridAtmos: false,
      entityProtos,
      tileProtos,
    });
    assert.ok(expBlank.yaml.includes('- type: Parallax\n      parallax: Blank'));
    const reBlank = importSS14MapYaml(expBlank.yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(reBlank.parallaxId, 'Blank');

    // Default parallax is omitted (SS14 fallback is "Default")
    const expDefault = exportSS14MapYaml([grid], {
      category: 'Map',
      parallaxId: 'Default',
      fixGridAtmos: false,
      entityProtos,
      tileProtos,
    });
    assert.ok(!expDefault.yaml.includes('type: Parallax'));
    const reDefault = importSS14MapYaml(expDefault.yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(reDefault.parallaxId, undefined);

    // Standalone Grid export has no Map entity, so Parallax must NOT be emitted
    const expGrid = exportSS14MapYaml([grid], {
      category: 'Grid',
      activeGridUid: 2,
      parallaxId: 'PlasmaStation',
      fixGridAtmos: false,
      entityProtos,
      tileProtos,
    });
    assert.ok(!expGrid.yaml.includes('type: Parallax'));
  });

  it('throws on invalid YAML and warns when no MapGrid exists', () => {
    assert.throws(() => importSS14MapYaml('', { entityProtos, tileProtos }));
    const res = importSS14MapYaml('meta:\n  format: 7\nentities: []\n', { entityProtos, tileProtos });
    assert.equal(res.grids.length, 0);
    assert.ok(res.warnings.length > 0);
  });

  it('round-trips multiline strings, control chars, tabs, quotes, and Unicode verbatim', () => {
    const paperText = [
      'Строка 1: привет "мир" и \'SS14\'',
      '',
      '  leading spaces\tand a tab',
      'backslash: C:\\Maps\\box.yml',
      'crlf line\r\nnext line\u2028sep\x7fdel',
      'trailing newline\n',
    ].join('\n');
    const multilineGridName = 'Alpha\n"Beta"\tGrid';

    const grid: SerializedGridData = {
      uid: 2,
      name: multilineGridName,
      offsetX: 0,
      offsetY: 0,
      isShuttle: false,
      hasAtmos: false,
      visible: true,
      tiles: new Map<string, PlacedTile>([['0,0', { id: 'FloorSteel', variant: 0 }]]),
      decals: [],
      entities: [
        {
          uid: 1,
          origUid: 10,
          protoId: 'Paper',
          x: 0,
          y: 0,
          rotation: 0,
          rawComponents: [
            { type: 'MetaData', name: 'Записка\n№1' },
            { type: 'Paper', content: paperText },
          ],
        },
      ],
    };

    const exp = exportSS14MapYaml([grid], {
      category: 'Map',
      fixGridAtmos: false,
      entityProtos,
      tileProtos,
    });

    const re = importSS14MapYaml(exp.yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(re.warnings.length, 0);
    assert.equal(re.grids.length, 1);
    assert.equal(re.grids[0].name, multilineGridName);
    const paper = re.grids[0].entities.find((e) => e.protoId === 'Paper')!;
    const metaComp = paper.rawComponents?.find((c) => c.type === 'MetaData');
    const paperComp = paper.rawComponents?.find((c) => c.type === 'Paper');
    assert.equal(metaComp?.name, 'Записка\n№1');
    assert.equal(paperComp?.content, paperText);
  });

  it('preserves map entity components, tile flags/rotation bytes, custom Gravity, and raw GridAtmosphere when fixGridAtmos=false', () => {
    const tilesBuf = Buffer.alloc(256 * 7);
    // Tile (0,0): typeId=1 (FloorSteel), flags=2, variant=3, rotation=3
    tilesBuf.writeUInt32LE(1, 0);
    tilesBuf[4] = 2;
    tilesBuf[5] = 3;
    tilesBuf[6] = 3;
    // Tile (1,0): typeId=1 (FloorSteel), flags=0, variant=1, rotation=2
    tilesBuf.writeUInt32LE(1, 7);
    tilesBuf[7 + 4] = 0;
    tilesBuf[7 + 5] = 1;
    tilesBuf[7 + 6] = 2;
    const b64 = tilesBuf.toString('base64');

    const yaml = `
meta:
  format: 7
  category: Map
maps:
- 1
grids:
- 2
tilemap:
  0: Space
  1: FloorSteel
entities:
- proto: ""
  entities:
  - uid: 1
    components:
    - type: MetaData
    - type: Transform
    - type: Map
      mapPaused: True
    - type: GridTree
    - type: Broadphase
    - type: OccluderTree
    - type: MapLight
      ambientLightColor: '#112233FF'
    - type: MapAtmosphere
      space: False
      mixture:
        volume: 2500
        immutable: True
        temperature: 293.15
    - type: FTLDestination
      whitelist:
        tags:
        - Syndicate
  - uid: 2
    components:
    - type: MetaData
      name: TestGrid
    - type: Transform
      parent: 1
    - type: MapGrid
      chunks:
        0,0:
          ind: 0,0
          tiles: ${b64}
          version: 7
    - type: Gravity
      gravityShakeSound: !type:SoundPathSpecifier
        path: /Audio/Effects/custom.ogg
      inherent: True
      enabled: True
    - type: GridAtmosphere
      version: 2
      data:
        chunkSize: 4
        uniqueMixes:
        - volume: 2500
          temperature: 300
          moles:
            Oxygen: 55
        tiles:
          0,0:
            0: 65535
`;

    const imp = importSS14MapYaml(yaml, { entityProtos, tileProtos, fixGridAtmos: true });
    assert.equal(imp.warnings.length, 0);
    assert.equal(imp.stats.atmosTiles, 16);
    assert.deepEqual(imp.grids[0].tiles.get('0,0'), { id: 'FloorSteel', variant: 3, flags: 2, rotation: 3 });
    assert.deepEqual(imp.grids[0].tiles.get('1,0'), { id: 'FloorSteel', variant: 1, rotation: 2 });
    assert.ok(imp.mapExtraComponents?.some((c) => c.type === 'MapLight'));
    assert.ok(imp.mapExtraComponents?.some((c) => c.type === 'MapAtmosphere'));
    assert.ok(imp.mapExtraComponents?.some((c) => c.type === 'FTLDestination'));

    const exp = exportSS14MapYaml(imp.grids, {
      category: 'Map',
      mapExtraComponents: imp.mapExtraComponents,
      fixGridAtmos: false,
      entityProtos,
      tileProtos,
    });
    assert.equal(exp.stats.atmosTiles, 16);
    assert.ok(exp.yaml.includes('type: MapLight'));
    assert.ok(exp.yaml.includes('type: MapAtmosphere'));
    assert.ok(exp.yaml.includes('type: FTLDestination'));
    assert.ok(exp.yaml.includes('inherent: True'));
    assert.ok(exp.yaml.includes('enabled: True'));
    assert.ok(exp.yaml.includes('/Audio/Effects/custom.ogg'));
    assert.ok(exp.yaml.includes('temperature: 300'));
    assert.ok(exp.yaml.includes('65535'));
    assert.equal((exp.yaml.match(/type: Gravity/g) ?? []).length, 1);
    assert.equal((exp.yaml.match(/type: GridAtmosphere/g) ?? []).length, 1);

    const re = importSS14MapYaml(exp.yaml, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.deepEqual(re.grids[0].tiles.get('0,0'), { id: 'FloorSteel', variant: 3, flags: 2, rotation: 3 });
    assert.deepEqual(re.grids[0].tiles.get('1,0'), { id: 'FloorSteel', variant: 1, rotation: 2 });
    assert.equal(re.stats.atmosTiles, 16);
    assert.ok(re.mapExtraComponents?.some((c) => c.type === 'MapLight'));
    assert.ok(re.mapExtraComponents?.some((c) => c.type === 'MapAtmosphere'));
    assert.ok(re.mapExtraComponents?.some((c) => c.type === 'FTLDestination'));
  });

  const ss14Root = process.env.SS14_ROOT || '';
  const plasmaPath = ss14Root ? `${ss14Root}/Resources/Maps/plasma.yml` : '';
  it('reads real SS14 map parallax from plasma.yml', { skip: !plasmaPath || !fs.existsSync(plasmaPath) }, () => {
    const raw = fs.readFileSync(plasmaPath, 'utf8');
    const imp = importSS14MapYaml(raw, { entityProtos, tileProtos, fixGridAtmos: false });
    assert.equal(imp.parallaxId, 'PlasmaStation');
  });
  for (const rel of [
    'Resources/Maps/Test/floor3x3.yml',
    'Resources/Maps/Test/Atmospherics/tile_atmosphere_test_room.yml',
    'Resources/Maps/Shuttles/arrivals.yml',
    'Resources/Maps/box.yml',
    'Resources/Maps/saltern.yml',
    'Resources/Maps/plasma.yml',
  ]) {
    const fullPath = ss14Root ? `${ss14Root}/${rel}` : '';
    it(`round-trips real SS14 map: ${rel}`, { skip: !fullPath || !fs.existsSync(fullPath) }, async () => {
      const raw = fs.readFileSync(fullPath, 'utf8');
      const { load: yLoad, JSON_SCHEMA: jSchema } = await import('js-yaml');
      const rawParsed = yLoad(raw.replace(/(^|\s)!type:[\w.+-]+(?=\s|$|\{|\}|\[|\])/gm, '$1'), {
        schema: jSchema,
      }) as any;
      // Count raw decals directly from source YAML (supports both DecalGrid and DecalChunk!)
      let sourceRawDecals = 0;
      for (const grp of rawParsed?.entities ?? []) {
        for (const ent of grp?.entities ?? []) {
          for (const c of ent?.components ?? []) {
            const nodes =
              c?.type === 'DecalGrid'
                ? c?.chunkCollection?.nodes
                : c?.type === 'DecalChunk'
                  ? c?.decals?.nodes
                  : null;
            if (Array.isArray(nodes)) {
              for (const n of nodes) {
                if (n?.decals && typeof n.decals === 'object') {
                  sourceRawDecals += Object.keys(n.decals).length;
                }
              }
            }
          }
        }
      }

      const imp = importSS14MapYaml(raw, { entityProtos, tileProtos, fixGridAtmos: true });
      assert.equal(imp.warnings.length, 0);
      assert.ok(imp.grids.length >= 1);
      assert.ok(imp.stats.tiles > 0);
      assert.equal(imp.stats.decals, sourceRawDecals, `Decal count mismatch vs raw source YAML in ${rel}`);

      const category = imp.category === 'Grid' ? 'Grid' : 'Map';
      const exp = exportSS14MapYaml(imp.grids, {
        category,
        activeGridUid: imp.grids[0].uid,
        fixGridAtmos: true,
        decalFormat: imp.decalFormat,
        entityProtos,
        tileProtos,
      });
      const re = importSS14MapYaml(exp.yaml, { entityProtos, tileProtos, fixGridAtmos: false });
      assert.equal(re.warnings.length, 0);
      assert.equal(re.grids.length, imp.grids.length);
      assert.equal(re.stats.tiles, imp.stats.tiles);
      assert.equal(re.stats.decals, imp.stats.decals);
      assert.equal(re.stats.entities, imp.stats.entities);

      // Every ContainerContainer entry must keep its concrete !type: tag (never untyped abstract BaseContainer `{}`)
      const expLines = exp.yaml.split(/\r?\n/);
      let inContainers = false;
      let contIndent = 0;
      for (const line of expLines) {
        const cm = line.match(/^(\s*)containers:\s*$/);
        if (cm) {
          inContainers = true;
          contIndent = cm[1].length + 2;
          continue;
        }
        if (inContainers) {
          const ind = line.match(/^(\s*)/)?.[1].length ?? 0;
          if (line.trim() && ind < contIndent) {
            inContainers = false;
          } else if (line.trim() && ind === contIndent) {
            assert.ok(line.includes('!type:'), `Container entry lost !type tag in ${rel}: ${line.trim()}`);
          }
        }
      }
      if (rel === 'Resources/Maps/box.yml') {
        assert.ok(exp.yaml.includes('stash: !type:ContainerSlot {}'));
        // Verify zero dangling or mismatched ContainerContainer / DeviceNetwork / DeviceList / Docking UIDs
        const reAllUids = new Map<number, Record<string, any>[]>();
        const { load: yLoad, JSON_SCHEMA: jSchema } = await import('js-yaml');
        const cleaned = exp.yaml.replace(/(^|\s)!type:[\w.+-]+(?=\s|$|\{|\}|\[|\])/gm, '$1');
        const parsed = yLoad(cleaned, { schema: jSchema }) as any;
        for (const grp of parsed.entities) {
          for (const ent of grp.entities) {
            reAllUids.set(Number(ent.uid), ent.components || []);
          }
        }
        let containerMismatches = 0;
        let badRefs = 0;
        for (const [uid, comps] of reAllUids) {
          for (const c of comps) {
            if (c?.type === 'ContainerContainer' && c.containers) {
              for (const cont of Object.values(c.containers) as any[]) {
                const ids = [...(Array.isArray(cont?.ents) ? cont.ents : []), ...(cont?.ent ? [cont.ent] : [])];
                for (const cid of ids) {
                  const childComps = reAllUids.get(Number(cid));
                  const childParent = Number(childComps?.find((x) => x?.type === 'Transform')?.parent);
                  if (!childComps || childParent !== uid) containerMismatches++;
                }
              }
            }
            if (c?.type === 'DeviceNetwork' && Array.isArray(c.deviceLists)) {
              for (const d of c.deviceLists) if (!reAllUids.has(Number(d))) badRefs++;
            }
            if (c?.type === 'DeviceList' && Array.isArray(c.devices)) {
              for (const d of c.devices) if (!reAllUids.has(Number(d))) badRefs++;
            }
            if (c?.type === 'Docking' && c.dockedWith !== undefined && c.dockedWith !== null) {
              if (!reAllUids.has(Number(c.dockedWith))) badRefs++;
            }
          }
        }
        assert.equal(containerMismatches, 0, `Found ${containerMismatches} ContainerContainer parent mismatches in box.yml`);
        assert.equal(badRefs, 0, `Found ${badRefs} dangling DeviceNetwork/DeviceList/Docking refs in box.yml`);
      }
    });
  }
});
