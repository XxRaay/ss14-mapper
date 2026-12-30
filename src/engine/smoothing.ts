import type { EntityProto, PlacedEntity } from '../types/ss14.ts';
import { spriteCache, type RsiDir } from './sprites.ts';
import { drawPipeEntity } from './pipes.ts';

/**
 * Exact 1:1 port of SS14's Content.Client/IconSmoothing/IconSmoothSystem.cs
 * and Content.Client/Power/Visualizers/CableVisualizerSystem.cs
 */

// CornerFill flags (exact match to IconSmoothSystem.cs)
const CORNER_NONE = 0;
const CORNER_CCW = 1;
const CORNER_DIAG = 2;
const CORNER_CW = 4;

// CardinalConnectDirs / WireVisDirFlags (exact match to SS14)
const DIR_NORTH = 1;
const DIR_SOUTH = 2;
const DIR_EAST = 4;
const DIR_WEST = 8;

// SS14 Cardinal rotation index (0=South, 1=West, 2=North, 3=East — CW steps when pressing R)
export function rotationIndexToRsiDir(rotIdx: number): RsiDir {
  switch (((rotIdx % 4) + 4) % 4) {
    case 0:
      return 'South';
    case 1:
      return 'West';
    case 2:
      return 'North';
    case 3:
      return 'East';
    default:
      return 'South';
  }
}

function rotateVecBySS14Cardinal(dx: number, dy: number, rotIdx: number): [number, number] {
  // SS14 world space: +X = East, +Y = North
  // rotIdx 0 = 0°, 1 = 90° CW, 2 = 180°, 3 = 90° CCW
  const r = ((rotIdx % 4) + 4) % 4;
  if (r === 0) return [dx, dy];
  if (r === 1) return [dy, -dx]; // 90° CW
  if (r === 2) return [-dx, -dy]; // 180°
  return [-dy, dx]; // 90° CCW
}

export interface TileLookup {
  getEntitiesAtTile(tx: number, ty: number): PlacedEntity[];
  getProto(protoId: string): EntityProto | undefined;
}

function hasMatchingSmoothNeighbor(
  smoothKey: string,
  additionalKeys: string[],
  tx: number,
  ty: number,
  lookup: TileLookup
): boolean {
  const ents = lookup.getEntitiesAtTile(tx, ty);
  for (let i = 0; i < ents.length; i++) {
    const otherProto = lookup.getProto(ents[i].protoId);
    const otherSmooth = otherProto?.iconSmooth;
    if (!otherSmooth || !otherSmooth.key) continue;
    if (otherSmooth.key === smoothKey || additionalKeys.includes(otherSmooth.key)) {
      return true;
    }
  }
  return false;
}

function hasMatchingCableNeighbor(
  nodeGroup: string,
  tx: number,
  ty: number,
  lookup: TileLookup
): boolean {
  const ents = lookup.getEntitiesAtTile(tx, ty);
  for (let i = 0; i < ents.length; i++) {
    const otherProto = lookup.getProto(ents[i].protoId);
    if (otherProto?.cableVis?.nodeGroup === nodeGroup) return true;
  }
  return false;
}

/**
 * Compute exact corner fill tuple (ne, nw, sw, se) for IconSmoothingMode.Corners.
 * Exact copy of IconSmoothSystem.CalculateCornerFill!
 */
