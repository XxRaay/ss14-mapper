import type {
  ActiveTool,
  ClipboardData,
  DecalProto,
  EntityProto,
  LayerVisibility,
  PlacedDecal,
  PlacedEntity,
  PlacedTile,
  SerializedGridData,
  TileProto,
} from '../types/ss14.ts';
import type { Cell, ShapeKind } from './shapes.ts';
import { getShapeCells } from './shapes.ts';
import {
  entityHasAccessOverride,
  entityHasAccessReader,
  formatAccessSummary,
  getEntityAccessGroups,
} from './access.ts';
import { computeFixGridAtmosModes, FIX_GRID_ATMOS_MIXES } from './ss14MapIO.ts';
import {
  collectPresetCellSet,
  computeAutoDecalRegion,
  computeAutoWearPlacements,
  computeSmartBrushDelta,
  computeTrimPlacementsForCells,
  getAutoTrimPreset,
  resolvePresetPieces,
  type AutoDecalPlacement,
  type AutoTrimBoundary,
  type AutoWearStyle,
} from './autoDecal.ts';
import {
  buildGridSpatialCache,
  packChunk,
  packCoord,
  toChunk,
  type GridSpatialCache,
} from './spatial.ts';

// Persistent spatial & atmos caches — invalidated when worldVersion OR proto Map reference changes!
let cachedActiveSpatialKey = -1;
let cachedActiveEntityProtos: Map<string, EntityProto> | null = null;
let cachedActiveSpatial: GridSpatialCache | null = null;
const cachedInactiveSpatial = new WeakMap<
  SerializedGridData,
  { version: number; entityProtos: Map<string, EntityProto>; cache: GridSpatialCache }
>();
let cachedAtmosKey = -1;
let cachedAtmosEntityProtos: Map<string, EntityProto> | null = null;
let cachedAtmosTileProtos: Map<string, TileProto> | null = null;

// Cached live auto-decal hover preview (avoids re-running BFS every frame!)
let cachedAutoPreviewKey = '';
let cachedAutoPreview: {
  cells: Cell[];
  placements: AutoDecalPlacement[];
  hiddenUids: Set<number>;
  label: string;
} | null = null;

function formatTrimPieceLabel(id: string, pieces: Record<string, string>): string {
  for (const [slot, val] of Object.entries(pieces)) {
    if (val === id) return slot.charAt(0).toUpperCase() + slot.slice(1);
  }
  return id;
}
let cachedAtmosModes: Map<string, number> | null = null;

function getOrBuildActiveSpatial(
  version: number,
  tiles: Map<string, PlacedTile>,
  decals: PlacedDecal[],
  entities: PlacedEntity[],
  entityProtos: Map<string, EntityProto>
): GridSpatialCache {
  if (cachedActiveSpatial && cachedActiveSpatialKey === version && cachedActiveEntityProtos === entityProtos) {
    return cachedActiveSpatial;
  }
  cachedActiveSpatial = buildGridSpatialCache(tiles, decals, entities, entityProtos);
  cachedActiveSpatialKey = version;
  cachedActiveEntityProtos = entityProtos;
  return cachedActiveSpatial;
}

function getOrBuildInactiveSpatial(
  grid: SerializedGridData,
  version: number,
  entityProtos: Map<string, EntityProto>
): GridSpatialCache {
  const hit = cachedInactiveSpatial.get(grid);
  if (hit && hit.version === version && hit.entityProtos === entityProtos) return hit.cache;
  const cache = buildGridSpatialCache(grid.tiles, grid.decals, grid.entities, entityProtos);
  cachedInactiveSpatial.set(grid, { version, entityProtos, cache });
  return cache;
}

let lightmapCanvas: HTMLCanvasElement | null = null;
function getLightmapCanvas(w: number, h: number): HTMLCanvasElement {
  if (!lightmapCanvas) lightmapCanvas = document.createElement('canvas');
  if (lightmapCanvas.width !== w || lightmapCanvas.height !== h) {
    lightmapCanvas.width = w;
    lightmapCanvas.height = h;
  }
  return lightmapCanvas;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return [255, 245, 225];
}
import type { SS14ParallaxRenderer } from './parallax.ts';
import { drawSmoothedEntity, type TileLookup } from './smoothing.ts';
import { spriteCache } from './sprites.ts';
import { collectAllLinksForGrid } from './deviceLink.ts';
import { drawMirrorAxes, type MirrorConfig } from './mirror.ts';
import { drawRulerOverlay, type RulerState } from './ruler.ts';

export interface CameraState {
  x: number; // world units (East +X)
  y: number; // world units (North +Y)
  zoom: number; // 1.0 = 32px/tile, 2.0 = 64px/tile
}

export interface HoverState {
  worldX: number;
  worldY: number;
  tileX: number;
  tileY: number;
  placeX: number;
  placeY: number;
  inside: boolean;
}

export interface RenderOptions {
  showGrid: boolean;
  showSubfloor: boolean; // T-Ray toggle
  activeTool: ActiveTool;
  selectedEntity: EntityProto | null;
  selectedTile: TileProto | null;
  selectedDecal: DecalProto | null;
  decalColor: string; // #RRGGBBAA
  decalUseColor: boolean;
  decalAngle: number; // degrees
  decalSnap: boolean;
  rotation: number;
  pipeColor: string;
  tileBrushSize: number; // 1 or 3
  hoveredEntityUid: number | null;
  hoveredDecalUid: number | null;
  selectionRect: { x0: number; y0: number; x1: number; y1: number } | null;
  shapeDrag: { x0: number; y0: number; x1: number; y1: number; kind: ShapeKind; target: 'tile' | 'entity' | 'decal' } | null;
  noiseDragRect: { x0: number; y0: number; x1: number; y1: number } | null;
  clipboard: ClipboardData | null;
  layers: LayerVisibility;
  otherGrids: SerializedGridData[];
  activeGridOffset: { x: number; y: number };
  activeGridVisible?: boolean;
  worldVersion: number;
  linkSourceUid?: number | null;
  showDeviceLinks?: boolean;
  exportMode?: boolean;
  backgroundMode?: 'parallax' | 'transparent' | 'color';
  backgroundColor?: string;
  mirror?: MirrorConfig;
  ruler?: RulerState | null;
  rulerUnit?: string;
  autoDecal?: {
    presetId: string;
    color: string;
    boundary: AutoTrimBoundary;
    wearStyle: AutoWearStyle;
    wearDensity: number;
    wearSeed: number;
  };
}

function isEntityLayerVisible(proto: EntityProto, layers: LayerVisibility): boolean {
  if (proto.category === 'walls') return layers.walls;
  if (proto.category === 'windows') return layers.windows;
  if (proto.category === 'doors') return layers.doors;
  if (proto.category === 'power') return layers.power;
  if (proto.category === 'pipes' || proto.isPipe) return layers.pipes;
  if (proto.category === 'furniture') return layers.furniture;
  return layers.other;
}

function splitHexAndAlpha(color: string): { rgb: string; alpha: number } {
  if (color.startsWith('#') && color.length === 9) {
    const rgb = color.slice(0, 7);
    const a = parseInt(color.slice(7, 9), 16) / 255;
    return { rgb, alpha: Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1 };
  }
  return { rgb: color, alpha: 1 };
}

function drawDecalSprite(
  ctx: CanvasRenderingContext2D,
  proto: DecalProto,
  color: string,
  angleDeg: number,
  tilePx: number
) {
  if (!proto.spritePath) return;
  const { rgb, alpha } = splitHexAndAlpha(color);
  const prevAlpha = ctx.globalAlpha;
  ctx.globalAlpha = prevAlpha * alpha;

  if (angleDeg !== 0) {
    ctx.rotate((angleDeg * Math.PI) / 180);
  }

  if (proto.spritePath.endsWith('.rsi') && proto.spriteState) {
    const texPath = `${proto.spritePath}/${proto.spriteState}.png`;
    const loaded = spriteCache.getImage(texPath);
    if (loaded?.ok) {
      const meta = spriteCache.getRsiMeta(proto.spritePath);
      const rect = spriteCache.getRsiFrameRect(loaded.img, meta, proto.spriteState, 'South');
      const w = (rect.sw / 32) * tilePx;
      const h = (rect.sh / 32) * tilePx;
      spriteCache.drawFrame(ctx, texPath, rect.sx, rect.sy, rect.sw, rect.sh, -w / 2, -h / 2, w, h, rgb);
    }
  } else {
    const loaded = spriteCache.getImage(proto.spritePath);
    if (loaded?.ok) {
      const w = (loaded.img.naturalWidth / 32) * tilePx;
      const h = (loaded.img.naturalHeight / 32) * tilePx;
      spriteCache.drawFrame(ctx, proto.spritePath, 0, 0, loaded.img.naturalWidth, loaded.img.naturalHeight, -w / 2, -h / 2, w, h, rgb);
    }
  }

  ctx.globalAlpha = prevAlpha;
}

export function tileKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

export function hashTileVariant(tx: number, ty: number, variants: number): number {
  if (variants <= 1) return 0;
  let h = (tx * 374761393 + ty * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) % variants;
}

