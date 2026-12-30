export type MirrorMode = 'off' | 'x' | 'y' | 'both';
export type MirrorFlip = Exclude<MirrorMode, 'off'>;

export interface MirrorConfig {
  mode: MirrorMode;
  axisX: number; // active-grid local coordinate (snapped to 0.5: integer = tile center, .5 = tile seam)
  axisY: number;
}

export interface MirrorCopy {
  x: number;
  y: number;
  flip: MirrorFlip | null;
}

/** Snap a mirror axis coordinate to 0.5 increments (tile center = integer, tile seam = n + 0.5). */
export function snapMirrorAxis(value: number): number {
  return Math.round(value * 2) / 2;
}

/** Mirror a coordinate across axisX/axisY according to the requested flip. */
export function mirrorCoord(
  x: number,
  y: number,
  axisX: number,
  axisY: number,
  flip: MirrorFlip
): [number, number] {
  const mx = flip === 'y' ? x : 2 * axisX - x;
  const my = flip === 'x' ? y : 2 * axisY - y;
  return [Math.round(mx * 1e6) / 1e6, Math.round(my * 1e6) / 1e6];
}

/**
 * Expand a single point into 1, 2, or 4 unique symmetry copies (original always first).
 * Deduplicates points landing directly on a mirror axis.
 */
export function getMirrorCopies(
  x: number,
  y: number,
  cfg: MirrorConfig
): MirrorCopy[] {
  const copies: MirrorCopy[] = [{ x, y, flip: null }];
  if (cfg.mode === 'off') return copies;
  const flips: MirrorFlip[] =
    cfg.mode === 'both' ? ['x', 'y', 'both'] : [cfg.mode];
  for (const flip of flips) {
    const [mx, my] = mirrorCoord(x, y, cfg.axisX, cfg.axisY, flip);
    const exists = copies.some(
      (c) => Math.abs(c.x - mx) < 1e-4 && Math.abs(c.y - my) < 1e-4
    );
    if (!exists) copies.push({ x: mx, y: my, flip });
  }
  return copies;
}

/**
 * Mirror an SS14 cardinal rotation index (0=South, 1=West, 2=North, 3=East, CW steps).
 * Across vertical line X=axisX ('x'): West(1) <-> East(3); South(0) & North(2) unchanged.
 * Across horizontal line Y=axisY ('y'): South(0) <-> North(2); West(1) & East(3) unchanged.
 */
export function mirrorCardinalRotation(rot: number, flip: MirrorFlip | null): number {
  const r = ((rot % 4) + 4) % 4;
  if (!flip) return r;
  if (flip === 'both') return (r + 2) % 4;
  if (flip === 'x') {
    if (r === 1) return 3;
    if (r === 3) return 1;
    return r;
  }
  // flip === 'y'
  if (r === 0) return 2;
  if (r === 2) return 0;
  return r;
}

/** Mirror a decal angle in degrees CW into [0, 360). */
export function mirrorDecalAngle(angleDeg: number, flip: MirrorFlip | null): number {
  if (!flip) return ((angleDeg % 360) + 360) % 360;
  let next = angleDeg;
  if (flip === 'x') next = -angleDeg;
  else if (flip === 'y') next = 180 - angleDeg;
  else next = angleDeg + 180;
  const norm = ((next % 360) + 360) % 360;
  return Math.abs(norm - 360) < 1e-6 ? 0 : Math.round(norm * 1000) / 1000;
}

/** Draw active symmetry axis guide lines on the editor canvas. */
export function drawMirrorAxes(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  worldToScreenX: (wx: number) => number,
  worldToScreenY: (wy: number) => number,
  cfg: MirrorConfig
): void {
  if (cfg.mode === 'off') return;
  ctx.save();
  ctx.setLineDash([8, 5]);
  ctx.lineWidth = 1.75;

  if (cfg.mode === 'x' || cfg.mode === 'both') {
    const sx = Math.floor(worldToScreenX(cfg.axisX)) + 0.5;
    if (sx >= -4 && sx <= viewW + 4) {
      ctx.strokeStyle = 'rgba(255, 110, 180, 0.85)';
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, viewH);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.font = '600 10px "JetBrains Mono", monospace';
      const lbl = `X=${cfg.axisX}`;
      const tw = ctx.measureText(lbl).width;
      ctx.fillStyle = 'rgba(28, 14, 24, 0.9)';
      ctx.fillRect(sx - tw / 2 - 4, 48, tw + 8, 15);
      ctx.strokeStyle = 'rgba(255, 110, 180, 0.8)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx - tw / 2 - 4.5, 47.5, tw + 9, 16);
      ctx.fillStyle = '#ff99cc';
      ctx.fillText(lbl, sx - tw / 2, 59);
      ctx.setLineDash([8, 5]);
      ctx.lineWidth = 1.75;
    }
  }

  if (cfg.mode === 'y' || cfg.mode === 'both') {
    const sy = Math.floor(worldToScreenY(cfg.axisY)) + 0.5;
    if (sy >= -4 && sy <= viewH + 4) {
      ctx.strokeStyle = 'rgba(110, 210, 255, 0.85)';
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(viewW, sy);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.font = '600 10px "JetBrains Mono", monospace';
      const lbl = `Y=${cfg.axisY}`;
      const tw = ctx.measureText(lbl).width;
      ctx.fillStyle = 'rgba(12, 22, 30, 0.9)';
      ctx.fillRect(10, sy - 8, tw + 8, 15);
      ctx.strokeStyle = 'rgba(110, 210, 255, 0.8)';
      ctx.lineWidth = 1;
      ctx.strokeRect(9.5, sy - 8.5, tw + 9, 16);
      ctx.fillStyle = '#99e2ff';
      ctx.fillText(lbl, 14, sy + 3);
    }
  }

  ctx.restore();
}
