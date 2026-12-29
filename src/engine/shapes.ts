export type ShapeKind = 'rect-fill' | 'rect-outline' | 'line' | 'circle-fill' | 'circle-outline';

export interface Cell {
  x: number;
  y: number;
}

export function getRectCells(x0: number, y0: number, x1: number, y1: number, filled: boolean): Cell[] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const out: Cell[] = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (filled || x === minX || x === maxX || y === minY || y === maxY) {
        out.push({ x, y });
      }
    }
  }
  return out;
}

export function getLineCells(x0: number, y0: number, x1: number, y1: number): Cell[] {
  const out: Cell[] = [];
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  for (let safety = 0; safety < 2000; safety++) {
    out.push({ x: cx, y: cy });
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return out;
}

export function getCircleCells(x0: number, y0: number, x1: number, y1: number, filled: boolean): Cell[] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = (maxX - minX) / 2 + 0.5;
  const ry = (maxY - minY) / 2 + 0.5;

  const inside = new Set<string>();
  const key = (x: number, y: number) => `${x},${y}`;

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      if (nx * nx + ny * ny <= 1.0) {
        inside.add(key(x, y));
      }
    }
  }

  const out: Cell[] = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!inside.has(key(x, y))) continue;
      if (filled) {
        out.push({ x, y });
      } else {
        const border =
          !inside.has(key(x + 1, y)) ||
          !inside.has(key(x - 1, y)) ||
          !inside.has(key(x, y + 1)) ||
          !inside.has(key(x, y - 1));
        if (border) out.push({ x, y });
      }
    }
  }
  return out;
}

export function getShapeCells(kind: ShapeKind, x0: number, y0: number, x1: number, y1: number): Cell[] {
  switch (kind) {
    case 'rect-fill':
      return getRectCells(x0, y0, x1, y1, true);
    case 'rect-outline':
      return getRectCells(x0, y0, x1, y1, false);
    case 'line':
      return getLineCells(x0, y0, x1, y1);
    case 'circle-fill':
      return getCircleCells(x0, y0, x1, y1, true);
    case 'circle-outline':
      return getCircleCells(x0, y0, x1, y1, false);
  }
}

export function coordHashRng(seed: number, x: number, y: number, salt = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041 + salt * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function pickWeighted<T extends { weight: number }>(items: T[], r: number): T | null {
  if (items.length === 0) return null;
  let total = 0;
  for (const it of items) total += Math.max(0, it.weight);
  if (total <= 0) return items[0];
  let acc = r * total;
  for (const it of items) {
    acc -= Math.max(0, it.weight);
    if (acc <= 0) return it;
  }
  return items[items.length - 1];
}