export function calculateCornerFill(
  proto: EntityProto,
  tx: number,
  ty: number,
  rotIdx: number,
  lookup: TileLookup
): [number, number, number, number] {
  const smooth = proto.iconSmooth;
  if (!smooth || !smooth.key) return [0, 0, 0, 0];

  const key = smooth.key;
  const add = smooth.additionalKeys;

  // SS14 world coords: +Y is North, -Y is South, +X is East, -X is West
  const n = hasMatchingSmoothNeighbor(key, add, tx, ty + 1, lookup);
  const ne = hasMatchingSmoothNeighbor(key, add, tx + 1, ty + 1, lookup);
  const e = hasMatchingSmoothNeighbor(key, add, tx + 1, ty, lookup);
  const se = hasMatchingSmoothNeighbor(key, add, tx + 1, ty - 1, lookup);
  const s = hasMatchingSmoothNeighbor(key, add, tx, ty - 1, lookup);
  const sw = hasMatchingSmoothNeighbor(key, add, tx - 1, ty - 1, lookup);
  const w = hasMatchingSmoothNeighbor(key, add, tx - 1, ty, lookup);
  const nw = hasMatchingSmoothNeighbor(key, add, tx - 1, ty + 1, lookup);

  let cornerNE = CORNER_NONE;
  let cornerSE = CORNER_NONE;
  let cornerSW = CORNER_NONE;
  let cornerNW = CORNER_NONE;

  const style = smooth.cornerStyle ?? 'legacy';
  if (style === 'cardinal') {
    const mapCardinal = (cw: boolean, ccw: boolean, diag: boolean): number => {
      if (!cw && !ccw) return 0;
      if (cw && ccw) return diag ? 6 : 5;
      return cw ? 1 : 2;
    };
    cornerSE = mapCardinal(s, e, se);
    cornerNE = mapCardinal(e, n, ne);
    cornerNW = mapCardinal(n, w, nw);
    cornerSW = mapCardinal(w, s, sw);
  } else {
    // Legacy SS14: CCW=1, DIAG=2, CW=4. Upstream/Corvax CornerSpriteSmoothing swaps 1 <-> 4.
    const bitCCW = style === 'cw1' ? CORNER_CW : CORNER_CCW;
    const bitCW = style === 'cw1' ? CORNER_CCW : CORNER_CW;

    if (n) {
      cornerNE |= bitCCW;
      cornerNW |= bitCW;
    }
    if (ne) cornerNE |= CORNER_DIAG;
    if (e) {
      cornerNE |= bitCW;
      cornerSE |= bitCCW;
    }
    if (se) cornerSE |= CORNER_DIAG;
    if (s) {
      cornerSE |= bitCW;
      cornerSW |= bitCCW;
    }
    if (sw) cornerSW |= CORNER_DIAG;
    if (w) {
      cornerSW |= bitCW;
      cornerNW |= bitCCW;
    }
    if (nw) cornerNW |= CORNER_DIAG;
  }

  // Rotate tuple matching IconSmoothSystem.cs lines 476-486 (0=South, 1=West, 2=North, 3=East)
  switch (((rotIdx % 4) + 4) % 4) {
    case 2: // North
      return [cornerSW, cornerSE, cornerNE, cornerNW];
    case 1: // West
      return [cornerSE, cornerNE, cornerNW, cornerSW];
    case 0: // South (default)
      return [cornerNE, cornerNW, cornerSW, cornerSE];
    default: // East
      return [cornerNW, cornerSW, cornerSE, cornerNE];
  }
}

/**
 * Draw an entity with exact SS14 IconSmooth / CableVisualizer logic centered at (0,0).
 */
