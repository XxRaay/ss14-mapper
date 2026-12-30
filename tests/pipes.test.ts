import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getConnectedPipeMask,
  getNeighborPipesMask,
  isBasicGasPipeId,
  maskToGasPipeShape,
  oppositeBit,
  PIPE_E,
  PIPE_N,
  PIPE_S,
  PIPE_W,
  rotatePipeMask,
} from '../src/engine/pipes.ts';
import type { EntityProto, PlacedEntity } from '../src/types/ss14.ts';
import type { TileLookup } from '../src/engine/smoothing.ts';

function makePipeProto(id: string, pipeDirs: number, pipeLayer: 0 | 1 | 2 = 0): EntityProto {
  return {
    id,
    name: id,
    rawName: id,
    suffix: null,
    category: 'pipes',
    folder: '',
    spritePath: null,
    spriteState: null,
    layers: [],
    drawDepth: 0,
    placementMode: 'SnapgridCenter',
    airtight: false,
    iconSmooth: null,
    cableVis: null,
    isPipe: true,
    pipeDirs,
    pipeLayer,
  };
}

function makeLookup(ents: PlacedEntity[], protos: EntityProto[]): TileLookup {
  const byTile = new Map<string, PlacedEntity[]>();
  for (const e of ents) {
    const k = `${Math.round(e.x)},${Math.round(e.y)}`;
    const list = byTile.get(k) ?? [];
    list.push(e);
    byTile.set(k, list);
  }
  const pMap = new Map(protos.map((p) => [p.id, p]));
  return {
    getEntitiesAtTile: (tx, ty) => byTile.get(`${tx},${ty}`) ?? [],
    getProto: (id) => pMap.get(id),
  };
}

describe('pipes', () => {
  it('detects basic gas pipes across all 3 layers', () => {
    assert.equal(isBasicGasPipeId('GasPipeStraight'), true);
    assert.equal(isBasicGasPipeId('GasPipeBendAlt1'), true);
    assert.equal(isBasicGasPipeId('GasPipeFourwayAlt2'), true);
    assert.equal(isBasicGasPipeId('SmokingPipe'), false);
    assert.equal(isBasicGasPipeId('DisposalPipe'), false);
  });

  it('rotates PipeDirection bitmask CW accurately', () => {
    assert.equal(rotatePipeMask(PIPE_N, 0), PIPE_N);
    assert.equal(rotatePipeMask(PIPE_N, 1), PIPE_E);
    assert.equal(rotatePipeMask(PIPE_N, 2), PIPE_S);
    assert.equal(rotatePipeMask(PIPE_N, 3), PIPE_W);
    assert.equal(rotatePipeMask(PIPE_N | PIPE_S, 1), PIPE_E | PIPE_W);
    assert.equal(oppositeBit(PIPE_N), PIPE_S);
    assert.equal(oppositeBit(PIPE_E), PIPE_W);
  });

  it('maps all 16 masks to valid SS14 pipe shapes for each layer', () => {
    assert.deepEqual(maskToGasPipeShape(0, 0), { protoId: 'GasPipeStraight', rotation: 0 });
    assert.deepEqual(maskToGasPipeShape(PIPE_N | PIPE_S, 0), { protoId: 'GasPipeStraight', rotation: 0 });
    assert.deepEqual(maskToGasPipeShape(PIPE_E | PIPE_W, 1), { protoId: 'GasPipeStraightAlt1', rotation: 1 });
    assert.deepEqual(maskToGasPipeShape(PIPE_S | PIPE_W, 0), { protoId: 'GasPipeBend', rotation: 0 });
    assert.deepEqual(maskToGasPipeShape(PIPE_W | PIPE_N, 0), { protoId: 'GasPipeBend', rotation: 1 });
    assert.deepEqual(maskToGasPipeShape(PIPE_N | PIPE_E, 0), { protoId: 'GasPipeBend', rotation: 2 });
    assert.deepEqual(maskToGasPipeShape(PIPE_E | PIPE_S, 0), { protoId: 'GasPipeBend', rotation: 3 });
    assert.deepEqual(maskToGasPipeShape(PIPE_S | PIPE_E | PIPE_W, 2), { protoId: 'GasPipeTJunctionAlt2', rotation: 0 });
    assert.deepEqual(maskToGasPipeShape(PIPE_N | PIPE_S | PIPE_E | PIPE_W, 0), { protoId: 'GasPipeFourway', rotation: 0 });
    assert.deepEqual(maskToGasPipeShape(PIPE_S, 0), { protoId: 'GasPipeHalf', rotation: 0 });
    assert.deepEqual(maskToGasPipeShape(PIPE_N, 0), { protoId: 'GasPipeHalf', rotation: 2 });
  });

  it('isolates pipe layers when computing neighbor & connector masks', () => {
    const straight0 = makePipeProto('GasPipeStraight', PIPE_N | PIPE_S, 0);
    const straight1 = makePipeProto('GasPipeStraightAlt1', PIPE_N | PIPE_S, 1);
    const ents: PlacedEntity[] = [
      { uid: 1, protoId: 'GasPipeStraight', x: 0, y: 0, rotation: 0 },
      { uid: 2, protoId: 'GasPipeStraight', x: 0, y: 1, rotation: 0 }, // connects N on layer 0
      { uid: 3, protoId: 'GasPipeStraightAlt1', x: 0, y: -1, rotation: 0 }, // layer 1 -> must NOT connect!
    ];
    const lookup = makeLookup(ents, [straight0, straight1]);
    assert.equal(getConnectedPipeMask(straight0, 0, 0, 0, lookup), PIPE_N);
    assert.equal(getNeighborPipesMask(0, 0, 0, lookup), PIPE_N);
    assert.equal(getNeighborPipesMask(0, 0, 1, lookup), PIPE_S);
  });
});
