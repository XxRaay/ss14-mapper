import type { EntityProto, PlacedEntity } from '../types/ss14.ts';
import type { TileLookup } from './smoothing.ts';
import { spriteCache, type RsiDir } from './sprites.ts';

export const PIPE_N = 1;
export const PIPE_S = 2;
export const PIPE_E = 4;
export const PIPE_W = 8;

// Exact 1:1 palette from SS14 Resources/Prototypes/Entities/Objects/Tools/spray_painter.yml (SprayPainter.colorPalette)
export const SS14_PIPE_COLORS: Array<{ key: string; name: string; nameEn: string; hex: string }> = [
  // Standard atmos pipes
  { key: 'distro', name: 'Подача / distro', nameEn: 'Distro', hex: '#0055CC' },
  { key: 'waste', name: 'Отходы / waste', nameEn: 'Waste', hex: '#990000' },
  { key: 'air', name: 'Воздух / air (cyan)', nameEn: 'Air / Cyan', hex: '#03FCD3' },
  { key: 'mix', name: 'Смесь / mix (brown)', nameEn: 'Mix / Brown', hex: '#947507' },
  // SprayPainter colors
  { key: 'red', name: 'Красный', nameEn: 'Red', hex: '#FF1212' },
  { key: 'yellow', name: 'Жёлтый', nameEn: 'Yellow', hex: '#B3A234' },
  { key: 'green', name: 'Зелёный', nameEn: 'Green', hex: '#3AB334' },
  { key: 'blue', name: 'Синий', nameEn: 'Blue', hex: '#0335FC' },
  { key: 'white', name: 'Белый', nameEn: 'White', hex: '#FFFFFF' },
  { key: 'black', name: 'Чёрный', nameEn: 'Black', hex: '#333333' },
];

const BASIC_PIPE_BASE_IDS = new Set([
  'GasPipeHalf',
  'GasPipeStraight',
  'GasPipeBend',
  'GasPipeTJunction',
  'GasPipeFourway',
  'GasPipeHalfAlt1',
  'GasPipeStraightAlt1',
  'GasPipeBendAlt1',
  'GasPipeTJunctionAlt1',
  'GasPipeFourwayAlt1',
  'GasPipeHalfAlt2',
  'GasPipeStraightAlt2',
  'GasPipeBendAlt2',
  'GasPipeTJunctionAlt2',
  'GasPipeFourwayAlt2',
]);

export function isBasicGasPipeId(id: string): boolean {
  return BASIC_PIPE_BASE_IDS.has(id);
}

/**
 * Rotate a PipeDirection bitmask (N=1, S=2, E=4, W=8) by rotIdx * 90° clockwise
 * matching SS14's LocalRotation (0=South, 1=West/90°CW, 2=North/180°, 3=East/270°CW).
 */
export function rotatePipeMask(mask: number, rotIdx: number): number {
  let m = mask;
  const steps = ((rotIdx % 4) + 4) % 4;
  for (let i = 0; i < steps; i++) {
    let next = 0;
    if (m & PIPE_N) next |= PIPE_E;
    if (m & PIPE_E) next |= PIPE_S;
    if (m & PIPE_S) next |= PIPE_W;
    if (m & PIPE_W) next |= PIPE_N;
    m = next;
  }
  return m;
}

export function oppositeBit(bit: number): number {
  if (bit === PIPE_N) return PIPE_S;
  if (bit === PIPE_S) return PIPE_N;
  if (bit === PIPE_E) return PIPE_W;
  return PIPE_E;
}

function getEffectivePipeDirs(proto: EntityProto, rotIdx: number): number {
  const base = proto.pipeDirs ?? 0;
  return base ? rotatePipeMask(base, rotIdx) : 0;
}

