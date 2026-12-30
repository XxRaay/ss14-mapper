import type { PlacedDecal, PlacedEntity, PlacedTile, SerializedGridData } from '../types/ss14.ts';

export const MAX_HISTORY_LENGTH = 200;

export type HistoryEntry =
  | { kind: 'tile'; key: string; prev: PlacedTile | undefined; next: PlacedTile | undefined }
  | { kind: 'entity-add'; ent: PlacedEntity }
  | { kind: 'entity-remove'; ent: PlacedEntity }
  | { kind: 'entity-replace'; uid: number; prev: PlacedEntity; next: PlacedEntity }
  | {
      kind: 'entity-update';
      uid: number;
      prevProtoId: string;
      prevRot: number;
      prevColor?: string;
      nextProtoId: string;
      nextRot: number;
      nextColor?: string;
    }
  | { kind: 'decal-add'; dec: PlacedDecal }
  | { kind: 'decal-remove'; dec: PlacedDecal }
  | { kind: 'decal-update'; uid: number; prev: PlacedDecal; next: PlacedDecal }
  | {
      kind: 'grid-snapshot';
      prevGrids: SerializedGridData[];
      prevActiveUid: number;
      nextGrids: SerializedGridData[];
      nextActiveUid: number;
    }
  | { kind: 'batch'; ops: HistoryEntry[] };

export function pushHistoryEntry(stack: HistoryEntry[], entry: HistoryEntry, maxLength = MAX_HISTORY_LENGTH): void {
  stack.push(entry);
  if (stack.length > maxLength) stack.shift();
}

export function cloneGridsForSnapshot(grids: SerializedGridData[]): SerializedGridData[] {
  return grids.map((g) => ({
    ...g,
    tiles: new Map(g.tiles),
    decals: g.decals.map((d) => ({ ...d })),
    entities: g.entities.map((e) => ({
      ...e,
      rawComponents: e.rawComponents ? JSON.parse(JSON.stringify(e.rawComponents)) : undefined,
      missingComponents: e.missingComponents ? [...e.missingComponents] : undefined,
    })),
  }));
}
