import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  angleToRad,
  buildDefaultComponent,
  deleteEntityComponentField,
  getContainedEntityUids,
  inferVvValueKind,
  mergeEntityComponents,
  parseAngle,
  parseVec2,
  parseVvComponentsYaml,
  removeEntityComponent,
  restoreMissingComponent,
  serializeVvComponentsYaml,
  setEntityComponentField,
  upsertEntityComponent,
} from '../src/engine/vv.ts';
import { exportSS14MapYaml, importSS14MapYaml } from '../src/engine/ss14MapIO.ts';
import type { PlacedEntity } from '../src/types/ss14.ts';

describe('View Variables (VV)', () => {
  it('infers typed value editors matching RobustToolbox VVPropEditor', () => {
    assert.equal(inferVvValueKind('enabled', true), 'boolean');
    assert.equal(inferVvValueKind('radius', 3.5), 'number');
    assert.equal(inferVvValueKind('parent', 42), 'entityUid');
    assert.equal(inferVvValueKind('bodyA', 7), 'entityUid');
    assert.equal(inferVvValueKind('color', '#0055CCFF'), 'color');
    assert.equal(inferVvValueKind('pos', '12.5,-3.5'), 'vec2');
    assert.equal(inferVvValueKind('rot', '1.5708 rad'), 'angle');
    assert.equal(inferVvValueKind('rot', '90 deg'), 'angle');
    assert.equal(inferVvValueKind('name', 'Airlock'), 'string');
    assert.equal(inferVvValueKind('tags', ['Door']), 'array');
    assert.equal(inferVvValueKind('linkedPorts', {}), 'object');
    assert.equal(inferVvValueKind('empty', null), 'null');

    assert.deepEqual(parseVec2('1.5,-2.25'), [1.5, -2.25]);
    assert.deepEqual(parseAngle('90 deg'), { value: 90, unit: 'deg' });
    assert.ok(Math.abs(angleToRad('90 deg') - Math.PI / 2) < 1e-6);
  });

  it('merges inherited prototype components with map overrides and tracks source', () => {
    const ent: PlacedEntity = {
      uid: 10,
      protoId: 'AirlockGlass',
      x: 4,
      y: -2,
      rotation: 1,
      rawComponents: [{ type: 'MetaData', name: 'Bridge Entrance' }],
    };
    const protoDefaults = [
      { type: 'MetaData', name: 'glass airlock', description: 'Opens.' },
      { type: 'AccessReader', access: [['Command']] },
      { type: 'PointLight', color: '#FFFFFF', radius: 2 },
    ];

    const merged = mergeEntityComponents(ent, protoDefaults, 2);
    const meta = merged.find((c) => c.type === 'MetaData')!;
    const xform = merged.find((c) => c.type === 'Transform')!;
    const access = merged.find((c) => c.type === 'AccessReader')!;
    assert.equal(meta.source, 'both');
    assert.equal(meta.data.name, 'Bridge Entrance');
    assert.equal(meta.data.description, 'Opens.');
    assert.equal(xform.source, 'override');
    assert.equal(xform.data.pos, '4.5,-1.5');
    assert.equal(xform.data.parent, 2);
    assert.equal(access.source, 'proto');
  });

  it('edits Transform, AtmosPipeColor, inherited components, and nested fields immutably', () => {
    const base: PlacedEntity = { uid: 5, protoId: 'GasPipeStraight', x: 0, y: 0, rotation: 0 };

    // Transform.pos moves entity live (SS14 tile center = tx + 0.5)
    const moved = setEntityComponentField(base, 'Transform', ['pos'], '10.5,-4.5');
    assert.equal(moved.x, 10);
    assert.equal(moved.y, -5);
    assert.equal(base.x, 0); // immutable!

    // Transform.rot updates cardinal step & rawRotRad
    const rotated = setEntityComponentField(moved, 'Transform', ['rot'], '-1.5707963 rad');
    assert.equal(rotated.rotation, 1);
    assert.ok(rotated.rawRotRad !== undefined);

    // AtmosPipeColor updates live tint color
    const colored = setEntityComponentField(rotated, 'AtmosPipeColor', ['color'], '#990000');
    assert.equal(colored.color, '#990000');

    // Editing an inherited component promotes it to rawComponents override
    const protoAccess = { type: 'AccessReader', access: [['Security']] };
    const edited = setEntityComponentField(colored, 'AccessReader', ['access', 0, 0], 'Engineering', protoAccess);
    const ac = edited.rawComponents?.find((c) => c.type === 'AccessReader')!;
    assert.deepEqual(ac.access, [['Engineering']]);

    // Deleting nested field & removing component override
    const withLabel = upsertEntityComponent(edited, buildDefaultComponent('Label'));
    const labeled = setEntityComponentField(withLabel, 'Label', ['currentLabel'], 'Main Pipe');
    assert.equal(labeled.rawComponents?.find((c) => c.type === 'Label')?.currentLabel, 'Main Pipe');

    const delField = deleteEntityComponentField(labeled, 'Label', ['currentLabel']);
    assert.equal(delField.rawComponents?.find((c) => c.type === 'Label')?.currentLabel, undefined);

    const removed = removeEntityComponent(delField, 'Label');
    assert.equal(removed.rawComponents?.some((c) => c.type === 'Label'), false);
  });

  it('removes inherited prototype components via SS14 missingComponents and round-trips YAML', () => {
    const protoDefaults = [
      { type: 'MetaData', name: 'beacon' },
      { type: 'WarpPoint', location: 'Arrivals' },
      { type: 'NavMapBeacon', text: 'Arrivals' },
    ];
    const ent: PlacedEntity = {
      uid: 7,
      protoId: 'DefaultStationBeaconArrivals',
      x: 2,
      y: 3,
      rotation: 0,
      rawComponents: [{ type: 'WarpPoint', location: 'Custom' }],
    };

    const afterRemove = removeEntityComponent(ent, 'WarpPoint', protoDefaults);
    assert.deepEqual(afterRemove.missingComponents, ['WarpPoint']);
    assert.equal(afterRemove.rawComponents, undefined);

    const mergedAfter = mergeEntityComponents(afterRemove, protoDefaults, 2);
    assert.equal(mergedAfter.some((c) => c.type === 'WarpPoint'), false);

    // YAML round-trip preserves missingComponents identically to SS14 Map Format v7
    const exp = exportSS14MapYaml(
      [
        {
          uid: 2,
          name: 'g',
          offsetX: 0,
          offsetY: 0,
          isShuttle: false,
          hasAtmos: false,
          visible: true,
          tiles: new Map([['2,3', { id: 'FloorSteel', variant: 0 }]]),
          decals: [],
          entities: [afterRemove],
        },
      ],
      { category: 'Map', fixGridAtmos: false, entityProtos: new Map(), tileProtos: new Map() }
    );
    assert.ok(exp.yaml.includes('missingComponents:\n    - WarpPoint'), exp.yaml);

    const re = importSS14MapYaml(exp.yaml, { entityProtos: new Map(), tileProtos: new Map() });
    assert.deepEqual(re.grids[0].entities[0].missingComponents, ['WarpPoint']);

    // Restoring removes it from missingComponents
    const restored = restoreMissingComponent(afterRemove, 'WarpPoint');
    assert.equal(restored.missingComponents, undefined);
    assert.equal(mergeEntityComponents(restored, protoDefaults, 2).some((c) => c.type === 'WarpPoint'), true);
  });

  it('extracts contained child entity UIDs from ContainerContainer', () => {
    const ent: PlacedEntity = {
      uid: 1,
      protoId: 'LockerBase',
      x: 0,
      y: 0,
      rotation: 0,
      rawComponents: [
        {
          type: 'ContainerContainer',
          containers: {
            entity_storage: { ents: [101, 102] },
            slot_a: { ent: 103 },
          },
        },
      ],
    };
    assert.deepEqual(getContainedEntityUids(ent), [
      { containerId: 'entity_storage', uid: 101 },
      { containerId: 'entity_storage', uid: 102 },
      { containerId: 'slot_a', uid: 103 },
    ]);
  });

  it('round-trips raw component YAML including inline !type: tags and validates errors', () => {
    const comps = [
      { type: 'MetaData', name: 'Vault Door' },
      { type: 'ContainerContainer', containers: { stash: { __ss14Type: '!type:ContainerSlot' } } },
    ];
    const yaml = serializeVvComponentsYaml(comps);
    const parsed = parseVvComponentsYaml(yaml);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].name, 'Vault Door');
    assert.equal(parsed[1].containers.stash.__ss14Type, '!type:ContainerSlot');

    // Direct inline empty !type: tag typed by user
    const inlineParsed = parseVvComponentsYaml(`
- type: ContainerContainer
  containers:
    stash: !type:ContainerSlot {}
`);
    assert.equal(inlineParsed[0].containers.stash.__ss14Type, '!type:ContainerSlot');

    assert.throws(() => parseVvComponentsYaml('foo: bar'));
    assert.throws(() => parseVvComponentsYaml('- notAnObject'));
  });

  const ss14Root = process.env.SS14_ROOT || '';
  it('loads real SS14 prototype default components and component catalog', { skip: !ss14Root || !fs.existsSync(ss14Root) }, async () => {
    const { SS14Repository } = await import('../server/ss14-loader.ts');
    const repo = new SS14Repository(ss14Root, 'en-US');
    const comps = repo.getEntityDefaultComponents('AirlockGlass');
    assert.ok(comps && comps.length > 5, 'Expected AirlockGlass to have multiple components');
    assert.ok(comps.some((c) => c.type === 'Door' || c.type === 'Airlock'));

    const catalog = repo.getComponentCatalog();
    assert.ok(catalog.length > 50, `Expected >50 SS14 component types, got ${catalog.length}`);
    assert.ok(catalog.some((c) => c.type === 'Sprite'));
    assert.ok(catalog.some((c) => c.type === 'PointLight'));
  });
});
