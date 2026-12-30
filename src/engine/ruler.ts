export type RulerSnap = 'centers' | 'corners' | 'free';

export interface RulerPoint {
  x: number; // active-grid local coordinate
  y: number;
}

export interface RulerMeasurement {
  dx: number;
  dy: number;
  distance: number;
  angleDeg: number;
}

export interface RulerState {
  start: RulerPoint;
  end: RulerPoint;
  fixed: boolean;
}

/**
 * Snap a local coordinate (tile centers are integers in SS14 Mapper).
 * - 'centers': integer tile center (e.g. 0, 1, -2)
 * - 'corners': tile corner / seam (e.g. -0.5, 0.5, 1.5)
 * - 'free': rounded to 0.01 tile
 */
export function snapRulerPoint(x: number, y: number, snap: RulerSnap): RulerPoint {
  if (snap === 'centers') {
    return { x: Math.floor(x + 0.5), y: Math.floor(y + 0.5) };
  }
  if (snap === 'corners') {
    return { x: Math.floor(x) + 0.5, y: Math.floor(y) + 0.5 };
  }
  return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
}

export function measureRuler(a: RulerPoint, b: RulerPoint): RulerMeasurement {
  const dx = Math.round((b.x - a.x) * 100) / 100;
  const dy = Math.round((b.y - a.y) * 100) / 100;
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  const angleDeg = ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 360) % 360;
  return {
    dx,
    dy,
    distance: Math.round(distance * 100) / 100,
    angleDeg: Math.round(angleDeg * 10) / 10,
  };
}

export function formatRulerLabel(a: RulerPoint, b: RulerPoint, unit = 'tiles'): string {
  const m = measureRuler(a, b);
  const fmt = (n: number) => (Object.is(n, -0) ? '0' : Number(n.toFixed(2)).toString());
  return `${fmt(m.distance)} ${unit} · ΔX ${fmt(m.dx)} · ΔY ${fmt(m.dy)}`;
}

/** Draw the ruler measurement line, orthogonal ΔX/ΔY guides, end pins, and label. */
export function drawRulerOverlay(
  ctx: CanvasRenderingContext2D,
  worldToScreenX: (wx: number) => number,
  worldToScreenY: (wy: number) => number,
  ruler: RulerState,
  unit = 'tiles'
): void {
  const ax = worldToScreenX(ruler.start.x);
  const ay = worldToScreenY(ruler.start.y);
  const bx = worldToScreenX(ruler.end.x);
  const by = worldToScreenY(ruler.end.y);

  ctx.save();

  // Subtle orthogonal ΔX / ΔY right-triangle guides
  if (Math.abs(bx - ax) > 6 && Math.abs(by - ay) > 6) {
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(126, 226, 255, 0.38)';
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Dark backing stroke for high contrast over bright tiles
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(12, 20, 28, 0.85)';
  ctx.stroke();

  // Main cyan line (dashed while dragging, solid once pinned)
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#7ee2ff';
  if (!ruler.fixed) ctx.setLineDash([6, 4]);
  ctx.stroke();
  ctx.setLineDash([]);

  // End pins
  for (const [px, py] of [
    [ax, ay],
    [bx, by],
  ]) {
    ctx.beginPath();
    ctx.arc(px, py, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#0e161f';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#7ee2ff';
    ctx.stroke();
  }

  // Crisp pill label at midpoint
  const label = formatRulerLabel(ruler.start, ruler.end, unit);
  ctx.font = '600 11px "JetBrains Mono", monospace';
  const tw = ctx.measureText(label).width;
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2 - 14;
  ctx.fillStyle = 'rgba(14, 22, 30, 0.92)';
  ctx.fillRect(mx - tw / 2 - 6, my - 11, tw + 12, 18);
  ctx.strokeStyle = 'rgba(126, 226, 255, 0.85)';
  ctx.lineWidth = 1;
  ctx.strokeRect(mx - tw / 2 - 6.5, my - 11.5, tw + 13, 19);
  ctx.fillStyle = '#e6f9ff';
  ctx.fillText(label, mx - tw / 2, my + 2);

  ctx.restore();
}
