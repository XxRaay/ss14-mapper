import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  entityHasAccessOverride,
  entityHasAccessReader,
  flattenAccessTags,
  formatAccessSummary,
  getEntityAccessGroups,
  normalizeAccessMatrix,
  resetEntityAccessOverride,
  setEntityAccessGroups,
  toggleAccessInGroup,
} from '../src/engine/access.ts';
import type { EntityProto, PlacedEntity } from '../src/types/ss14.ts';

const airlockProto: EntityProto = {
  id: 'AirlockCommandLocked',
  name: 'Command Airlock',
  rawName: 'Command Airlock',
  category: 'doors',
  folder: 'Structures/Doors',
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
  hasAccessReader: true,
  defaultAccess: [['Command']],
  hideInMenu: false,
};

describe('Access Configurator (AccessReader)', () => {
  it('reads prototype defaults, toggles OR/AND groups, overrides, resets, and respects missingComponents', () => {
    const base: PlacedEntity = { uid: 1, protoId: 'AirlockCommandLocked', x: 0, y: 0, rotation: 0 };

    assert.equal(entityHasAccessReader(base, airlockProto), true);
    assert.equal(entityHasAccessOverride(base), false);
    assert.deepEqual(getEntityAccessGroups(base, airlockProto), [['Command']]);
    assert.equal(formatAccessSummary([['Command']]), 'Command');

    // Add Security to group 0 (Command AND Security)
    const andGroups = toggleAccessInGroup([['Command']], 0, 'Security');
    assert.deepEqual(andGroups, [['Command', 'Security']]);
    assert.equal(formatAccessSummary(andGroups), 'Command+Security');

    // Add Engineering in OR group 1
    const orGroups = toggleAccessInGroup(andGroups, 1, 'Engineering');
    assert.deepEqual(orGroups, [['Command', 'Security'], ['Engineering']]);
    assert.equal(formatAccessSummary(orGroups), 'Command+Security | Engineering');
    assert.deepEqual(flattenAccessTags(orGroups), ['Command', 'Security', 'Engineering']);

    // Write override to entity
    const modified = setEntityAccessGroups(base, orGroups);
    assert.equal(entityHasAccessOverride(modified), true);
    assert.deepEqual(getEntityAccessGroups(modified, airlockProto), orGroups);

    // Explicitly open (access: []) overrides prototype default
    const opened = setEntityAccessGroups(modified, []);
    assert.deepEqual(getEntityAccessGroups(opened, airlockProto), []);
    assert.equal(formatAccessSummary([]), 'OPEN');

    // Reset reverts to prototype default
    const reset = resetEntityAccessOverride(opened);
    assert.equal(entityHasAccessOverride(reset), false);
    assert.deepEqual(getEntityAccessGroups(reset, airlockProto), [['Command']]);

    // Removed AccessReader (missingComponents) reports no reader & OPEN
    const stripped: PlacedEntity = { ...base, missingComponents: ['AccessReader'] };
    assert.equal(entityHasAccessReader(stripped, airlockProto), false);
    assert.deepEqual(getEntityAccessGroups(stripped, airlockProto), []);

    // Setting access restores AccessReader from missingComponents
    const restored = setEntityAccessGroups(stripped, [['Cargo']]);
    assert.equal(restored.missingComponents, undefined);
    assert.equal(entityHasAccessReader(restored, airlockProto), true);
    assert.deepEqual(getEntityAccessGroups(restored, airlockProto), [['Cargo']]);
  });

  it('normalizes malformed access matrices cleanly', () => {
    assert.deepEqual(normalizeAccessMatrix(null), []);
    assert.deepEqual(normalizeAccessMatrix([['Command', 'Command', ''], [], 'bad', [123, 'Cargo']]), [
      ['Command'],
      ['Cargo'],
    ]);
  });

  const ss14Root = process.env.SS14_ROOT || '';
  it('loads real SS14 accessLevels and accessGroups from repository', { skip: !ss14Root || !fs.existsSync(ss14Root) }, async () => {
    const { SS14Repository } = await import('../server/ss14-loader.ts');
    const repo = new SS14Repository(ss14Root, 'en-US');
    const idx = repo.getIndex(true);
    assert.ok((idx.accessLevels?.length ?? 0) > 20, `Expected >20 access levels, got ${idx.accessLevels?.length}`);
    assert.ok((idx.accessGroups?.length ?? 0) > 5, `Expected >5 access groups, got ${idx.accessGroups?.length}`);
    assert.ok(idx.accessLevels?.some((l) => l.id === 'Command'));
    assert.ok(idx.accessGroups?.some((g) => g.id === 'Security'));
    const cmdDoor = idx.entities.find((e) => e.hasAccessReader && e.defaultAccess?.some((g) => g.includes('Command')));
    assert.ok(cmdDoor, 'Expected at least one entity with default Command access');

    // Verify SS14 airlocks that delegate to ContainerFill DoorElectronics resolve original accesses!
    const airlockCmd = idx.entities.find((e) => e.id === 'AirlockCommandLocked');
    assert.ok(airlockCmd, 'Expected AirlockCommandLocked');
    assert.equal(airlockCmd.accessProviderContainer, 'board');
    assert.deepEqual(airlockCmd.defaultAccess, [['Command']]);

    const airlockBarKitchen = idx.entities.find((e) => e.id === 'AirlockBarKitchenLocked');
    assert.deepEqual(airlockBarKitchen?.defaultAccess, [['Bar'], ['Kitchen']]);

    // Overriding access on a board-backed airlock MUST set containerAccessProvider: null
    const overridden = setEntityAccessGroups(
      { uid: 5, protoId: 'AirlockCommandLocked', x: 0, y: 0, rotation: 0 },
      [['Engineering']],
      airlockCmd
    );
    const arComp = overridden.rawComponents?.find((c) => c.type === 'AccessReader');
    assert.equal(arComp?.containerAccessProvider, null);
    assert.deepEqual(arComp?.access, [['Engineering']]);
  });
});