function hasConnectingNeighbor(
  tx: number,
  ty: number,
  layer: number,
  neededDirBit: number,
  lookup: TileLookup,
  allowAutoPipeAnyDir = false
): boolean {
  const ents = lookup.getEntitiesAtTile(tx, ty);
  for (let i = 0; i < ents.length; i++) {
    const other = ents[i];
    const otherProto = lookup.getProto(other.protoId);
    if (!otherProto || !otherProto.isPipe) continue;
    if ((otherProto.pipeLayer ?? 0) !== layer) continue;
    if (allowAutoPipeAnyDir && isBasicGasPipeId(other.protoId)) return true;
    const otherMask = getEffectivePipeDirs(otherProto, other.rotation);
    if (otherMask & neededDirBit) return true;
  }
  return false;
}

/**
 * Compute world-space connected directions bitmask for pipe flange caps (pipeConnector).
 */
export function getConnectedPipeMask(
  proto: EntityProto,
  tx: number,
  ty: number,
  rotIdx: number,
  lookup: TileLookup
): number {
  if (!proto.isPipe || !proto.pipeDirs) return 0;
  const myMask = getEffectivePipeDirs(proto, rotIdx);
  const layer = proto.pipeLayer ?? 0;
  let connected = 0;
  if ((myMask & PIPE_N) && hasConnectingNeighbor(tx, ty + 1, layer, PIPE_S, lookup)) connected |= PIPE_N;
  if ((myMask & PIPE_S) && hasConnectingNeighbor(tx, ty - 1, layer, PIPE_N, lookup)) connected |= PIPE_S;
  if ((myMask & PIPE_E) && hasConnectingNeighbor(tx + 1, ty, layer, PIPE_W, lookup)) connected |= PIPE_E;
  if ((myMask & PIPE_W) && hasConnectingNeighbor(tx - 1, ty, layer, PIPE_E, lookup)) connected |= PIPE_W;
  return connected;
}

function layerSuffix(layer: 0 | 1 | 2): string {
  return layer === 1 ? 'Alt1' : layer === 2 ? 'Alt2' : '';
}

/**
 * Given a desired world-space connection mask (N=1, S=2, E=4, W=8) on a pipe layer,
 * return the exact SS14 prototype ID and cardinal rotation (0..3)!
 */
export function maskToGasPipeShape(
  mask: number,
  layer: 0 | 1 | 2
): { protoId: string; rotation: number } {
  const sfx = layerSuffix(layer);
  const n = Boolean(mask & PIPE_N);
  const s = Boolean(mask & PIPE_S);
  const e = Boolean(mask & PIPE_E);
  const w = Boolean(mask & PIPE_W);
  const count = (n ? 1 : 0) + (s ? 1 : 0) + (e ? 1 : 0) + (w ? 1 : 0);

  if (count === 4) return { protoId: `GasPipeFourway${sfx}`, rotation: 0 };
  if (count === 3) {
    // TSouth default (0) = S+E+W (missing N)
    if (!n) return { protoId: `GasPipeTJunction${sfx}`, rotation: 0 };
    if (!e) return { protoId: `GasPipeTJunction${sfx}`, rotation: 1 };
    if (!s) return { protoId: `GasPipeTJunction${sfx}`, rotation: 2 };
    return { protoId: `GasPipeTJunction${sfx}`, rotation: 3 };
  }
  if (count === 2) {
    if (n && s) return { protoId: `GasPipeStraight${sfx}`, rotation: 0 };
    if (e && w) return { protoId: `GasPipeStraight${sfx}`, rotation: 1 };
    // SWBend default (0) = S+W
    if (s && w) return { protoId: `GasPipeBend${sfx}`, rotation: 0 };
    if (w && n) return { protoId: `GasPipeBend${sfx}`, rotation: 1 };
    if (n && e) return { protoId: `GasPipeBend${sfx}`, rotation: 2 };
    return { protoId: `GasPipeBend${sfx}`, rotation: 3 };
  }
  if (count === 1) {
    // Half default (0) = S
    if (s) return { protoId: `GasPipeHalf${sfx}`, rotation: 0 };
    if (w) return { protoId: `GasPipeHalf${sfx}`, rotation: 1 };
    if (n) return { protoId: `GasPipeHalf${sfx}`, rotation: 2 };
    return { protoId: `GasPipeHalf${sfx}`, rotation: 3 };
  }
  return { protoId: `GasPipeStraight${sfx}`, rotation: 0 };
}