export function renderMapperCanvas(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  cam: CameraState,
  parallax: SS14ParallaxRenderer,
  tiles: Map<string, PlacedTile>,
  tileProtos: Map<string, TileProto>,
  decals: PlacedDecal[],
  decalProtos: Map<string, DecalProto>,
  entities: PlacedEntity[],
  entityByTile: Map<string, PlacedEntity[]>,
  entityProtos: Map<string, EntityProto>,
  hover: HoverState,
  opts: RenderOptions
) {
  const tilePx = 32 * cam.zoom;
  const cx = viewW / 2;
  const cy = viewH / 2;

  const worldToScreenX = (wx: number) => cx + (wx - cam.x) * tilePx;
  const worldToScreenY = (wy: number) => cy - (wy - cam.y) * tilePx;

  // 1. Background / SS14 Space Parallax (locked to WORLD coordinates so switching/creating grids never shifts stars!)
  const aOffX = opts.activeGridOffset?.x ?? 0;
  const aOffY = opts.activeGridOffset?.y ?? 0;
  const bgMode = opts.backgroundMode ?? 'parallax';
  if (bgMode === 'transparent') {
    ctx.clearRect(0, 0, viewW, viewH);
  } else if (bgMode === 'color') {
    ctx.fillStyle = opts.backgroundColor || '#0b0d14';
    ctx.fillRect(0, 0, viewW, viewH);
  } else {
    parallax.draw(ctx, viewW, viewH, cam.x + aOffX, cam.y + aOffY, tilePx);
  }

  ctx.imageSmoothingEnabled = false;

  // Visible world tile & 16x16 chunk bounds
  const minTX = Math.floor(cam.x - viewW / (2 * tilePx)) - 1;
  const maxTX = Math.ceil(cam.x + viewW / (2 * tilePx)) + 1;
  const minTY = Math.floor(cam.y - viewH / (2 * tilePx)) - 1;
  const maxTY = Math.ceil(cam.y + viewH / (2 * tilePx)) + 1;
  const minCX = toChunk(minTX);
  const maxCX = toChunk(maxTX);
  const minCY = toChunk(minTY);
  const maxCY = toChunk(maxTY);

  // Cached chunked spatial index for active grid (rebuilt ONLY when worldVersion changes!)
  const activeSpatial = getOrBuildActiveSpatial(opts.worldVersion, tiles, decals, entities, entityProtos);

  // 1.5. Render all visible inactive grids using cached spatial chunks (ZERO per-frame full scans!)
  const activeOffX = opts.activeGridOffset.x;
  const activeOffY = opts.activeGridOffset.y;
  const inactiveCaches: Array<{ grid: SerializedGridData; cache: GridSpatialCache; gOffX: number; gOffY: number }> = [];
  if (opts.otherGrids.length > 0) {
    for (const og of opts.otherGrids) {
      if (!og.visible) continue;
      const gOffX = og.offsetX - activeOffX;
      const gOffY = og.offsetY - activeOffY;
      const ogCache = getOrBuildInactiveSpatial(og, opts.worldVersion, entityProtos);
      inactiveCaches.push({ grid: og, cache: ogCache, gOffX, gOffY });

      const oMinCX = toChunk(minTX - gOffX);
      const oMaxCX = toChunk(maxTX - gOffX);
      const oMinCY = toChunk(minTY - gOffY);
      const oMaxCY = toChunk(maxTY - gOffY);

      ctx.save();
      ctx.globalAlpha = opts.exportMode ? 1 : 0.72;
      if (opts.layers.tiles) {
        for (let cy = oMinCY; cy <= oMaxCY; cy++) {
          for (let cx = oMinCX; cx <= oMaxCX; cx++) {
            const bucket = ogCache.tilesByChunk.get(packChunk(cx, cy));
            if (!bucket) continue;
            for (let i = 0; i < bucket.length; i++) {
              const { tx, ty, tile: placed } = bucket[i];
              const wx = tx + gOffX;
              const wy = ty + gOffY;
              if (wx < minTX - 1 || wx > maxTX + 1 || wy < minTY - 1 || wy > maxTY + 1) continue;
              const tproto = tileProtos.get(placed.id);
              if (!tproto || tproto.isSpace || !tproto.sprite) continue;
              const sx = Math.floor(worldToScreenX(wx - 0.5));
              const sy = Math.floor(worldToScreenY(wy + 0.5));
              const w = Math.max(1, Math.floor(worldToScreenX(wx + 0.5)) - sx);
              const h = Math.max(1, Math.floor(worldToScreenY(wy - 0.5)) - sy);
              if (tilePx < 5) {
                ctx.fillStyle = '#4e5263';
                ctx.fillRect(sx, sy, w, h);
                continue;
              }
              const loaded = spriteCache.getImage(tproto.sprite);
              if (!loaded?.ok) continue;
              const sw = tproto.variants > 1 ? Math.floor(loaded.img.naturalWidth / tproto.variants) : loaded.img.naturalWidth;
              const v = placed.variant % Math.max(1, tproto.variants);
              ctx.drawImage(loaded.img, v * sw, 0, sw, loaded.img.naturalHeight, sx, sy, w, h);
            }
          }
        }
      }
      if (opts.layers.decals && tilePx >= 6) {
        for (let cy = oMinCY; cy <= oMaxCY; cy++) {
          for (let cx = oMinCX; cx <= oMaxCX; cx++) {
            const bucket = ogCache.decalsByChunk.get(packChunk(cx, cy));
            if (!bucket) continue;
            for (let i = 0; i < bucket.length; i++) {
              const dec = bucket[i];
              const wx = dec.x + gOffX;
              const wy = dec.y + gOffY;
              if (wx < minTX - 1 || wx > maxTX + 1 || wy < minTY - 1 || wy > maxTY + 1) continue;
              const dp = decalProtos.get(dec.id);
              if (!dp) continue;
              const sx = Math.floor(worldToScreenX(wx - 0.5));
              const sy = Math.floor(worldToScreenY(wy + 0.5));
              const w = Math.max(1, Math.floor(worldToScreenX(wx + 0.5)) - sx);
              const h = Math.max(1, Math.floor(worldToScreenY(wy - 0.5)) - sy);
              ctx.save();
              ctx.translate(sx + w / 2, sy + h / 2);
              drawDecalSprite(ctx, dp, dec.color, dec.angle, w);
              ctx.restore();
            }
          }
        }
      }
      const ogLookup: TileLookup = {
        getEntitiesAtTile(tx: number, ty: number) {
          return ogCache.entitiesByTile.get(packCoord(tx, ty)) ?? [];
        },
        getProto(protoId: string) {
          return entityProtos.get(protoId);
        },
      };
      for (let cy = oMinCY; cy <= oMaxCY; cy++) {
        for (let cx = oMinCX; cx <= oMaxCX; cx++) {
          const bucket = ogCache.entitiesByChunk.get(packChunk(cx, cy));
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const e = bucket[i];
            const wx = e.x + gOffX;
            const wy = e.y + gOffY;
            if (wx < minTX - 1 || wx > maxTX + 1 || wy < minTY - 1 || wy > maxTY + 1) continue;
            const ep = entityProtos.get(e.protoId);
            if (!ep || !isEntityLayerVisible(ep, opts.layers)) continue;
            const sx = Math.floor(worldToScreenX(wx - 0.5));
            const sy = Math.floor(worldToScreenY(wy + 0.5));
            const w = Math.max(1, Math.floor(worldToScreenX(wx + 0.5)) - sx);
            const h = Math.max(1, Math.floor(worldToScreenY(wy - 0.5)) - sy);
            if (tilePx < 5) {
              ctx.fillStyle = ep.airtight ? '#6c7084' : '#4a4e60';
              ctx.fillRect(sx, sy, w, h);
              continue;
            }
            ctx.save();
            ctx.translate(sx + w / 2, sy + h / 2);
            drawSmoothedEntity(ctx, ep, Math.round(e.x), Math.round(e.y), e.rotation, w, ogLookup, e.color);
            ctx.restore();
          }
        }
      }
      if (!opts.exportMode) {
        // Subtle dashed bounding box + grid tag for inactive grid
        let oMinX = Infinity, oMaxX = -Infinity, oMinY = Infinity, oMaxY = -Infinity;
        for (const k of og.tiles.keys()) {
          const comma = k.indexOf(',');
          const tx = Number(k.slice(0, comma));
          const ty = Number(k.slice(comma + 1));
          if (tx < oMinX) oMinX = tx;
          if (tx > oMaxX) oMaxX = tx;
          if (ty < oMinY) oMinY = ty;
          if (ty > oMaxY) oMaxY = ty;
        }
        const boxMinX = Number.isFinite(oMinX) ? oMinX + gOffX : gOffX;
        const boxMaxX = Number.isFinite(oMaxX) ? oMaxX + gOffX : gOffX;
        const boxMinY = Number.isFinite(oMinY) ? oMinY + gOffY : gOffY;
        const boxMaxY = Number.isFinite(oMaxY) ? oMaxY + gOffY : gOffY;
        const bx0 = Math.floor(worldToScreenX(boxMinX - 0.5)) + 0.5;
        const by0 = Math.floor(worldToScreenY(boxMaxY + 0.5)) + 0.5;
        const bx1 = Math.floor(worldToScreenX(boxMaxX + 0.5)) + 0.5;
        const by1 = Math.floor(worldToScreenY(boxMinY - 0.5)) + 0.5;
        ctx.globalAlpha = 0.78;
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = '#52b4e9';
        ctx.lineWidth = 1.25;
        ctx.strokeRect(bx0, by0, Math.max(4, bx1 - bx0), Math.max(4, by1 - by0));
        ctx.setLineDash([]);
        const lx = Math.floor((bx0 + bx1) / 2);
        const ly = Math.floor(by0) - 6;
        ctx.globalAlpha = 0.92;
        ctx.font = '600 10px "JetBrains Mono", monospace';
        const lbl = `#${og.uid} ${og.name}`;
        const lw = ctx.measureText(lbl).width;
        ctx.fillStyle = 'rgba(18, 22, 34, 0.88)';
        ctx.fillRect(lx - lw / 2 - 4, ly - 11, lw + 8, 14);
        ctx.strokeStyle = 'rgba(82, 180, 233, 0.55)';
        ctx.strokeRect(lx - lw / 2 - 4.5, ly - 11.5, lw + 9, 15);
        ctx.fillStyle = '#a8d6ff';
        ctx.fillText(lbl, lx - lw / 2, ly);
      }
      ctx.restore();
    }
  }

  // 2. Render Tiles (visible chunks only!)
  const showActive = opts.activeGridVisible !== false;
  const drawSize = Math.ceil(tilePx);
  if (showActive && opts.layers.tiles) {
    for (let cy = minCY; cy <= maxCY; cy++) {
      for (let cx = minCX; cx <= maxCX; cx++) {
        const bucket = activeSpatial.tilesByChunk.get(packChunk(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const { tx, ty, tile: placed } = bucket[i];
          if (tx < minTX || tx > maxTX || ty < minTY || ty > maxTY) continue;
          const tproto = tileProtos.get(placed.id);
          if (!tproto || tproto.isSpace || !tproto.sprite) continue;

          const sx = Math.floor(worldToScreenX(tx - 0.5));
          const sy = Math.floor(worldToScreenY(ty + 0.5));
          const nextX = Math.floor(worldToScreenX(tx + 0.5));
          const nextY = Math.floor(worldToScreenY(ty - 0.5));
          const exactW = Math.max(1, nextX - sx);
          const exactH = Math.max(1, nextY - sy);
          if (tilePx < 5) {
            ctx.fillStyle = tproto.isSubfloor ? '#383b4a' : '#595e70';
            ctx.fillRect(sx, sy, exactW, exactH);
            continue;
          }
          const loaded = spriteCache.getImage(tproto.sprite);
          if (!loaded?.ok) continue;
          const sw = tproto.variants > 1 ? Math.floor(loaded.img.naturalWidth / tproto.variants) : loaded.img.naturalWidth;
          const variant = placed.variant % Math.max(1, tproto.variants);
          const srcX = variant * sw;
          ctx.drawImage(loaded.img, srcX, 0, sw, loaded.img.naturalHeight, sx, sy, exactW, exactH);
        }
      }
    }
  }

  // When multiple grids exist, highlight active grid bounds cleanly in green
  if (showActive && opts.otherGrids && opts.otherGrids.some((g) => g.visible) && tiles.size > 0) {
    let aMinX = Infinity, aMaxX = -Infinity, aMinY = Infinity, aMaxY = -Infinity;
    for (const k of tiles.keys()) {
      const comma = k.indexOf(',');
      const tx = Number(k.slice(0, comma));
      const ty = Number(k.slice(comma + 1));
      if (tx < aMinX) aMinX = tx;
      if (tx > aMaxX) aMaxX = tx;
      if (ty < aMinY) aMinY = ty;
      if (ty > aMaxY) aMaxY = ty;
    }
    if (Number.isFinite(aMinX)) {
      const ax0 = Math.floor(worldToScreenX(aMinX - 0.5)) + 0.5;
      const ay0 = Math.floor(worldToScreenY(aMaxY + 0.5)) + 0.5;
      const ax1 = Math.floor(worldToScreenX(aMaxX + 0.5)) + 0.5;
      const ay1 = Math.floor(worldToScreenY(aMinY - 0.5)) + 0.5;
      if (!opts.exportMode) {
        ctx.save();
        ctx.setLineDash([5, 3]);
        ctx.strokeStyle = 'rgba(110, 224, 134, 0.72)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(ax0, ay0, Math.max(4, ax1 - ax0), Math.max(4, ay1 - ay0));
        ctx.setLineDash([]);
        ctx.restore();
      }
    }
  }

  // 3. Optional crisp tile grid overlay
  if (opts.showGrid && tilePx >= 10) {
    ctx.strokeStyle = tilePx >= 24 ? 'rgba(130, 145, 190, 0.14)' : 'rgba(130, 145, 190, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let tx = minTX; tx <= maxTX; tx++) {
      const x = Math.floor(worldToScreenX(tx - 0.5)) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, viewH);
    }
    for (let ty = minTY; ty <= maxTY; ty++) {
      const y = Math.floor(worldToScreenY(ty + 0.5)) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(viewW, y);
    }
    ctx.stroke();
  }

  // Subtle world-space origin crosshair at (0, 0) so empty space feels anchored
  if (!opts.exportMode) {
    const ox = Math.floor(worldToScreenX(-aOffX)) + 0.5;
    const oy = Math.floor(worldToScreenY(-aOffY)) + 0.5;
    if (ox >= -20 && ox <= viewW + 20 && oy >= -20 && oy <= viewH + 20) {
      ctx.strokeStyle = 'rgba(168, 139, 94, 0.42)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox - 10, oy);
      ctx.lineTo(ox + 10, oy);
      ctx.moveTo(ox, oy - 10);
      ctx.lineTo(ox, oy + 10);
      ctx.stroke();
    }
  }

  // 3.4. Pre-compute live auto-decal preview BEFORE Pass 3.5 so replaced decals are cleanly hidden (no double-draw!)
  let autoPreview: {
    cells: Cell[];
    placements: AutoDecalPlacement[];
    hiddenUids: Set<number>;
    label: string;
  } | null = null;
  if (
    showActive &&
    hover.inside &&
    (opts.activeTool === 'auto-decal-brush' ||
      opts.activeTool === 'auto-decal-trim' ||
      opts.activeTool === 'auto-decal-wear') &&
    opts.autoDecal &&
    !opts.shapeDrag &&
    !opts.noiseDragRect
  ) {
    const ad = opts.autoDecal;
    if (opts.activeTool === 'auto-decal-brush') {
      // 3x3 neighborhood is ~0.01ms — always compute fresh so dragging & morphing never shows stale decals!
      const preset = getAutoTrimPreset(ad.presetId);
      const cellSet = collectPresetCellSet(decals, preset.id);
      const alreadyHas = cellSet.has(tileKey(hover.tileX, hover.tileY));
      if (!alreadyHas) {
        cellSet.add(tileKey(hover.tileX, hover.tileY));
        const { toRemove, toAdd } = computeSmartBrushDelta(
          decals,
          cellSet,
          [{ x: hover.tileX, y: hover.tileY }],
          preset,
          { color: ad.color, decalProtos }
        );
        const resolvedPieces = resolvePresetPieces(preset, decalProtos) as unknown as Record<string, string>;
        const hoveredPieces = toAdd
          .filter((p) => p.x === hover.tileX && p.y === hover.tileY)
          .map((p) => formatTrimPieceLabel(p.id, resolvedPieces));
        autoPreview = {
          cells: [{ x: hover.tileX, y: hover.tileY }],
          placements: toAdd,
          hiddenUids: new Set(toRemove.map((d) => d.uid)),
          label: hoveredPieces.length > 0 ? hoveredPieces.join('+') : preset.id,
        };
      } else {
        autoPreview = {
          cells: [{ x: hover.tileX, y: hover.tileY }],
          placements: [],
          hiddenUids: new Set(),
          label: 'RMB −',
        };
      }
    } else {
      const lastUid = decals.length > 0 ? decals[decals.length - 1].uid : 0;
      const pKey = `${opts.activeTool}|${hover.tileX},${hover.tileY}|${opts.worldVersion}|${decals.length}|${lastUid}|${ad.presetId}|${ad.color}|${ad.boundary}|${ad.wearStyle}|${ad.wearDensity}|${ad.wearSeed}`;
      if (pKey !== cachedAutoPreviewKey || !cachedAutoPreview) {
        cachedAutoPreviewKey = pKey;
        if (opts.activeTool === 'auto-decal-trim') {
          const cells = computeAutoDecalRegion(
            hover.tileX,
            hover.tileY,
            ad.boundary,
            tiles,
            entityByTile,
            entityProtos,
            tileProtos
          );
          const preset = getAutoTrimPreset(ad.presetId);
          const ownedIds = new Set(Object.values(preset.pieces));
          const cellKeys = new Set(cells.map((c) => tileKey(c.x, c.y)));
          const hiddenUids = new Set<number>();
          for (const d of decals) {
            if (ownedIds.has(d.id) && cellKeys.has(tileKey(Math.round(d.x), Math.round(d.y)))) {
              hiddenUids.add(d.uid);
            }
          }
          const placements = computeTrimPlacementsForCells(cells, preset, {
            color: ad.color,
            decalProtos,
          });
          cachedAutoPreview = {
            cells,
            placements,
            hiddenUids,
            label: placements.length > 0 ? `+${placements.length}` : '0',
          };
        } else {
          const cells = computeAutoDecalRegion(
            hover.tileX,
            hover.tileY,
            'walls',
            tiles,
            entityByTile,
            entityProtos,
            tileProtos
          );
          const placements = computeAutoWearPlacements(cells, entityByTile, entityProtos, {
            style: ad.wearStyle,
            density: ad.wearDensity,
            seed: ad.wearSeed,
            decalProtos,
          });
          cachedAutoPreview = {
            cells,
            placements,
            hiddenUids: new Set(),
            label: placements.length > 0 ? `+${placements.length}` : '0',
          };
        }
      }
      autoPreview = cachedAutoPreview;
    }
  }

  // 3.5. Render Decals (visible chunks only, skipped below 6px LOD)
  if (showActive && opts.layers.decals && tilePx >= 6 && decals.length > 0) {
    const hideUids = autoPreview?.hiddenUids;
    const visibleDecals: Array<{ dec: PlacedDecal; proto: DecalProto }> = [];
    for (let cy = minCY; cy <= maxCY; cy++) {
      for (let cx = minCX; cx <= maxCX; cx++) {
        const bucket = activeSpatial.decalsByChunk.get(packChunk(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const dec = bucket[i];
          if (hideUids && hideUids.size > 0 && hideUids.has(dec.uid)) continue;
          if (dec.x < minTX - 1 || dec.x > maxTX + 1 || dec.y < minTY - 1 || dec.y > maxTY + 1) continue;
          const dproto = decalProtos.get(dec.id);
          if (!dproto) continue;
          visibleDecals.push({ dec, proto: dproto });
        }
      }
    }
    visibleDecals.sort((a, b) => {
      const zc = a.dec.zIndex - b.dec.zIndex;
      if (zc !== 0) return zc;
      return a.dec.uid - b.dec.uid;
    });

    for (let i = 0; i < visibleDecals.length; i++) {
      const { dec, proto } = visibleDecals[i];
      const sxLeft = Math.floor(worldToScreenX(dec.x - 0.5));
      const sxRight = Math.floor(worldToScreenX(dec.x + 0.5));
      const syTop = Math.floor(worldToScreenY(dec.y + 0.5));
      const syBot = Math.floor(worldToScreenY(dec.y - 0.5));
      const dw = Math.max(1, sxRight - sxLeft);
      const dh = Math.max(1, syBot - syTop);
      ctx.save();
      ctx.translate(sxLeft + dw / 2, syTop + dh / 2);
      drawDecalSprite(ctx, proto, dec.color, dec.angle, dw);
      if (opts.hoveredDecalUid === dec.uid && opts.activeTool === 'erase-decal') {
        ctx.fillStyle = 'rgba(255, 45, 45, 0.35)';
        ctx.strokeStyle = 'rgba(255, 70, 70, 0.95)';
        ctx.lineWidth = 1.5;
        ctx.fillRect(-dw / 2, -dh / 2, dw, dh);
        ctx.strokeRect(-dw / 2 + 0.75, -dh / 2 + 0.75, dw - 1.5, dh - 1.5);
      }
      ctx.restore();
    }
  }

  // 4. Filter visible entities from spatial chunks ONLY (100x faster on big stations!)
  const visible: Array<{ ent: PlacedEntity; proto: EntityProto }> = [];
  if (showActive) {
    for (let cy = minCY; cy <= maxCY; cy++) {
      for (let cx = minCX; cx <= maxCX; cx++) {
        const bucket = activeSpatial.entitiesByChunk.get(packChunk(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const ent = bucket[i];
          if (ent.x < minTX - 1 || ent.x > maxTX + 1 || ent.y < minTY - 1 || ent.y > maxTY + 1) continue;
          const proto = entityProtos.get(ent.protoId);
          if (!proto) continue;
          if (!isEntityLayerVisible(proto, opts.layers)) continue;

          // SubFloorHide behavior (like SS14: hidden under non-subfloor floor tiles unless T-Ray is ON)
          if (proto.subFloorHide && !opts.showSubfloor) {
            const underTile = tiles.get(tileKey(Math.round(ent.x), Math.round(ent.y)));
            if (underTile) {
              const tp = tileProtos.get(underTile.id);
              if (tp && !tp.isSubfloor) continue;
            }
          }
          visible.push({ ent, proto });
        }
      }
    }
  }

  visible.sort((a, b) => {
    const dd = a.proto.drawDepth - b.proto.drawDepth;
    if (dd !== 0) return dd;
    const dy = b.ent.y - a.ent.y;
    if (dy !== 0) return dy;
    return a.ent.uid - b.ent.uid;
  });

  const lookup: TileLookup = {
    getEntitiesAtTile(tx: number, ty: number) {
      return activeSpatial.entitiesByTile.get(packCoord(tx, ty)) ?? [];
    },
    getProto(protoId: string) {
      return entityProtos.get(protoId);
    },
  };

  // 5. Render Entities
  for (let i = 0; i < visible.length; i++) {
    const { ent, proto } = visible[i];
    const sxLeft = Math.floor(worldToScreenX(ent.x - 0.5));
    const syTop = Math.floor(worldToScreenY(ent.y + 0.5));
    const sxRight = Math.floor(worldToScreenX(ent.x + 0.5));
    const syBot = Math.floor(worldToScreenY(ent.y - 0.5));
    const ew = Math.max(1, sxRight - sxLeft);
    const sx = sxLeft + ew / 2;
    const sy = syTop + Math.max(1, syBot - syTop) / 2;

    // If T-Ray is ON and this subfloor entity sits under a solid floor, draw crisp on top slightly tinted
    const isUnderFloor =
      proto.subFloorHide &&
      (() => {
        const under = tiles.get(tileKey(Math.round(ent.x), Math.round(ent.y)));
        const tp = under ? tileProtos.get(under.id) : undefined;
        return Boolean(tp && !tp.isSubfloor);
      })();

    ctx.save();
    ctx.translate(sx, sy);
    if (isUnderFloor && opts.showSubfloor) {
      ctx.globalAlpha = 0.85;
    }

    drawSmoothedEntity(ctx, proto, Math.round(ent.x), Math.round(ent.y), ent.rotation, ew, lookup, ent.color);

    // Subtle AccessReader overlay when Access Configurator tool is active
    if (opts.activeTool === 'access' && tilePx >= 8 && entityHasAccessReader(ent, proto)) {
      const aGroups = getEntityAccessGroups(ent, proto);
      const isOpen = aGroups.length === 0;
      const isMod = entityHasAccessOverride(ent);
      ctx.fillStyle = isOpen ? 'rgba(65, 220, 120, 0.20)' : 'rgba(235, 150, 55, 0.22)';
      ctx.strokeStyle = isOpen ? 'rgba(85, 235, 140, 0.72)' : 'rgba(245, 170, 75, 0.78)';
      ctx.lineWidth = 1.25;
      ctx.fillRect(-ew / 2 + 1, -ew / 2 + 1, Math.max(1, ew - 2), Math.max(1, ew - 2));
      ctx.strokeRect(-ew / 2 + 1, -ew / 2 + 1, Math.max(1, ew - 2), Math.max(1, ew - 2));
      if (isMod) {
        ctx.fillStyle = '#52e6ff';
        ctx.beginPath();
        ctx.arc(ew / 2 - 4, -ew / 2 + 4, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Highlight hovered entity in Pick / Erase mode (matching MappingOverlay.cs green/red!)
      if (opts.hoveredEntityUid === ent.uid) {
        if (opts.activeTool === 'erase-entity') {
          ctx.fillStyle = 'rgba(255, 45, 45, 0.35)';
          ctx.strokeStyle = 'rgba(255, 70, 70, 0.95)';
          ctx.lineWidth = 2;
          ctx.fillRect(-tilePx / 2, -tilePx / 2, tilePx, tilePx);
          ctx.strokeRect(-tilePx / 2 + 1, -tilePx / 2 + 1, tilePx - 2, tilePx - 2);
        } else if (opts.activeTool === 'pick') {
          ctx.fillStyle = 'rgba(45, 255, 95, 0.25)';
          ctx.strokeStyle = 'rgba(65, 255, 110, 0.95)';
          ctx.lineWidth = 2;
          ctx.fillRect(-tilePx / 2, -tilePx / 2, tilePx, tilePx);
          ctx.strokeRect(-tilePx / 2 + 1, -tilePx / 2 + 1, tilePx - 2, tilePx - 2);
        } else if (opts.activeTool === 'comp-copy' || opts.activeTool === 'comp-apply') {
          ctx.fillStyle = 'rgba(82, 180, 233, 0.22)';
          ctx.strokeStyle = 'rgba(82, 180, 233, 0.95)';
          ctx.lineWidth = 2;
          ctx.fillRect(-tilePx / 2, -tilePx / 2, tilePx, tilePx);
          ctx.strokeRect(-tilePx / 2 + 1, -tilePx / 2 + 1, tilePx - 2, tilePx - 2);
        } else if (opts.activeTool === 'vv') {
          ctx.fillStyle = 'rgba(230, 184, 18, 0.22)';
          ctx.strokeStyle = 'rgba(255, 214, 70, 0.95)';
          ctx.lineWidth = 2;
          ctx.fillRect(-tilePx / 2, -tilePx / 2, tilePx, tilePx);
          ctx.strokeRect(-tilePx / 2 + 1, -tilePx / 2 + 1, tilePx - 2, tilePx - 2);
          ctx.font = '600 10px "JetBrains Mono", monospace';
          const lbl = `VV: ${proto.name} (#${ent.uid})`;
          const tw = ctx.measureText(lbl).width;
          ctx.fillStyle = 'rgba(14, 15, 22, 0.9)';
          ctx.fillRect(tilePx / 2 + 4, -tilePx / 2, tw + 8, 15);
          ctx.strokeStyle = 'rgba(255, 214, 70, 0.85)';
          ctx.lineWidth = 1;
          ctx.strokeRect(tilePx / 2 + 3.5, -tilePx / 2 - 0.5, tw + 9, 16);
          ctx.fillStyle = '#fff5ee';
          ctx.fillText(lbl, tilePx / 2 + 8, -tilePx / 2 + 11);
        } else if (opts.activeTool === 'access') {
          const aGroups = getEntityAccessGroups(ent, proto);
          const lbl = `${formatAccessSummary(aGroups)} (#${ent.uid})`;
          ctx.strokeStyle = aGroups.length === 0 ? 'rgba(85, 235, 140, 0.98)' : 'rgba(255, 195, 75, 0.98)';
          ctx.lineWidth = 2;
          ctx.strokeRect(-tilePx / 2 + 1, -tilePx / 2 + 1, tilePx - 2, tilePx - 2);
          ctx.font = '600 10px "JetBrains Mono", monospace';
          const tw = ctx.measureText(lbl).width;
          ctx.fillStyle = 'rgba(14, 15, 22, 0.92)';
          ctx.fillRect(tilePx / 2 + 4, -tilePx / 2, tw + 8, 15);
          ctx.strokeStyle = aGroups.length === 0 ? 'rgba(85, 235, 140, 0.85)' : 'rgba(255, 195, 75, 0.85)';
          ctx.lineWidth = 1;
          ctx.strokeRect(tilePx / 2 + 3.5, -tilePx / 2 - 0.5, tw + 9, 16);
          ctx.fillStyle = '#fff5ee';
          ctx.fillText(lbl, tilePx / 2 + 8, -tilePx / 2 + 11);
        }
      }
    ctx.restore();
  }

  // If T-Ray is ON, re-draw subfloor entities ABOVE floors (just like a T-Ray scanner!)
  if (opts.showSubfloor) {
    for (let i = 0; i < visible.length; i++) {
      const { ent, proto } = visible[i];
      if (!proto.subFloorHide) continue;
      const under = tiles.get(tileKey(Math.round(ent.x), Math.round(ent.y)));
      const tp = under ? tileProtos.get(under.id) : undefined;
      if (!tp || tp.isSubfloor) continue;
      const txLeft = Math.floor(worldToScreenX(ent.x - 0.5));
      const txRight = Math.floor(worldToScreenX(ent.x + 0.5));
      const tyTop = Math.floor(worldToScreenY(ent.y + 0.5));
      const tyBot = Math.floor(worldToScreenY(ent.y - 0.5));
      const tw = Math.max(1, txRight - txLeft);
      const th = Math.max(1, tyBot - tyTop);
      ctx.save();
      ctx.translate(txLeft + tw / 2, tyTop + th / 2);
      ctx.globalAlpha = 0.72;
      drawSmoothedEntity(ctx, proto, Math.round(ent.x), Math.round(ent.y), ent.rotation, tw, lookup, ent.color);
      ctx.restore();
    }
  }

  // 5.5. Live `fixgridatmos` Gas Mixture Overlay (cached by worldVersion!)
  if (showActive && opts.layers.atmosOverlay) {
    if (
      !cachedAtmosModes ||
      cachedAtmosKey !== opts.worldVersion ||
      cachedAtmosEntityProtos !== entityProtos ||
      cachedAtmosTileProtos !== tileProtos
    ) {
      cachedAtmosModes = computeFixGridAtmosModes(tiles, entities, entityProtos, tileProtos);
      cachedAtmosKey = opts.worldVersion;
      cachedAtmosEntityProtos = entityProtos;
      cachedAtmosTileProtos = tileProtos;
    }
    ctx.save();
    for (const [k, mode] of cachedAtmosModes.entries()) {
      const comma = k.indexOf(',');
      const tx = Number(k.slice(0, comma));
      const ty = Number(k.slice(comma + 1));
      if (tx < minTX - 1 || tx > maxTX + 1 || ty < minTY - 1 || ty > maxTY + 1) continue;
      const sx = Math.floor(worldToScreenX(tx - 0.5));
      const sy = Math.floor(worldToScreenY(ty + 0.5));
      const w = Math.max(1, Math.floor(worldToScreenX(tx + 0.5)) - sx);
      const h = Math.max(1, Math.floor(worldToScreenY(ty - 0.5)) - sy);
      const mix = FIX_GRID_ATMOS_MIXES[mode] ?? FIX_GRID_ATMOS_MIXES[0];
      ctx.fillStyle = mix.color;
      ctx.fillRect(sx, sy, w, h);
    }
    ctx.restore();
  }

  // 5.55. Device Linking (Net#Link ™) Radio Wire Overlay
  if (showActive && (opts.activeTool === 'device-link' || opts.showDeviceLinks)) {
    const allLinks = collectAllLinksForGrid(entities);
    ctx.save();
    // Highlight all linkable devices when tool is active
    if (opts.activeTool === 'device-link') {
      for (let i = 0; i < visible.length; i++) {
        const { ent, proto } = visible[i];
        const hasSrc = Boolean(proto.sourcePorts?.length);
        const hasSink = Boolean(proto.sinkPorts?.length);
        if (!hasSrc && !hasSink) continue;
        const sx = Math.floor(worldToScreenX(ent.x - 0.5));
        const sy = Math.floor(worldToScreenY(ent.y + 0.5));
        const w = Math.max(2, Math.floor(worldToScreenX(ent.x + 0.5)) - sx);
        const h = Math.max(2, Math.floor(worldToScreenY(ent.y - 0.5)) - sy);
        const isSource = opts.linkSourceUid === ent.uid;
        const isHover = opts.hoveredEntityUid === ent.uid;
        ctx.strokeStyle = isSource ? '#FFD966' : isHover ? '#00FFFF' : hasSrc && hasSink ? '#52E5A8' : hasSrc ? '#E6B812' : '#52B4E9';
        ctx.lineWidth = isSource ? 2.5 : isHover ? 2 : 1.25;
        ctx.strokeRect(sx + 1, sy + 1, Math.max(1, w - 2), Math.max(1, h - 2));
      }
    }
    // Draw cyan quadratic Bezier radio link lines with directional arrow tips
    for (let i = 0; i < allLinks.length; i++) {
      const { source, sink, pairs } = allLinks[i];
      const x1 = worldToScreenX(source.x);
      const y1 = worldToScreenY(source.y);
      const x2 = worldToScreenX(sink.x);
      const y2 = worldToScreenY(sink.y);
      const focused = opts.linkSourceUid === source.uid || opts.linkSourceUid === sink.uid;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) continue;
      const nx = -dy / dist;
      const ny = dx / dist;
      const bow = Math.min(36, dist * 0.16);
      const mx = (x1 + x2) / 2 + nx * bow;
      const my = (y1 + y2) / 2 + ny * bow;
      ctx.globalAlpha = focused ? 0.96 : opts.activeTool === 'device-link' ? 0.72 : 0.45;
      ctx.strokeStyle = focused ? '#00FFFF' : '#26D8E8';
      ctx.lineWidth = focused ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(mx, my, x2, y2);
      ctx.stroke();
      const tt = 0.88;
      const ax = (1 - tt) * (1 - tt) * x1 + 2 * (1 - tt) * tt * mx + tt * tt * x2;
      const ay = (1 - tt) * (1 - tt) * y1 + 2 * (1 - tt) * tt * my + tt * tt * y2;
      const ang = Math.atan2(y2 - my, x2 - mx);
      const headLen = focused ? 8 : 6;
      ctx.fillStyle = focused ? '#00FFFF' : '#26D8E8';
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - headLen * Math.cos(ang - 0.45), ay - headLen * Math.sin(ang - 0.45));
      ctx.lineTo(ax - headLen * Math.cos(ang + 0.45), ay - headLen * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fill();
      if (focused && tilePx >= 16) {
        const bx = (x1 + x2 + 2 * mx) / 4;
        const by = (y1 + y2 + 2 * my) / 4;
        ctx.font = '600 9px "JetBrains Mono", monospace';
        const txt = String(pairs.length);
        const tw = ctx.measureText(txt).width;
        ctx.fillStyle = 'rgba(10, 18, 24, 0.9)';
        ctx.fillRect(bx - tw / 2 - 3, by - 6, tw + 6, 12);
        ctx.fillStyle = '#00FFFF';
        ctx.fillText(txt, bx - tw / 2, by + 3);
      }
    }
    ctx.restore();
  }

  // 5.6. Airtight / Hull Breach Overlay
  if (showActive && opts.layers.airtightOverlay) {
    const isTileAirtight = (tx: number, ty: number): boolean => {
      const ents = entityByTile.get(tileKey(tx, ty));
      if (!ents) return false;
      for (let i = 0; i < ents.length; i++) {
        if (entityProtos.get(ents[i].protoId)?.airtight) return true;
      }
      return false;
    };
    const isTileSpace = (tx: number, ty: number): boolean => {
      const t = tiles.get(tileKey(tx, ty));
      if (!t) return true;
      return Boolean(tileProtos.get(t.id)?.isSpace);
    };

    ctx.save();
    for (let ty = minTY; ty <= maxTY; ty++) {
      for (let tx = minTX; tx <= maxTX; tx++) {
        const sx = Math.floor(worldToScreenX(tx - 0.5));
        const sy = Math.floor(worldToScreenY(ty + 0.5));
        const ex = Math.floor(worldToScreenX(tx + 0.5));
        const ey = Math.floor(worldToScreenY(ty - 0.5));
        const w = Math.max(1, ex - sx);
        const h = Math.max(1, ey - sy);

        if (isTileAirtight(tx, ty)) {
          ctx.fillStyle = 'rgba(58, 216, 255, 0.24)';
          ctx.strokeStyle = 'rgba(58, 216, 255, 0.85)';
          ctx.lineWidth = 1;
          ctx.fillRect(sx, sy, w, h);
          ctx.strokeRect(sx + 0.5, sy + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
        } else if (!isTileSpace(tx, ty)) {
          // Flag floor edges exposed straight to space (hull breach warning!)
          const breachN = isTileSpace(tx, ty + 1) && !isTileAirtight(tx, ty + 1);
          const breachS = isTileSpace(tx, ty - 1) && !isTileAirtight(tx, ty - 1);
          const breachE = isTileSpace(tx + 1, ty) && !isTileAirtight(tx + 1, ty);
          const breachW = isTileSpace(tx - 1, ty) && !isTileAirtight(tx - 1, ty);
          if (breachN || breachS || breachE || breachW) {
            ctx.fillStyle = 'rgba(255, 65, 65, 0.14)';
            ctx.fillRect(sx, sy, w, h);
            ctx.strokeStyle = 'rgba(255, 75, 75, 0.95)';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            if (breachN) { ctx.moveTo(sx, sy + 1); ctx.lineTo(ex, sy + 1); }
            if (breachS) { ctx.moveTo(sx, ey - 1); ctx.lineTo(ex, ey - 1); }
            if (breachE) { ctx.moveTo(ex - 1, sy); ctx.lineTo(ex - 1, ey); }
            if (breachW) { ctx.moveTo(sx + 1, sy); ctx.lineTo(sx + 1, ey); }
            ctx.stroke();
          }
        }
      }
    }
    ctx.restore();
  }

  // 5.8. Real-time SS14 PointLight Lighting Pass (cached opaqueTiles + pre-indexed lightEntities + integer keys!)
  if (opts.layers.lightingEnabled && opts.layers.ambientDarkness > 0.01) {
    const lCanvas = getLightmapCanvas(Math.max(1, Math.floor(viewW)), Math.max(1, Math.floor(viewH)));
    const lctx = lCanvas.getContext('2d');
    if (lctx) {
      // Fast integer-key opaque lookup across active + visible inactive grids (ZERO allocations!)
      const isOpaqueWorld = (wx: number, wy: number): boolean => {
        const rx = Math.round(wx);
        const ry = Math.round(wy);
        if (activeSpatial.opaqueTiles.has(packCoord(rx, ry))) return true;
        for (let i = 0; i < inactiveCaches.length; i++) {
          const ic = inactiveCaches[i];
          if (ic.cache.opaqueTiles.has(packCoord(rx - ic.gOffX, ry - ic.gOffY))) return true;
        }
        return false;
      };

      // Adaptive ray count & step for locked 60fps even on huge stations with 80+ lights
      const rays = tilePx >= 24 ? 72 : 48;
      const step = tilePx >= 24 ? 0.25 : 0.4;

      const traceLightPoly = (lx: number, ly: number, rWorld: number): Array<[number, number]> => {
        const pts: Array<[number, number]> = [];
        const srcX = Math.round(lx);
        const srcY = Math.round(ly);
        for (let i = 0; i < rays; i++) {
          const ang = (i / rays) * Math.PI * 2;
          const dx = Math.cos(ang);
          const dy = Math.sin(ang);
          let dist = rWorld;
          for (let d = 0.25; d <= rWorld; d += step) {
            const tx = Math.round(lx + dx * d);
            const ty = Math.round(ly + dy * d);
            if ((tx !== srcX || ty !== srcY) && isOpaqueWorld(tx, ty)) {
              dist = Math.min(rWorld, d + 0.18);
              break;
            }
          }
          pts.push([worldToScreenX(lx + dx * dist), worldToScreenY(ly + dy * dist)]);
        }
        return pts;
      };

      // Pull ONLY pre-indexed PointLight entities (never scans walls/floors/items!)
      const lights: Array<{
        sx: number;
        sy: number;
        rPx: number;
        color: string;
        energy: number;
        poly: Array<[number, number]>;
      }> = [];
      const maxLights = opts.exportMode ? 800 : 90;
      const pushEntityLight = (ent: PlacedEntity, offX: number, offY: number) => {
        const ep = entityProtos.get(ent.protoId);
        const pl = ep?.pointLight;
        if (!pl || !pl.enabled) return;
        const lx = ent.x + offX + (pl.offset?.[0] ?? 0);
        const ly = ent.y + offY + (pl.offset?.[1] ?? 0);
        const rWorld = Math.max(1.2, Math.min(12, pl.radius) * 0.72);
        const rPx = Math.max(16, rWorld * tilePx);
        const sx = worldToScreenX(lx);
        const sy = worldToScreenY(ly);
        if (sx + rPx < 0 || sx - rPx > viewW || sy + rPx < 0 || sy - rPx > viewH) return;
        lights.push({
          sx,
          sy,
          rPx,
          color: pl.color,
          energy: Math.max(0.2, Math.min(3, pl.energy)),
          poly: traceLightPoly(lx, ly, rWorld),
        });
        if (lights.length >= maxLights) return; // cap worst-case frame time on massive zoomed-out stations
      };

      for (let i = 0; i < activeSpatial.lightEntities.length && lights.length < maxLights; i++) {
        pushEntityLight(activeSpatial.lightEntities[i], 0, 0);
      }
      for (let j = 0; j < inactiveCaches.length && lights.length < maxLights; j++) {
        const ic = inactiveCaches[j];
        for (let i = 0; i < ic.cache.lightEntities.length && lights.length < maxLights; i++) {
          pushEntityLight(ic.cache.lightEntities[i], ic.gOffX, ic.gOffY);
        }
      }

      // Pass A: Darkness mask with wall-clipped radial cutouts
      lctx.globalCompositeOperation = 'source-over';
      lctx.clearRect(0, 0, lCanvas.width, lCanvas.height);
      lctx.fillStyle = `rgba(6, 7, 15, ${Math.min(0.95, opts.layers.ambientDarkness)})`;
      lctx.fillRect(0, 0, lCanvas.width, lCanvas.height);

      lctx.globalCompositeOperation = 'destination-out';
      for (const l of lights) {
        lctx.save();
        lctx.beginPath();
        for (let i = 0; i < l.poly.length; i++) {
          const [px, py] = l.poly[i];
          if (i === 0) lctx.moveTo(px, py);
          else lctx.lineTo(px, py);
        }
        lctx.closePath();
        lctx.clip();

        const grad = lctx.createRadialGradient(l.sx, l.sy, l.rPx * 0.04, l.sx, l.sy, l.rPx);
        const strength = Math.min(1, 0.92 * Math.sqrt(l.energy));
        grad.addColorStop(0, `rgba(0,0,0,${strength})`);
        grad.addColorStop(0.28, `rgba(0,0,0,${strength * 0.62})`);
        grad.addColorStop(0.62, `rgba(0,0,0,${strength * 0.22})`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        lctx.fillStyle = grad;
        lctx.beginPath();
        lctx.arc(l.sx, l.sy, l.rPx, 0, Math.PI * 2);
        lctx.fill();
        lctx.restore();
      }
      lctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(lCanvas, 0, 0, viewW, viewH);

      // Pass B: Soft additive colored PointLight tint glow (clipped by walls!)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const l of lights) {
        const [r, g, b] = hexToRgbTuple(l.color);
        const glowAlpha = Math.min(0.30, 0.14 * l.energy);
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < l.poly.length; i++) {
          const [px, py] = l.poly[i];
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.clip();

        const grad = ctx.createRadialGradient(l.sx, l.sy, 0, l.sx, l.sy, l.rPx * 0.95);
        grad.addColorStop(0, `rgba(${r},${g},${b},${glowAlpha})`);
        grad.addColorStop(0.45, `rgba(${r},${g},${b},${glowAlpha * 0.35})`);
        grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(l.sx, l.sy, l.rPx * 0.95, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // 6. Ghost Preview & Cursor Highlight
  if (hover.inside) {
    if (opts.activeTool === 'tile' && opts.selectedTile) {
      const half = opts.tileBrushSize === 3 ? 1 : 0;
      for (let dy = -half; dy <= half; dy++) {
        for (let dx = -half; dx <= half; dx++) {
          const tx = hover.tileX + dx;
          const ty = hover.tileY + dy;
          const sx = Math.floor(worldToScreenX(tx - 0.5));
          const sy = Math.floor(worldToScreenY(ty + 0.5));
          const w = Math.floor(worldToScreenX(tx + 0.5)) - sx;
          const h = Math.floor(worldToScreenY(ty - 0.5)) - sy;

          if (!opts.selectedTile.isSpace && opts.selectedTile.sprite) {
            const loaded = spriteCache.getImage(opts.selectedTile.sprite);
            if (loaded?.ok) {
              const sw =
                opts.selectedTile.variants > 1
                  ? Math.floor(loaded.img.naturalWidth / opts.selectedTile.variants)
                  : loaded.img.naturalWidth;
              const v = hashTileVariant(tx, ty, opts.selectedTile.variants);
              ctx.save();
              ctx.globalAlpha = 0.62;
              ctx.drawImage(loaded.img, v * sw, 0, sw, loaded.img.naturalHeight, sx, sy, w, h);
              ctx.restore();
            }
          } else {
            ctx.fillStyle = 'rgba(20, 20, 35, 0.55)';
            ctx.fillRect(sx, sy, w, h);
          }

          ctx.strokeStyle = 'rgba(230, 184, 18, 0.85)';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(sx + 0.75, sy + 0.75, Math.max(1, w - 1.5), Math.max(1, h - 1.5));
        }
      }
    } else if (opts.activeTool === 'entity' && opts.selectedEntity) {
      const gxLeft = Math.floor(worldToScreenX(hover.placeX - 0.5));
      const gxRight = Math.floor(worldToScreenX(hover.placeX + 0.5));
      const gyTop = Math.floor(worldToScreenY(hover.placeY + 0.5));
      const gyBot = Math.floor(worldToScreenY(hover.placeY - 0.5));
      const gw = Math.max(1, gxRight - gxLeft);
      const gh = Math.max(1, gyBot - gyTop);
      const sx = gxLeft + gw / 2;
      const sy = gyTop + gh / 2;
      const ghostTileX = Math.round(hover.placeX);
      const ghostTileY = Math.round(hover.placeY);

      ctx.save();
      ctx.translate(sx, sy);
      ctx.globalAlpha = 0.62;

      // Live smoothed ghost preview against current neighbors!
      const ghostLookup: TileLookup = {
        getEntitiesAtTile(tx: number, ty: number) {
          return entityByTile.get(tileKey(tx, ty)) ?? [];
        },
        getProto(protoId: string) {
          return entityProtos.get(protoId);
        },
      };
      drawSmoothedEntity(
        ctx,
        opts.selectedEntity,
        ghostTileX,
        ghostTileY,
        opts.rotation,
        gw,
        ghostLookup,
        opts.selectedEntity.isPipe ? opts.pipeColor : undefined
      );

      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(90, 200, 110, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-gw / 2 + 0.75, -gh / 2 + 0.75, gw - 1.5, gh - 1.5);
      ctx.restore();
    } else if (opts.activeTool === 'decal' && opts.selectedDecal) {
      const dx = opts.decalSnap ? hover.tileX : Math.round(hover.worldX * 32) / 32;
      const dy = opts.decalSnap ? hover.tileY : Math.round(hover.worldY * 32) / 32;
      const sxLeft = Math.floor(worldToScreenX(dx - 0.5));
      const sxRight = Math.floor(worldToScreenX(dx + 0.5));
      const syTop = Math.floor(worldToScreenY(dy + 0.5));
      const syBot = Math.floor(worldToScreenY(dy - 0.5));
      const dw = Math.max(1, sxRight - sxLeft);
      const dh = Math.max(1, syBot - syTop);
      const effectiveColor =
        opts.decalUseColor || opts.selectedDecal.defaultCustomColor ? opts.decalColor : '#FFFFFF';
      ctx.save();
      ctx.translate(sxLeft + dw / 2, syTop + dh / 2);
      ctx.globalAlpha = 0.75;
      drawDecalSprite(ctx, opts.selectedDecal, effectiveColor, opts.decalAngle, dw);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(230, 184, 18, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-dw / 2 + 0.75, -dh / 2 + 0.75, dw - 1.5, dh - 1.5);
      ctx.restore();
    } else if (opts.activeTool === 'erase-decal') {
      const sx = Math.floor(worldToScreenX(hover.tileX - 0.5));
      const sy = Math.floor(worldToScreenY(hover.tileY + 0.5));
      ctx.strokeStyle = 'rgba(235, 75, 75, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sx + 0.75, sy + 0.75, Math.max(1, drawSize - 1.5), Math.max(1, drawSize - 1.5));
    } else if (opts.activeTool === 'erase-tile') {
      const half = opts.tileBrushSize === 3 ? 1 : 0;
      for (let dy = -half; dy <= half; dy++) {
        for (let dx = -half; dx <= half; dx++) {
          const sx = Math.floor(worldToScreenX(hover.tileX + dx - 0.5));
          const sy = Math.floor(worldToScreenY(hover.tileY + dy + 0.5));
          ctx.fillStyle = 'rgba(207, 47, 47, 0.25)';
          ctx.strokeStyle = 'rgba(235, 75, 75, 0.9)';
          ctx.lineWidth = 1.5;
          ctx.fillRect(sx, sy, drawSize, drawSize);
          ctx.strokeRect(sx + 0.75, sy + 0.75, Math.max(1, drawSize - 1.5), Math.max(1, drawSize - 1.5));
        }
      }
    } else if (opts.activeTool === 'erase-entity' && opts.hoveredEntityUid === null) {
      const sx = Math.floor(worldToScreenX(hover.tileX - 0.5));
      const sy = Math.floor(worldToScreenY(hover.tileY + 0.5));
      ctx.strokeStyle = 'rgba(235, 75, 75, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx + 0.5, sy + 0.5, Math.max(1, drawSize - 1), Math.max(1, drawSize - 1));
    } else if (opts.activeTool === 'pick' && opts.hoveredEntityUid === null) {
      const sx = Math.floor(worldToScreenX(hover.tileX - 0.5));
      const sy = Math.floor(worldToScreenY(hover.tileY + 0.5));
      ctx.strokeStyle = 'rgba(90, 210, 120, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx + 0.5, sy + 0.5, Math.max(1, drawSize - 1), Math.max(1, drawSize - 1));
    } else if (opts.activeTool === 'comp-copy' || opts.activeTool === 'comp-apply') {
      const sx = Math.floor(worldToScreenX(hover.tileX - 0.5));
      const sy = Math.floor(worldToScreenY(hover.tileY + 0.5));
      ctx.strokeStyle = 'rgba(82, 180, 233, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sx + 0.75, sy + 0.75, Math.max(1, drawSize - 1.5), Math.max(1, drawSize - 1.5));
    } else if (opts.activeTool === 'paste' && opts.clipboard) {
      const baseX = hover.tileX;
      const baseY = hover.tileY;
      const cb = opts.clipboard;
      ctx.save();
      ctx.globalAlpha = 0.65;
      // Preview tiles
      for (const t of cb.tiles) {
        const tp = tileProtos.get(t.tile.id);
        if (!tp || tp.isSpace || !tp.sprite) continue;
        const loaded = spriteCache.getImage(tp.sprite);
        if (!loaded?.ok) continue;
        const sx = Math.floor(worldToScreenX(baseX + t.dx - 0.5));
        const sy = Math.floor(worldToScreenY(baseY + t.dy + 0.5));
        const sw = tp.variants > 1 ? Math.floor(loaded.img.naturalWidth / tp.variants) : loaded.img.naturalWidth;
        const v = t.tile.variant % Math.max(1, tp.variants);
        const w = Math.max(1, Math.floor(worldToScreenX(baseX + t.dx + 0.5)) - sx);
        const h = Math.max(1, Math.floor(worldToScreenY(baseY + t.dy - 0.5)) - sy);
        ctx.drawImage(loaded.img, v * sw, 0, sw, loaded.img.naturalHeight, sx, sy, w, h);
      }
      // Preview decals
      for (const d of cb.decals) {
        const dp = decalProtos.get(d.dec.id);
        if (!dp) continue;
        const sx = Math.floor(worldToScreenX(baseX + d.dx - 0.5));
        const sy = Math.floor(worldToScreenY(baseY + d.dy + 0.5));
        const w = Math.max(1, Math.floor(worldToScreenX(baseX + d.dx + 0.5)) - sx);
        const h = Math.max(1, Math.floor(worldToScreenY(baseY + d.dy - 0.5)) - sy);
        ctx.save();
        ctx.translate(sx + w / 2, sy + h / 2);
        drawDecalSprite(ctx, dp, d.dec.color, d.dec.angle, w);
        ctx.restore();
      }
      // Preview entities
      const ghostLookup: TileLookup = {
        getEntitiesAtTile(tx: number, ty: number) {
          return entityByTile.get(tileKey(tx, ty)) ?? [];
        },
        getProto(protoId: string) {
          return entityProtos.get(protoId);
        },
      };
      for (const e of cb.entities) {
        const ep = entityProtos.get(e.ent.protoId);
        if (!ep) continue;
        const wx = baseX + e.dx;
        const wy = baseY + e.dy;
        const sx = Math.floor(worldToScreenX(wx - 0.5));
        const sy = Math.floor(worldToScreenY(wy + 0.5));
        const w = Math.max(1, Math.floor(worldToScreenX(wx + 0.5)) - sx);
        const h = Math.max(1, Math.floor(worldToScreenY(wy - 0.5)) - sy);
        ctx.save();
        ctx.translate(sx + w / 2, sy + h / 2);
        drawSmoothedEntity(ctx, ep, Math.round(wx), Math.round(wy), e.ent.rotation, w, ghostLookup, e.ent.color);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      const boxL = Math.floor(worldToScreenX(baseX - 0.5));
      const boxT = Math.floor(worldToScreenY(baseY + cb.height - 0.5));
      const boxR = Math.floor(worldToScreenX(baseX + cb.width - 0.5));
      const boxB = Math.floor(worldToScreenY(baseY - 0.5));
      ctx.strokeStyle = 'rgba(90, 210, 120, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(boxL + 0.5, boxT + 0.5, Math.max(1, boxR - boxL), Math.max(1, boxB - boxT));
      ctx.setLineDash([]);
      ctx.restore();
    } else if (
      (opts.activeTool === 'auto-decal-brush' ||
        opts.activeTool === 'auto-decal-trim' ||
        opts.activeTool === 'auto-decal-wear') &&
      autoPreview &&
      !opts.shapeDrag &&
      !opts.noiseDragRect
    ) {
      const prev = autoPreview;
      ctx.save();
      // 1. Subtle floor zone highlight
      if (prev.cells.length > 0) {
        ctx.fillStyle =
          opts.activeTool === 'auto-decal-brush'
            ? 'rgba(110, 235, 160, 0.16)'
            : opts.activeTool === 'auto-decal-trim'
              ? 'rgba(245, 200, 75, 0.13)'
              : 'rgba(255, 145, 75, 0.09)';
        for (const c of prev.cells) {
          const cx = Math.floor(worldToScreenX(c.x - 0.5));
          const cy = Math.floor(worldToScreenY(c.y + 0.5));
          const cw = Math.max(1, Math.floor(worldToScreenX(c.x + 0.5)) - cx);
          const ch = Math.max(1, Math.floor(worldToScreenY(c.y - 0.5)) - cy);
          ctx.fillRect(cx, cy, cw, ch);
        }
      }

      // 2. Actual translucent decal sprites preview (with old replaced decals already hidden in Pass 3.5!)
      if (prev.placements.length > 0) {
        const morphedNeighbors = new Set<string>();
        for (const p of prev.placements) {
          const dp = decalProtos.get(p.id);
          if (!dp) continue;
          const isCursorCell = p.x === hover.tileX && p.y === hover.tileY;
          const px = Math.floor(worldToScreenX(p.x - 0.5));
          const py = Math.floor(worldToScreenY(p.y + 0.5));
          const pw = Math.max(1, Math.floor(worldToScreenX(p.x + 0.5)) - px);
          const ph = Math.max(1, Math.floor(worldToScreenY(p.y - 0.5)) - py);
          if (px + pw < 0 || py + ph < 0 || px > viewW || py > viewH) continue;
          if (opts.activeTool === 'auto-decal-brush' && !isCursorCell) {
            morphedNeighbors.add(tileKey(p.x, p.y));
          }
          ctx.globalAlpha = opts.activeTool === 'auto-decal-brush' && !isCursorCell ? 0.92 : 0.78;
          ctx.save();
          ctx.translate(px + pw / 2, py + ph / 2);
          drawDecalSprite(ctx, dp, p.color, p.angle, pw);
          ctx.restore();
        }
        ctx.globalAlpha = 1;

        if (morphedNeighbors.size > 0) {
          ctx.strokeStyle = 'rgba(110, 235, 160, 0.5)';
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 2]);
          for (const mk of morphedNeighbors) {
            const [mx, my] = mk.split(',').map(Number);
            const sxm = Math.floor(worldToScreenX(mx - 0.5));
            const sym = Math.floor(worldToScreenY(my + 0.5));
            ctx.strokeRect(sxm + 0.5, sym + 0.5, Math.max(1, drawSize - 1), Math.max(1, drawSize - 1));
          }
          ctx.setLineDash([]);
        }
      }

      // 3. Crisp cursor tile outline + live badge
      const sx = Math.floor(worldToScreenX(hover.tileX - 0.5));
      const sy = Math.floor(worldToScreenY(hover.tileY + 0.5));
      const accent =
        opts.activeTool === 'auto-decal-brush'
          ? 'rgba(110, 235, 160, 0.95)'
          : opts.activeTool === 'auto-decal-trim'
            ? 'rgba(245, 200, 75, 0.95)'
            : 'rgba(255, 145, 75, 0.95)';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(sx + 1, sy + 1, Math.max(1, drawSize - 2), Math.max(1, drawSize - 2));
      ctx.setLineDash([]);

      if (prev.label) {
        ctx.font = '600 10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(prev.label).width;
        const bx = sx + drawSize + 6;
        const by = sy + 2;
        ctx.fillStyle = 'rgba(14, 15, 22, 0.88)';
        ctx.fillRect(bx - 4, by - 1, tw + 8, 15);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1;
        ctx.strokeRect(bx - 4.5, by - 1.5, tw + 9, 16);
        ctx.fillStyle = '#fff5ee';
        ctx.fillText(prev.label, bx, by + 10);
      }
      ctx.restore();
    } else if (
      (opts.activeTool === 'shape' ||
        opts.activeTool === 'flood-fill' ||
        opts.activeTool === 'tile-noise' ||
        opts.activeTool === 'decal-noise' ||
        opts.activeTool === 'select') &&
      !opts.shapeDrag &&
      !opts.noiseDragRect
    ) {
      const sx = Math.floor(worldToScreenX(hover.tileX - 0.5));
      const sy = Math.floor(worldToScreenY(hover.tileY + 0.5));
      ctx.strokeStyle = opts.activeTool === 'select' ? 'rgba(230, 184, 18, 0.85)' : 'rgba(130, 180, 255, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sx + 0.75, sy + 0.75, Math.max(1, drawSize - 1.5), Math.max(1, drawSize - 1.5));
    }
  }

  // 7. Live Shape Builder preview overlay
  if (opts.shapeDrag) {
    const cells: Cell[] = getShapeCells(
      opts.shapeDrag.kind,
      opts.shapeDrag.x0,
      opts.shapeDrag.y0,
      opts.shapeDrag.x1,
      opts.shapeDrag.y1
    );
    ctx.save();
    for (const c of cells) {
      const sx = Math.floor(worldToScreenX(c.x - 0.5));
      const sy = Math.floor(worldToScreenY(c.y + 0.5));
      const w = Math.max(1, Math.floor(worldToScreenX(c.x + 0.5)) - sx);
      const h = Math.max(1, Math.floor(worldToScreenY(c.y - 0.5)) - sy);
      ctx.fillStyle =
        opts.shapeDrag.target === 'tile'
          ? 'rgba(230, 184, 18, 0.28)'
          : opts.shapeDrag.target === 'entity'
            ? 'rgba(90, 200, 110, 0.30)'
            : 'rgba(82, 180, 233, 0.30)';
      ctx.fillRect(sx, sy, w, h);
      ctx.strokeStyle =
        opts.shapeDrag.target === 'tile'
          ? 'rgba(230, 184, 18, 0.85)'
          : opts.shapeDrag.target === 'entity'
            ? 'rgba(90, 200, 110, 0.9)'
            : 'rgba(82, 180, 233, 0.9)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx + 0.5, sy + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
    }
    const wCount = Math.abs(opts.shapeDrag.x1 - opts.shapeDrag.x0) + 1;
    const hCount = Math.abs(opts.shapeDrag.y1 - opts.shapeDrag.y0) + 1;
    const lblX = Math.floor(worldToScreenX(Math.max(opts.shapeDrag.x0, opts.shapeDrag.x1) + 0.5)) + 6;
    const lblY = Math.floor(worldToScreenY(Math.max(opts.shapeDrag.y0, opts.shapeDrag.y1) + 0.5)) + 14;
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(18, 19, 26, 0.88)';
    const label = `${wCount}×${hCount} (${cells.length})`;
    const tw = ctx.measureText(label).width;
    ctx.fillRect(lblX - 4, lblY - 11, tw + 8, 16);
    ctx.fillStyle = '#fff5ee';
    ctx.fillText(label, lblX, lblY);
    ctx.restore();
  }

  // 8. Noise drag area preview
  if (opts.noiseDragRect) {
    const minX = Math.min(opts.noiseDragRect.x0, opts.noiseDragRect.x1);
    const maxX = Math.max(opts.noiseDragRect.x0, opts.noiseDragRect.x1);
    const minY = Math.min(opts.noiseDragRect.y0, opts.noiseDragRect.y1);
    const maxY = Math.max(opts.noiseDragRect.y0, opts.noiseDragRect.y1);
    const sx = Math.floor(worldToScreenX(minX - 0.5));
    const sy = Math.floor(worldToScreenY(maxY + 0.5));
    const ex = Math.floor(worldToScreenX(maxX + 0.5));
    const ey = Math.floor(worldToScreenY(minY - 0.5));
    ctx.save();
    ctx.fillStyle = 'rgba(130, 175, 255, 0.14)';
    ctx.strokeStyle = 'rgba(130, 185, 255, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.fillRect(sx, sy, Math.max(1, ex - sx), Math.max(1, ey - sy));
    ctx.strokeRect(sx + 0.5, sy + 0.5, Math.max(1, ex - sx), Math.max(1, ey - sy));
    ctx.setLineDash([]);
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#fff5ee';
    ctx.fillText(`${maxX - minX + 1}×${maxY - minY + 1}`, sx + 6, sy + 14);
    ctx.restore();
  }

  // 9. Active Selection Rectangle
  if (opts.selectionRect) {
    const minX = Math.min(opts.selectionRect.x0, opts.selectionRect.x1);
    const maxX = Math.max(opts.selectionRect.x0, opts.selectionRect.x1);
    const minY = Math.min(opts.selectionRect.y0, opts.selectionRect.y1);
    const maxY = Math.max(opts.selectionRect.y0, opts.selectionRect.y1);
    const sx = Math.floor(worldToScreenX(minX - 0.5));
    const sy = Math.floor(worldToScreenY(maxY + 0.5));
    const ex = Math.floor(worldToScreenX(maxX + 0.5));
    const ey = Math.floor(worldToScreenY(minY - 0.5));
    ctx.save();
    ctx.fillStyle = 'rgba(230, 184, 18, 0.10)';
    ctx.strokeStyle = '#e6b812';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.fillRect(sx, sy, Math.max(1, ex - sx), Math.max(1, ey - sy));
    ctx.strokeRect(sx + 0.5, sy + 0.5, Math.max(1, ex - sx), Math.max(1, ey - sy));
    ctx.setLineDash([]);
    const label = `${maxX - minX + 1}×${maxY - minY + 1}`;
    ctx.font = '600 11px "JetBrains Mono", monospace';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(24, 22, 16, 0.9)';
    ctx.fillRect(sx, Math.max(0, sy - 18), tw + 8, 16);
    ctx.fillStyle = '#ffd966';
    ctx.fillText(label, sx + 4, Math.max(12, sy - 6));
    ctx.restore();
  }

  // 10. Symmetry / Mirror axis guides (hidden on image export)
  if (!opts.exportMode && opts.mirror && opts.mirror.mode !== 'off') {
    drawMirrorAxes(ctx, viewW, viewH, worldToScreenX, worldToScreenY, opts.mirror);
  }

  // 11. Ruler measurement overlay (hidden on image export)
  if (!opts.exportMode && opts.ruler) {
    drawRulerOverlay(ctx, worldToScreenX, worldToScreenY, opts.ruler, opts.rulerUnit);
  }
}
