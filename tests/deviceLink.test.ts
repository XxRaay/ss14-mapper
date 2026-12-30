import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  applyDefaultLinks,
  clearEntityLinks,
  collectAllLinksForGrid,
  computeDefaultLinkPairs,
  detectEntityLinkedPortsFormat,
  ensureSinkComponent,
  formatDeviceAddress,
  getEntityLinkedPairs,
  getRawLinkedPorts,
  toggleEntityLink,
} from '../src/engine/deviceLink.ts';
import { exportSS14MapYaml, importSS14MapYaml } from '../src/engine/ss14MapIO.ts';
import type { DevicePortProto, PlacedEntity, SerializedGridData } from '../src/types/ss14.ts';

const sourcePortProtos = new Map<string, DevicePortProto>([
  ['Pressed', { id: 'Pressed', name: 'Pressed', defaultLinks: ['Toggle', 'Trigger', 'Timer'] }],
  ['DoorStatus', { id: 'DoorStatus', name: 'DoorStatus', defaultLinks: ['DoorBolt'] }],
]);

function makeEnt(uid: number, protoId: string): PlacedEntity {
  return { uid, protoId, x: uid, y: 0, rotation: 0 };
}

describe('DeviceLinking (Net#Link ™)', () => {
  it('toggles, reads, and clears radio port links cleanly', () => {
    let btn = makeEnt(10, 'SignalButton');
    let door = makeEnt(20, 'AirlockGlass');

    assert.deepEqual(getEntityLinkedPairs(btn, door), []);

    // Add link
    const add = toggleEntityLink(btn, door, 'Pressed', 'Open');
    assert.equal(add.added, true);
    btn = add.source;
    door = ensureSinkComponent(door);
    assert.deepEqual(getEntityLinkedPairs(btn, door), [['Pressed', 'Open']]);
    assert.ok(door.rawComponents?.some((c) => c.type === 'DeviceLinkSink'));

    // Add second link
    btn = toggleEntityLink(btn, door, 'Pressed', 'Close').source;
    assert.equal(getEntityLinkedPairs(btn, door).length, 2);

    // Toggle first link off
    const rem = toggleEntityLink(btn, door, 'Pressed', 'Open');
    assert.equal(rem.added, false);
    btn = rem.source;
    assert.deepEqual(getEntityLinkedPairs(btn, door), [['Pressed', 'Close']]);

    // Clear all links (and verify empty DeviceLinkSource is cleaned up!)
    btn = clearEntityLinks(btn, door);
    assert.deepEqual(getEntityLinkedPairs(btn, door), []);
    assert.equal(btn.rawComponents, undefined);
  });

  it('computes and applies default links matching SourcePortPrototype.defaultLinks', () => {
    const btn = makeEnt(1, 'SignalButton');
    const door = makeEnt(2, 'BlastDoor');
    const defaults = computeDefaultLinkPairs(['Pressed'], ['Open', 'Toggle', 'Timer'], sourcePortProtos);
    assert.deepEqual(defaults, [
      ['Pressed', 'Toggle'],
      ['Pressed', 'Timer'],
    ]);

    const updated = applyDefaultLinks(btn, door, defaults);
    assert.deepEqual(getEntityLinkedPairs(updated, door), [
      ['Pressed', 'Toggle'],
      ['Pressed', 'Timer'],
    ]);
  });

  it('collects resolved grid links and formats deterministic SS14 hex addresses', () => {
    let btn = makeEnt(1, 'SignalButton');
    const door = makeEnt(2, 'BlastDoor');
    btn = toggleEntityLink(btn, door, 'Pressed', 'Toggle').source;
    const links = collectAllLinksForGrid([btn, door]);
    assert.equal(links.length, 1);
    assert.equal(links[0].source.uid, 1);
    assert.equal(links[0].sink.uid, 2);
    assert.deepEqual(links[0].pairs, [['Pressed', 'Toggle']]);

    const addr = formatDeviceAddress(btn);
    assert.match(addr, /^[0-9A-F]{8}$/);
    const customDn: PlacedEntity = {
      ...btn,
      rawComponents: [{ type: 'DeviceNetwork', address: 'DEAD1234' }],
    };
    assert.equal(formatDeviceAddress(customDn), 'DEAD1234');
  });

  it('round-trips DeviceLinkSource.linkedPorts through SS14 YAML v7 with remapped UIDs', () => {
    let btn = makeEnt(42, 'SignalButton');
    let door = makeEnt(99, 'BlastDoor');
    btn = toggleEntityLink(btn, door, 'Pressed', 'Toggle').source;
    door = ensureSinkComponent(door);

    const grid: SerializedGridData = {
      uid: 2,
      name: 'radio-test',
      offsetX: 0,
      offsetY: 0,
      isShuttle: false,
      hasAtmos: false,
      visible: true,
      tiles: new Map([
        ['0,0', { id: 'FloorSteel', variant: 0 }],
        ['1,0', { id: 'FloorSteel', variant: 0 }],
      ]),
      decals: [],
      entities: [btn, door],
    };

    const exp = exportSS14MapYaml([grid], {
      category: 'Map',
      fixGridAtmos: false,
      entityProtos: new Map(),
      tileProtos: new Map(),
    });
    assert.ok(exp.yaml.includes('type: DeviceLinkSource'));
    assert.ok(exp.yaml.includes('linkedPorts:'));
    // In exported map: 1=MapEntity, 2=Grid, 3=btn, 4=door -> linkedPorts key MUST be 4!
    assert.ok(exp.yaml.includes('        4:'), `Expected remapped sink UID 4 in:\n${exp.yaml}`);

    const re = importSS14MapYaml(exp.yaml, { entityProtos: new Map(), tileProtos: new Map() });
    const reBtn = re.grids[0].entities.find((e) => e.protoId === 'SignalButton')!;
    const reDoor = re.grids[0].entities.find((e) => e.protoId === 'BlastDoor')!;
    assert.deepEqual(getEntityLinkedPairs(reBtn, reDoor), [['Pressed', 'Toggle']]);
  });

  const ss14Root = process.env.SS14_ROOT || '';
  const boxPath = ss14Root ? `${ss14Root}/Resources/Maps/box.yml` : '';
  it('preserves and validly remaps real box.yml DeviceLinkSource radio links', { skip: !boxPath || !fs.existsSync(boxPath) }, () => {
    const raw = fs.readFileSync(boxPath, 'utf8');
    const imp = importSS14MapYaml(raw, { entityProtos: new Map(), tileProtos: new Map() });
    const impLinks = collectAllLinksForGrid(imp.grids[0].entities);
    assert.ok(impLinks.length > 20, `Expected real radio links in box.yml, got ${impLinks.length}`);

    const exp = exportSS14MapYaml(imp.grids, {
      category: 'Map',
      fixGridAtmos: false,
      entityProtos: new Map(),
      tileProtos: new Map(),
    });
    const re = importSS14MapYaml(exp.yaml, { entityProtos: new Map(), tileProtos: new Map() });
    const reLinks = collectAllLinksForGrid(re.grids[0].entities);
    assert.equal(reLinks.length, impLinks.length);
  });

  it('reads upstream { source, sink } object format without losing existing links on toggle/clear', () => {
    const src: PlacedEntity = {
      uid: 180,
      protoId: 'AirlockBrigGlassLocked',
      x: 0,
      y: 0,
      rotation: 0,
      rawComponents: [
        {
          type: 'DeviceLinkSource',
          linkedPorts: {
            182: [{ source: 'DoorStatus', sink: 'Close' }],
            183: [{ source: 'DoorStatus', sink: 'Close' }],
          },
        },
      ],
    };
    const sink1 = makeEnt(1, 'BlastDoor');
    const sink182 = makeEnt(182, 'AirlockBrigGlassLocked');
    const sink183 = makeEnt(183, 'AirlockBrigGlassLocked');

    assert.equal(detectEntityLinkedPortsFormat(src), 'object');
    assert.deepEqual(getRawLinkedPorts(src), {
      182: [['DoorStatus', 'Close']],
      183: [['DoorStatus', 'Close']],
    });
    assert.equal(collectAllLinksForGrid([src, sink182, sink183]).length, 2);

    // Adding a link to sink 1 must keep 182 and 183 intact AND write in object format
    const added = toggleEntityLink(src, sink1, 'Pressed', 'Toggle').source;
    const rawAfterAdd = added.rawComponents?.find((c) => c.type === 'DeviceLinkSource')?.linkedPorts;
    assert.deepEqual(rawAfterAdd, {
      1: [{ source: 'Pressed', sink: 'Toggle' }],
      182: [{ source: 'DoorStatus', sink: 'Close' }],
      183: [{ source: 'DoorStatus', sink: 'Close' }],
    });

    // Removing one link keeps the others untouched
    const removed = toggleEntityLink(added, sink182, 'DoorStatus', 'Close').source;
    const rawAfterRem = removed.rawComponents?.find((c) => c.type === 'DeviceLinkSource')?.linkedPorts;
    assert.deepEqual(rawAfterRem, {
      1: [{ source: 'Pressed', sink: 'Toggle' }],
      183: [{ source: 'DoorStatus', sink: 'Close' }],
    });

    // Clearing sink 1 keeps 183 intact
    const cleared = clearEntityLinks(removed, sink1);
    assert.deepEqual(getEntityLinkedPairs(cleared, sink183), [['DoorStatus', 'Close']]);
    assert.deepEqual(getEntityLinkedPairs(cleared, sink1), []);
  });

  it('round-trips upstream source/sink YAML and respects preferred export format', () => {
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
- proto: AirlockBrigGlassLocked
  entities:
  - uid: 10
    components:
    - type: Transform
      pos: 0.5,0.5
      parent: 2
    - type: DeviceLinkSource
      linkedPorts:
        11:
        - source: DoorStatus
          sink: Close
  - uid: 11
    components:
    - type: Transform
      pos: 1.5,0.5
      parent: 2
    - type: DeviceLinkSink
`;
    const imp = importSS14MapYaml(yaml, { entityProtos: new Map(), tileProtos: new Map() });
    assert.equal(imp.linkedPortsFormat, 'object');
    const links = collectAllLinksForGrid(imp.grids[0].entities);
    assert.equal(links.length, 1);
    assert.deepEqual(links[0].pairs, [['DoorStatus', 'Close']]);

    // Default export preserves object format
    const expObj = exportSS14MapYaml(imp.grids, {
      category: 'Map',
      fixGridAtmos: false,
      entityProtos: new Map(),
      tileProtos: new Map(),
    });
    assert.ok(expObj.yaml.includes('- source: DoorStatus\n          sink: Close'), expObj.yaml);

    // Explicit tuple export converts cleanly
    const expTuple = exportSS14MapYaml(imp.grids, {
      category: 'Map',
      fixGridAtmos: false,
      linkedPortsFormat: 'tuple',
      entityProtos: new Map(),
      tileProtos: new Map(),
    });
    assert.ok(expTuple.yaml.includes('- - DoorStatus\n          - Close'), expTuple.yaml);

    // Explicit object export converts tuple back to object format
    const reTuple = importSS14MapYaml(expTuple.yaml, { entityProtos: new Map(), tileProtos: new Map() });
    assert.equal(reTuple.linkedPortsFormat, 'tuple');
    const expBackToObj = exportSS14MapYaml(reTuple.grids, {
      category: 'Map',
      fixGridAtmos: false,
      linkedPortsFormat: 'object',
      entityProtos: new Map(),
      tileProtos: new Map(),
    });
    assert.ok(expBackToObj.yaml.includes('- source: DoorStatus\n          sink: Close'), expBackToObj.yaml);
  });
});