/**
 * Compute neighboring pipe mask for auto-shaping a basic GasPipe* tile.
 */
export function getNeighborPipesMask(
  tx: number,
  ty: number,
  layer: 0 | 1 | 2,
  lookup: TileLookup
): number {
  let mask = 0;
  if (hasConnectingNeighbor(tx, ty + 1, layer, PIPE_S, lookup, true)) mask |= PIPE_N;
  if (hasConnectingNeighbor(tx, ty - 1, layer, PIPE_N, lookup, true)) mask |= PIPE_S;
  if (hasConnectingNeighbor(tx + 1, ty, layer, PIPE_W, lookup, true)) mask |= PIPE_E;
  if (hasConnectingNeighbor(tx - 1, ty, layer, PIPE_E, lookup, true)) mask |= PIPE_W;
  return mask;
}

/**
 * Draw an SS14 pipe or atmos device with tinted PipeVisualLayers.Pipe
 * AND exact SS14 `pipeConnector` flange caps on every connected cardinal edge!
 */
export function drawPipeEntity(
  ctx: CanvasRenderingContext2D,
  proto: EntityProto,
  tx: number,
  ty: number,
  rotIdx: number,
  tilePx: number,
  lookup: TileLookup,
  overrideColor?: string
) {
  const pipeColor = overrideColor ?? proto.pipeColor ?? proto.spriteColor;
  const rsiDir: RsiDir =
    (((rotIdx % 4) + 4) % 4) === 1
      ? 'West'
      : (((rotIdx % 4) + 4) % 4) === 2
        ? 'North'
        : (((rotIdx % 4) + 4) % 4) === 3
          ? 'East'
          : 'South';

  // 1. Draw entity sprite layers (tint ONLY the pipe layer so pumps/vents keep crisp housings!)
  if (proto.layers.length > 0) {
    for (const layer of proto.layers) {
      const isPipeLayer =
        Boolean(layer.map?.some((m) => m.includes('PipeVisualLayers.Pipe') || m === 'enum.PipeVisualLayers.Pipe')) ||
        Boolean(layer.sprite && /\/pipe(_alt[12])?\.rsi$/i.test(layer.sprite));
      spriteCache.drawSpriteLayer(
        ctx,
        proto,
        isPipeLayer && pipeColor ? { ...layer, color: pipeColor } : layer,
        tilePx,
        rsiDir
      );
    }
  } else if (proto.spritePath) {
    spriteCache.drawSpriteLayer(
      ctx,
      proto,
      {
        sprite: proto.spritePath,
        state: proto.spriteState,
        color: pipeColor,
        visible: true,
      },
      tilePx,
      rsiDir
    );
  }

  // 2. Draw exact SS14 pipeConnector flange caps on connected edges!
  const connected = getConnectedPipeMask(proto, tx, ty, rotIdx, lookup);
  if (connected === 0) return;

  const connRsi = proto.pipeRsi ?? 'Structures/Piping/Atmospherics/pipe.rsi';
  const texPath = `${connRsi}/pipeConnector.png`;
  const loaded = spriteCache.getImage(texPath);
  if (!loaded?.ok) return;
  const meta = spriteCache.getRsiMeta(connRsi);

  const dirs: Array<[number, RsiDir]> = [
    [PIPE_N, 'North'],
    [PIPE_S, 'South'],
    [PIPE_E, 'East'],
    [PIPE_W, 'West'],
  ];
  for (const [bit, dirName] of dirs) {
    if (!(connected & bit)) continue;
    const rect = spriteCache.getRsiFrameRect(loaded.img, meta, 'pipeConnector', dirName);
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
      pipeColor
    );
  }
}
