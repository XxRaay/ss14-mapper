import type { ClipboardData, EntityProto, PlacedDecal, PlacedEntity, PlacedTile } from '../types/ss14.ts';
import { deepClone, isPlainObject } from './vv.ts';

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
      const entPayload: Omit<PlacedEntity, 'uid' | 'x' | 'y'> = {
        protoId: e.protoId,
        rotation: e.rotation,
        ...(e.color !== undefined ? { color: e.color } : {}),
        ...(e.rawRotRad !== undefined ? { rawRotRad: e.rawRotRad } : {}),
        ...(e.rawComponents ? { rawComponents: deepClone(e.rawComponents) } : {}),
        ...(e.missingComponents ? { missingComponents: [...e.missingComponents] } : {}),
      };
      cbEntities.push({
        dx: e.x - minX,
        dy: e.y - minY,
        sourceUid: e.uid,
        ent: entPayload,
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

/**
 * Instantiate clipboard entities with newly allocated UIDs, remapping internal
 * `DeviceLinkSource.linkedPorts` between copied entities and stripping links to uncopied UIDs.
 */
export function instantiateClipboardEntities(
  cbEntities: ClipboardData['entities'],
  allocEntUid: () => number
): PlacedEntity[] {
  const uidRemap = new Map<number, number>();
  const created: PlacedEntity[] = cbEntities.map((item) => {
    const newUid = allocEntUid();
    if (item.sourceUid !== undefined) {
      uidRemap.set(item.sourceUid, newUid);
    }
    return {
      uid: newUid,
      ...item.ent,
      origUid: undefined, // freshly pasted entities should not alias original YAML UIDs
      rawComponents: item.ent.rawComponents ? deepClone(item.ent.rawComponents) : undefined,
      missingComponents: item.ent.missingComponents ? [...item.ent.missingComponents] : undefined,
      x: item.dx,
      y: item.dy,
    };
  });

  // Remap internal DeviceLinkSource links within the pasted group; strip external dangling links
  for (const ent of created) {
    if (!ent.rawComponents) continue;
    const nextComps: Record<string, any>[] = [];
    for (const comp of ent.rawComponents) {
      if (comp?.type === 'DeviceLinkSource' && isPlainObject(comp.linkedPorts)) {
        const nextLinked: Record<string, any> = {};
        for (const [oldSinkStr, pairs] of Object.entries(comp.linkedPorts)) {
          const mappedSink = uidRemap.get(Number(oldSinkStr));
          if (mappedSink !== undefined) {
            nextLinked[String(mappedSink)] = deepClone(pairs);
          }
        }
        if (Object.keys(nextLinked).length > 0) {
          nextComps.push({ ...comp, linkedPorts: nextLinked });
        } else {
          const rest = { ...comp };
          delete rest.linkedPorts;
          if (Object.keys(rest).length > 1) nextComps.push(rest);
        }
      } else {
        nextComps.push(comp);
      }
    }
    ent.rawComponents = nextComps.length > 0 ? nextComps : undefined;
  }

  return created;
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
      dec: { ...d.dec, angle: (((d.dec.angle + 90) % 360) + 360) % 360 },
    })),
    entities: prev.entities.map((e) => {
      const ep = entityProtoMap.get(e.ent.protoId);
      const rotatable = !ep?.noRot;
      return {
        dx: e.dy,
        dy: W - 1 - e.dx,
        ...(e.sourceUid !== undefined ? { sourceUid: e.sourceUid } : {}),
        ent: {
          ...e.ent,
          rotation: rotatable ? (e.ent.rotation + 1) % 4 : 0,
          ...(rotatable ? { rawRotRad: undefined } : {}),
        },
      };
    }),
  };
}
