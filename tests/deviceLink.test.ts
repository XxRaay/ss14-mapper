import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  applyDefaultLinks,
  clearEntityLinks,
  collectAllLinksForGrid,
  computeDefaultLinkPairs,
  ensureSinkComponent,
  formatDeviceAddress,
  getEntityLinkedPairs,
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
});
