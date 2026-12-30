import type {
  DecalProto,
  EntityProto,
  LayerVisibility,
  PlacedEntity,
  SerializedGridData,
  TileProto,
} from '../types/ss14.ts';
import type { SS14ParallaxRenderer } from './parallax.ts';
import { renderMapperCanvas } from './renderer.ts';
import { spriteCache } from './sprites.ts';

export type MapRenderScope = 'all' | 'active';
export type MapRenderBackground = 'parallax' | 'transparent' | 'color';
export type MapRenderFormat = 'image/png' | 'image/webp' | 'image/jpeg';

export interface MapRenderSettings {
  scope: MapRenderScope;
  pxPerTile: number;
  paddingTiles: number;
  backgroundMode: MapRenderBackground;
  backgroundColor: string;
  format: MapRenderFormat;
  quality: number; // 0.5..1.0 (for WebP / JPEG)
  showGrid: boolean;
  showSubfloor: boolean;
  showDeviceLinks: boolean;
  layers: LayerVisibility;
}

export interface WorldBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  widthTiles: number;
  heightTiles: number;
  centerX: number;
  centerY: number;
}

export interface RenderDimensions {
  width: number;
  height: number;
  effectivePxPerTile: number;
  clamped: boolean;
}

export const MAX_RENDER_CANVAS_DIM = 16384;
export const MAX_RENDER_PREVIEW_DIM = 960;

/**
 * Compute world-space bounding box (in tile centers) covering the selected grids.
 * Ignores Space tiles when non-space content exists; falls back to decals and entities.
 */
export function computeMapRenderBounds(
  grids: SerializedGridData[],
  activeGridUid: number,
  scope: MapRenderScope,
  paddingTiles: number,
  tileProtos?: Map<string, TileProto>
): WorldBounds | null {
  const targets =
    scope === 'active'
      ? grids.filter((g) => g.uid === activeGridUid)
      : grids.filter((g) => g.visible);

  if (targets.length === 0) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const include = (wx: number, wy: number) => {
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;
  };

  for (const g of targets) {
    const ox = g.offsetX;
    const oy = g.offsetY;
    for (const [k, t] of g.tiles.entries()) {
      if (t.id === 'Space' || tileProtos?.get(t.id)?.isSpace) continue;
      const comma = k.indexOf(',');
      if (comma === -1) continue;
      const tx = Number(k.slice(0, comma));
      const ty = Number(k.slice(comma + 1));
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
      include(tx + ox, ty + oy);
    }
    for (const d of g.decals) {
      include(d.x + ox, d.y + oy);
    }
    for (const e of g.entities) {
      include(e.x + ox, e.y + oy);
    }
  }

  if (!Number.isFinite(minX)) return null;

  const pad = Math.max(0, Number.isFinite(paddingTiles) ? paddingTiles : 0);
  const pMinX = Math.floor(minX) - pad;
  const pMaxX = Math.ceil(maxX) + pad;
  const pMinY = Math.floor(minY) - pad;
  const pMaxY = Math.ceil(maxY) + pad;
  const widthTiles = Math.max(1, pMaxX - pMinX + 1);
  const heightTiles = Math.max(1, pMaxY - pMinY + 1);

  return {
    minX: pMinX,
    maxX: pMaxX,
    minY: pMinY,
    maxY: pMaxY,
    widthTiles,
    heightTiles,
    centerX: (pMinX + pMaxX) / 2,
    centerY: (pMinY + pMaxY) / 2,
  };
}

/**
 * Compute output pixel dimensions clamped safely within browser canvas limits.
 */
export function computeRenderDimensions(
  bounds: WorldBounds,
  pxPerTile: number,
  maxDim = MAX_RENDER_CANVAS_DIM
): RenderDimensions {
  const safeMax = Math.max(64, maxDim);
  const requestedPpt = Math.max(1, pxPerTile);
  const rawW = bounds.widthTiles * requestedPpt;
  const rawH = bounds.heightTiles * requestedPpt;
  const maxSide = Math.max(rawW, rawH);

  if (maxSide <= safeMax) {
    return {
      width: Math.max(1, Math.round(rawW)),
      height: Math.max(1, Math.round(rawH)),
      effectivePxPerTile: requestedPpt,
      clamped: false,
    };
  }

  const scale = safeMax / maxSide;
  const effectivePxPerTile = requestedPpt * scale;
  return {
    width: Math.max(1, Math.round(rawW * scale)),
    height: Math.max(1, Math.round(rawH * scale)),
    effectivePxPerTile,
    clamped: true,
  };
}