export function drawSmoothedEntity(
  ctx: CanvasRenderingContext2D,
  proto: EntityProto,
  tx: number,
  ty: number,
  rotIdx: number,
  tilePx: number,
  lookup: TileLookup,
  overrideColor?: string
) {
  // 0. SS14 Atmos Pipes (PipeAppearance + AtmosPipeLayers + pipeConnector caps)
  if (proto.isPipe) {
    drawPipeEntity(ctx, proto, tx, ty, rotIdx, tilePx, lookup, overrideColor);
    return;
  }

  // 1. Power Cables (CableVisualizerSystem: N=1, S=2, E=4, W=8)
  if (proto.cableVis && proto.spritePath?.endsWith('.rsi')) {
    const ng = proto.cableVis.nodeGroup;
    let mask = 0;
    if (ng) {
      if (hasMatchingCableNeighbor(ng, tx, ty + 1, lookup)) mask |= DIR_NORTH;
      if (hasMatchingCableNeighbor(ng, tx, ty - 1, lookup)) mask |= DIR_SOUTH;
      if (hasMatchingCableNeighbor(ng, tx + 1, ty, lookup)) mask |= DIR_EAST;
      if (hasMatchingCableNeighbor(ng, tx - 1, ty, lookup)) mask |= DIR_WEST;
    }

    const meta = spriteCache.getRsiMeta(proto.spritePath);
    if (proto.layers.length > 0) {
      for (let i = 0; i < proto.layers.length; i++) {
        const l = proto.layers[i];
        const sp = l.sprite ?? proto.spritePath;
        if (!sp) continue;
        // Replace numeric suffix of statePrefix / extraLayerPrefix
        let stateName = l.state ?? `${proto.cableVis.statePrefix}${mask}`;
        if (i === 0 && proto.cableVis.statePrefix) {
          stateName = `${proto.cableVis.statePrefix}${mask}`;
        } else if (i === 1 && proto.cableVis.extraLayerPrefix) {
          stateName = `${proto.cableVis.extraLayerPrefix}${mask}`;
        } else if (l.state && /_\d+$/.test(l.state)) {
          stateName = l.state.replace(/_\d+$/, `_${mask}`);
        }
        const texPath = `${sp}/${stateName}.png`;
        const loaded = spriteCache.getImage(texPath);
        if (!loaded?.ok) continue;
        const rect = spriteCache.getRsiFrameRect(loaded.img, sp === proto.spritePath ? meta : spriteCache.getRsiMeta(sp), stateName, 'South');
        spriteCache.drawFrame(
          ctx,
          texPath,
          rect.sx,
          rect.sy,
          rect.sw,
          rect.sh,
          -tilePx / 2,
          -tilePx / 2,
          tilePx,
          tilePx,
          l.color
        );
      }
      return;
    }

    const stateName = `${proto.cableVis.statePrefix}${mask}`;
    const texPath = `${proto.spritePath}/${stateName}.png`;
    const loaded = spriteCache.getImage(texPath);
    if (loaded?.ok) {
      const rect = spriteCache.getRsiFrameRect(loaded.img, meta, stateName, 'South');
      spriteCache.drawFrame(ctx, texPath, rect.sx, rect.sy, rect.sw, rect.sh, -tilePx / 2, -tilePx / 2, tilePx, tilePx, proto.spriteColor);
    }
    return;
  }

  // 2. IconSmooth
  const smooth = proto.iconSmooth;
  if (smooth && smooth.mode !== 'NoSprite' && proto.spritePath?.endsWith('.rsi')) {
    const meta = spriteCache.getRsiMeta(proto.spritePath);
    const scale = proto.spriteScale ?? [1, 1];
    const w = tilePx * scale[0];
    const h = tilePx * scale[1];

    if (smooth.mode === 'Corners') {
      const [ne, nw, sw, se] = calculateCornerFill(proto, tx, ty, rotIdx, lookup);

      // Exact SS14 CornerLayers draw order & DirectionOffset:
      // SE -> None (RSI dir South)
      // NE -> CounterClockwise (RSI dir East)
      // NW -> Flip (RSI dir North)
      // SW -> Clockwise (RSI dir West)
      const corners: Array<[number, RsiDir]> = [
        [se, 'South'],
        [ne, 'East'],
        [nw, 'North'],
        [sw, 'West'],
      ];

      // Draw rotated if entity has non-zero rotation
      const needsCanvasRot = ((rotIdx % 4) + 4) % 4 !== 0;
      if (needsCanvasRot) {
        ctx.save();
        ctx.rotate((rotIdx * Math.PI) / 2);
      }

      for (const [fill, rsiDir] of corners) {
        const stateName = `${smooth.base}${fill}`;
        const texPath = `${proto.spritePath}/${stateName}.png`;
        const loaded = spriteCache.getImage(texPath);
        if (!loaded?.ok) continue;
        const rect = spriteCache.getRsiFrameRect(loaded.img, meta, stateName, rsiDir);
        spriteCache.drawFrame(ctx, texPath, rect.sx, rect.sy, rect.sw, rect.sh, -w / 2, -h / 2, w, h, proto.spriteColor);
      }

      if (needsCanvasRot) ctx.restore();
      return;
    }

    if (smooth.mode === 'CardinalFlags') {
      let dirs = 0;
      if (smooth.key) {
        if (hasMatchingSmoothNeighbor(smooth.key, smooth.additionalKeys, tx, ty + 1, lookup)) dirs |= DIR_NORTH;
        if (hasMatchingSmoothNeighbor(smooth.key, smooth.additionalKeys, tx, ty - 1, lookup)) dirs |= DIR_SOUTH;
        if (hasMatchingSmoothNeighbor(smooth.key, smooth.additionalKeys, tx + 1, ty, lookup)) dirs |= DIR_EAST;
        if (hasMatchingSmoothNeighbor(smooth.key, smooth.additionalKeys, tx - 1, ty, lookup)) dirs |= DIR_WEST;
      }
      const stateName = `${smooth.base}${dirs}`;
      const texPath = `${proto.spritePath}/${stateName}.png`;
      const loaded = spriteCache.getImage(texPath);
      if (loaded?.ok) {
        const rect = spriteCache.getRsiFrameRect(loaded.img, meta, stateName, 'South');
        spriteCache.drawFrame(ctx, texPath, rect.sx, rect.sy, rect.sw, rect.sh, -w / 2, -h / 2, w, h, proto.spriteColor);
      }
      return;
    }

    if (smooth.mode === 'Diagonal') {
      let matching = Boolean(smooth.key);
      if (smooth.key) {
        const checks: Array<[number, number]> = [
          [1, 0],
          [1, -1],
          [0, -1],
        ];
        for (const [cx, cy] of checks) {
          const [rx, ry] = rotateVecBySS14Cardinal(cx, cy, rotIdx);
          if (!hasMatchingSmoothNeighbor(smooth.key, smooth.additionalKeys, tx + rx, ty + ry, lookup)) {
            matching = false;
            break;
          }
        }
      }
      const stateName = `${smooth.base}${matching ? 1 : 0}`;
      const texPath = `${proto.spritePath}/${stateName}.png`;
      const loaded = spriteCache.getImage(texPath);
      if (loaded?.ok) {
        const dir = rotationIndexToRsiDir(rotIdx);
        const st = meta?.states?.find((s) => s.name === stateName);
        if (st && (st.directions ?? 1) >= 4) {
          const rect = spriteCache.getRsiFrameRect(loaded.img, meta, stateName, dir);
          spriteCache.drawFrame(ctx, texPath, rect.sx, rect.sy, rect.sw, rect.sh, -w / 2, -h / 2, w, h, proto.spriteColor);
        } else {
          ctx.save();
          ctx.rotate((rotIdx * Math.PI) / 2);
          const rect = spriteCache.getRsiFrameRect(loaded.img, meta, stateName, 'South');
          spriteCache.drawFrame(ctx, texPath, rect.sx, rect.sy, rect.sw, rect.sh, -w / 2, -h / 2, w, h, proto.spriteColor);
          ctx.restore();
        }
      }
      return;
    }
  }

  // 3. Regular multi-dir / static entity
  const dir = proto.noRot ? 'South' : rotationIndexToRsiDir(rotIdx);
  // Check if primary sprite has 4/8 directions in meta.json; if not, rotate on canvas
  let useCanvasRot = false;
  if (!proto.noRot && ((rotIdx % 4) + 4) % 4 !== 0) {
    const sp = proto.spritePath;
    if (sp?.endsWith('.rsi')) {
      const meta = spriteCache.getRsiMeta(sp);
      const stName = proto.spriteState ?? proto.layers[0]?.state ?? meta?.states?.[0]?.name;
      const st = meta?.states?.find((s) => s.name === stName);
      if (!st || (st.directions ?? 1) < 4) {
        useCanvasRot = true;
      }
    } else {
      useCanvasRot = true;
    }
  }

  if (useCanvasRot) {
    ctx.save();
    ctx.rotate((rotIdx * Math.PI) / 2);
    spriteCache.drawEntitySimple(ctx, proto, tilePx, 'South');
    ctx.restore();
  } else {
    spriteCache.drawEntitySimple(ctx, proto, tilePx, dir);
  }
}
