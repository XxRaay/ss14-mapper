import type { EntityProto, PlacedEntity, PlacedTile } from '../types/ss14.ts';
import type { Cell } from './shapes.ts';

function key(x: number, y: number): string {
  return `${x},${y}`;
}

/**
 * Iterative BFS flood fill bounded to `maxCells` so clicking open space never freezes the tab.
 * Stops naturally at airtight entities (walls, windows, closed airlocks) AND at tile ID changes!
 */
export function computeTileFloodFill(
  startX: number,
  startY: number,
  tiles: Map<string, PlacedTile>,
  entityByTile: Map<string, PlacedEntity[]>,
  entityProtos: Map<string, EntityProto>,
  maxCells = 2500
): { cells: Cell[]; truncated: boolean } {
  const startTileId = tiles.get(key(startX, startY))?.id ?? null;

  const isWallAt = (x: number, y: number): boolean => {
    const ents = entityByTile.get(key(x, y));
    if (!ents) return false;
    for (let i = 0; i < ents.length; i++) {
      const ep = entityProtos.get(ents[i].protoId);
      if (ep?.airtight) return true;
    }
    return false;
  };

  if (isWallAt(startX, startY)) {
    return { cells: [], truncated: false };
  }

  const visited = new Set<string>([key(startX, startY)]);
  const queue: Cell[] = [{ x: startX, y: startY }];
  const cells: Cell[] = [];
  let head = 0;
  let truncated = false;

  const dirs: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (head < queue.length) {
    const cur = queue[head++];
    cells.push(cur);
    if (cells.length >= maxCells) {
      truncated = true;
      break;
    }
    for (let i = 0; i < 4; i++) {
      const nx = cur.x + dirs[i][0];
      const ny = cur.y + dirs[i][1];
      const nk = key(nx, ny);
      if (visited.has(nk)) continue;
      if (isWallAt(nx, ny)) continue;
      const nTileId = tiles.get(nk)?.id ?? null;
      if (nTileId !== startTileId) continue;
      visited.add(nk);
      queue.push({ x: nx, y: ny });
    }
  }

  return { cells, truncated };
}
