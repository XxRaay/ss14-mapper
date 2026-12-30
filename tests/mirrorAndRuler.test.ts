import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getMirrorCopies,
  mirrorCardinalRotation,
  mirrorCoord,
  mirrorDecalAngle,
  snapMirrorAxis,
} from '../src/engine/mirror.ts';
import {
  formatRulerLabel,
  measureRuler,
  snapRulerPoint,
} from '../src/engine/ruler.ts';

describe('mirror (symmetry)', () => {
  it('snaps mirror axes to 0.5 increments (tile center or seam)', () => {
    assert.equal(snapMirrorAxis(0.1), 0);
    assert.equal(snapMirrorAxis(0.4), 0.5);
    assert.equal(snapMirrorAxis(-1.7), -1.5);
  });

  it('mirrors coordinates across center (integer) and seam (.5) axes and deduplicates on-axis copies', () => {
    assert.deepEqual(mirrorCoord(3, 2, 0, 0, 'x'), [-3, 2]);
    assert.deepEqual(mirrorCoord(3, 2, 0, 0, 'y'), [3, -2]);
    assert.deepEqual(mirrorCoord(3, 2, 0, 0, 'both'), [-3, -2]);
    assert.deepEqual(mirrorCoord(0, 0, 0.5, 0.5, 'x'), [1, 0]);

    // On-axis point only emits 1 copy
    assert.equal(getMirrorCopies(0, 0, { mode: 'both', axisX: 0, axisY: 0 }).length, 1);
    // Point on X axis in 'both' mode emits 2 copies (mirrored across Y only)
    assert.equal(getMirrorCopies(0, 4, { mode: 'both', axisX: 0, axisY: 0 }).length, 2);
    // General point in 'both' mode emits 4 unique copies
    assert.equal(getMirrorCopies(2, 3, { mode: 'both', axisX: 0, axisY: 0 }).length, 4);
  });

  it('mirrors SS14 cardinal rotations (0=S, 1=W, 2=N, 3=E) and decal angles', () => {
    assert.equal(mirrorCardinalRotation(1, 'x'), 3); // W -> E
    assert.equal(mirrorCardinalRotation(3, 'x'), 1); // E -> W
    assert.equal(mirrorCardinalRotation(0, 'x'), 0); // S -> S
    assert.equal(mirrorCardinalRotation(0, 'y'), 2); // S -> N
    assert.equal(mirrorCardinalRotation(2, 'y'), 0); // N -> S
    assert.equal(mirrorCardinalRotation(1, 'y'), 1); // W -> W
    assert.equal(mirrorCardinalRotation(1, 'both'), 3);
    assert.equal(mirrorCardinalRotation(0, 'both'), 2);

    assert.equal(mirrorDecalAngle(45, 'x'), 315);
    assert.equal(mirrorDecalAngle(45, 'y'), 135);
    assert.equal(mirrorDecalAngle(45, 'both'), 225);
    assert.equal(mirrorDecalAngle(0, 'x'), 0);
  });
});

describe('ruler', () => {
  it('snaps to tile centers, corners, and free precision', () => {
    assert.deepEqual(snapRulerPoint(1.2, -0.4, 'centers'), { x: 1, y: 0 });
    assert.deepEqual(snapRulerPoint(1.2, -0.4, 'corners'), { x: 1.5, y: -0.5 });
    assert.deepEqual(snapRulerPoint(1.234, -0.567, 'free'), { x: 1.23, y: -0.57 });
  });

  it('measures distance, deltas, angle, and formats readable label', () => {
    const m = measureRuler({ x: 0, y: 0 }, { x: 3, y: 4 });
    assert.equal(m.dx, 3);
    assert.equal(m.dy, 4);
    assert.equal(m.distance, 5);
    assert.equal(formatRulerLabel({ x: 0, y: 0 }, { x: 3, y: 4 }, 'tiles'), '5 tiles · ΔX 3 · ΔY 4');
    assert.equal(formatRulerLabel({ x: 2, y: 2 }, { x: 2, y: 2 }, 'тайл.'), '0 тайл. · ΔX 0 · ΔY 0');
  });
});
