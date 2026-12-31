import type { EntityProto, PlacedEntity, SerializedGridData } from '../types/ss14.ts';
import { packCoord, type GridSpatialCache } from './spatial.ts';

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

export interface InactiveGridSpatialEntry {
  grid: SerializedGridData;
  cache: GridSpatialCache;
  gOffX: number;
  gOffY: number;
}

export interface LightingPassArgs {
  ctx: CanvasRenderingContext2D;
  viewW: number;
  viewH: number;
  tilePx: number;
  ambientDarkness: number;
  exportMode?: boolean;
  activeSpatial: GridSpatialCache;
  inactiveCaches: InactiveGridSpatialEntry[];
  entityProtos: Map<string, EntityProto>;
  worldToScreenX: (wx: number) => number;
  worldToScreenY: (wy: number) => number;
}

/**
 * Real-time SS14 PointLight 2D raycast shadow & additive tint lighting pass.
 */
export function renderPointLightPass({
  ctx,
  viewW,
  viewH,
  tilePx,
  ambientDarkness,
  exportMode,
  activeSpatial,
  inactiveCaches,
  entityProtos,
  worldToScreenX,
  worldToScreenY,
}: LightingPassArgs): void {
  const lCanvas = getLightmapCanvas(Math.max(1, Math.floor(viewW)), Math.max(1, Math.floor(viewH)));
  const lctx = lCanvas.getContext('2d');
  if (!lctx) return;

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

  const lights: Array<{
    sx: number;
    sy: number;
    rPx: number;
    color: string;
    energy: number;
    poly: Array<[number, number]>;
  }> = [];
  const maxLights = exportMode ? 800 : 90;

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
  lctx.fillStyle = `rgba(6, 7, 15, ${Math.min(0.95, ambientDarkness)})`;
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