export function buildRenderFilename(baseName: string, format: MapRenderFormat): string {
  const ext = format === 'image/jpeg' ? 'jpg' : format === 'image/webp' ? 'webp' : 'png';
  const cleaned = baseName
    .trim()
    .replace(/\.(yml|yaml|png|jpe?g|webp)$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim();
  return `${cleaned || 'ss14_map'}.${ext}`;
}

function buildEntityByTileMap(entities: PlacedEntity[]): Map<string, PlacedEntity[]> {
  const map = new Map<string, PlacedEntity[]>();
  for (let i = 0; i < entities.length; i++) {
    const e = entities[i];
    const k = `${Math.round(e.x)},${Math.round(e.y)}`;
    let list = map.get(k);
    if (!list) {
      list = [];
      map.set(k, list);
    }
    list.push(e);
  }
  return map;
}

export interface ExecuteMapRenderArgs {
  canvas: HTMLCanvasElement;
  grids: SerializedGridData[];
  activeGridUid: number;
  settings: MapRenderSettings;
  parallax: SS14ParallaxRenderer;
  tileProtos: Map<string, TileProto>;
  decalProtos: Map<string, DecalProto>;
  entityProtos: Map<string, EntityProto>;
  worldVersion: number;
  maxDim?: number;
  waitForAssets?: boolean;
}

/**
 * Render the selected map/grid bounds to a target canvas using the exact SS14 editor renderer.
 * When `waitForAssets` is true, loops up to 3 passes until all newly triggered RSI metas & PNGs load.
 */
export async function renderMapToCanvas(
  args: ExecuteMapRenderArgs
): Promise<{ width: number; height: number; clamped: boolean; bounds: WorldBounds } | null> {
  const {
    canvas,
    grids,
    activeGridUid,
    settings,
    parallax,
    tileProtos,
    decalProtos,
    entityProtos,
    worldVersion,
    maxDim = MAX_RENDER_CANVAS_DIM,
    waitForAssets = false,
  } = args;

  const bounds = computeMapRenderBounds(grids, activeGridUid, settings.scope, settings.paddingTiles, tileProtos);
  if (!bounds) return null;

  const targets =
    settings.scope === 'active'
      ? grids.filter((g) => g.uid === activeGridUid)
      : grids.filter((g) => g.visible);
  const primary = targets.find((g) => g.uid === activeGridUid) ?? targets[0];
  if (!primary) return null;

  const otherGrids = settings.scope === 'all' ? targets.filter((g) => g.uid !== primary.uid) : [];
  const dims = computeRenderDimensions(bounds, settings.pxPerTile, maxDim);

  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // JPEG has no alpha channel — fall back cleanly to solid dark background if transparent was chosen
  const effectiveBgMode: MapRenderBackground =
    settings.format === 'image/jpeg' && settings.backgroundMode === 'transparent'
      ? 'color'
      : settings.backgroundMode;

  const cam = {
    x: bounds.centerX - primary.offsetX,
    y: bounds.centerY - primary.offsetY,
    zoom: dims.effectivePxPerTile / 32,
  };
  const entityByTile = buildEntityByTileMap(primary.entities);
  const hover = {
    worldX: 0,
    worldY: 0,
    tileX: 0,
    tileY: 0,
    placeX: 0,
    placeY: 0,
    inside: false,
  };

  const effectiveWorldVersion = primary.uid === activeGridUid ? worldVersion : -(Math.abs(worldVersion) + primary.uid + 100);
  const drawOnce = () => {
    renderMapperCanvas(
      ctx,
      dims.width,
      dims.height,
      cam,
      parallax,
      primary.tiles,
      tileProtos,
      primary.decals,
      decalProtos,
      primary.entities,
      entityByTile,
      entityProtos,
      hover,
      {
        showGrid: settings.showGrid,
        showSubfloor: settings.showSubfloor,
        activeTool: 'none',
        selectedEntity: null,
        selectedTile: null,
        selectedDecal: null,
        decalColor: '#FFFFFFFF',
        decalUseColor: false,
        decalAngle: 0,
        decalSnap: false,
        rotation: 0,
        pipeColor: '#FFFFFF',
        tileBrushSize: 1,
        hoveredEntityUid: null,
        hoveredDecalUid: null,
        selectionRect: null,
        shapeDrag: null,
        noiseDragRect: null,
        clipboard: null,
        layers: settings.layers,
        otherGrids,
        activeGridOffset: { x: primary.offsetX, y: primary.offsetY },
        activeGridVisible: true,
        worldVersion: effectiveWorldVersion,
        showDeviceLinks: settings.showDeviceLinks,
        exportMode: true,
        backgroundMode: effectiveBgMode,
        backgroundColor: settings.backgroundColor,
      }
    );
  };

  drawOnce();
  if (waitForAssets) {
    for (let pass = 0; pass < 3; pass++) {
      if (!spriteCache.hasPendingAssets()) break;
      await spriteCache.waitForPendingAssets(8000);
      drawOnce();
    }
  }

  return { width: dims.width, height: dims.height, clamped: dims.clamped, bounds };
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  format: MapRenderFormat,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    const q = format === 'image/png' ? undefined : Math.max(0.5, Math.min(1, quality));
    canvas.toBlob((blob) => resolve(blob), format, q);
  });
}
