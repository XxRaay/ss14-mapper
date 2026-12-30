import type { ClipboardData, EntityProto, PlacedDecal, PlacedEntity, PlacedTile } from '../types/ss14.ts';

export interface SelectionRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function coordKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function buildClipboardFromSelection(
  sel: SelectionRect,
  tiles: Map<string, PlacedTile>,
  decals: PlacedDecal[],
  entities: PlacedEntity[]
): ClipboardData {
  const minX = Math.min(sel.x0, sel.x1);
  const maxX = Math.max(sel.x0, sel.x1);
  const minY = Math.min(sel.y0, sel.y1);
  const maxY = Math.max(sel.y0, sel.y1);

  const cbTiles: ClipboardData['tiles'] = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const t = tiles.get(coordKey(x, y));
      if (t) cbTiles.push({ dx: x - minX, dy: y - minY, tile: { ...t } });
    }
  }

  const cbDecals: ClipboardData['decals'] = [];
  for (const d of decals) {
    if (d.x >= minX - 0.5 && d.x <= maxX + 0.5 && d.y >= minY - 0.5 && d.y <= maxY + 0.5) {
      cbDecals.push({
        dx: d.x - minX,
        dy: d.y - minY,
        dec: { id: d.id, color: d.color, angle: d.angle, zIndex: d.zIndex, cleanable: d.cleanable },
      });
    }
  }

  const cbEntities: ClipboardData['entities'] = [];
  for (const e of entities) {
    if (e.x >= minX - 0.5 && e.x <= maxX + 0.5 && e.y >= minY - 0.5 && e.y <= maxY + 0.5) {
      cbEntities.push({
        dx: e.x - minX,
        dy: e.y - minY,
        ent: { protoId: e.protoId, rotation: e.rotation, color: e.color },
      });
    }
  }

  return {
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    tiles: cbTiles,
    decals: cbDecals,
    entities: cbEntities,
  };
}

/** Rotate clipboard 90° clockwise around bounding box: (dx, dy) -> (dy, W - 1 - dx) */
export function rotateClipboardData(
  prev: ClipboardData,
  entityProtoMap: Map<string, EntityProto>
): ClipboardData {
  const W = prev.width;
  return {
    width: prev.height,
    height: prev.width,
    tiles: prev.tiles.map((t) => ({ dx: t.dy, dy: W - 1 - t.dx, tile: { ...t.tile } })),
    decals: prev.decals.map((d) => ({
      dx: d.dy,
      dy: W - 1 - d.dx,
      dec: { ...d.dec, angle: (d.dec.angle + 90) % 360 },
    })),
    entities: prev.entities.map((e) => {
      const ep = entityProtoMap.get(e.ent.protoId);
      return {
        dx: e.dy,
        dy: W - 1 - e.dx,
        ent: { ...e.ent, rotation: ep?.noRot ? 0 : (e.ent.rotation + 1) % 4 },
      };
    }),
  };
}
