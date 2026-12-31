import { useCallback, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { PlacedDecal, PlacedEntity, PlacedTile, SerializedGridData } from '../types/ss14.ts';
import { cloneGridsForSnapshot, pushHistoryEntry, type HistoryEntry } from '../engine/history.ts';

interface UseMapHistoryArgs {
  tilesRef: MutableRefObject<Map<string, PlacedTile>>;
  decalsRef: MutableRefObject<PlacedDecal[]>;
  entitiesRef: MutableRefObject<PlacedEntity[]>;
  indexEntityIntoTile: (ent: PlacedEntity) => void;
  unindexEntityFromTile: (ent: PlacedEntity) => void;
  applyGridsStateRef: MutableRefObject<(restored: SerializedGridData[], targetUid: number) => void>;
  syncCountsAndHistoryRef: MutableRefObject<() => void>;
  scheduleRender: () => void;
}

export function useMapHistory({
  tilesRef,
  decalsRef,
  entitiesRef,
  indexEntityIntoTile,
  unindexEntityFromTile,
  applyGridsStateRef,
  syncCountsAndHistoryRef,
  scheduleRender,
}: UseMapHistoryArgs) {
  const undoStackRef = useRef<HistoryEntry[]>([]);
  const redoStackRef = useRef<HistoryEntry[]>([]);
  const activeStrokeOpsRef = useRef<HistoryEntry[] | null>(null);
  const [historySizes, setHistorySizes] = useState({ undo: 0, redo: 0 });

  const recordOp = useCallback((op: HistoryEntry) => {
    if (activeStrokeOpsRef.current) {
      activeStrokeOpsRef.current.push(op);
    } else {
      pushHistoryEntry(undoStackRef.current, op);
      redoStackRef.current = [];
    }
  }, []);

  const commitStroke = useCallback(() => {
    const ops = activeStrokeOpsRef.current;
    activeStrokeOpsRef.current = null;
    if (ops && ops.length > 0) {
      pushHistoryEntry(undoStackRef.current, ops.length === 1 ? ops[0] : { kind: 'batch', ops });
      redoStackRef.current = [];
      syncCountsAndHistoryRef.current();
    }
  }, [syncCountsAndHistoryRef]);

  const applySingleOp = useCallback(
    (op: HistoryEntry, direction: 'undo' | 'redo') => {
      if (op.kind === 'tile') {
        const target = direction === 'undo' ? op.prev : op.next;
        if (target) tilesRef.current.set(op.key, target);
        else tilesRef.current.delete(op.key);
      } else if (op.kind === 'entity-add') {
        if (direction === 'undo') {
          const idx = entitiesRef.current.findIndex((e) => e.uid === op.ent.uid);
          if (idx >= 0) {
            const [rem] = entitiesRef.current.splice(idx, 1);
            unindexEntityFromTile(rem);
          }
        } else if (!entitiesRef.current.some((e) => e.uid === op.ent.uid)) {
          entitiesRef.current.push(op.ent);
          indexEntityIntoTile(op.ent);
        }
      } else if (op.kind === 'entity-remove') {
        if (direction === 'undo') {
          if (!entitiesRef.current.some((e) => e.uid === op.ent.uid)) {
            entitiesRef.current.push(op.ent);
            indexEntityIntoTile(op.ent);
          }
        } else {
          const idx = entitiesRef.current.findIndex((e) => e.uid === op.ent.uid);
          if (idx >= 0) {
            const [rem] = entitiesRef.current.splice(idx, 1);
            unindexEntityFromTile(rem);
          }
        }
      } else if (op.kind === 'entity-replace') {
        const idx = entitiesRef.current.findIndex((e) => e.uid === op.uid);
        if (idx >= 0) {
          unindexEntityFromTile(entitiesRef.current[idx]);
          const target = direction === 'undo' ? op.prev : op.next;
          const cloned: PlacedEntity = {
            ...target,
            rawComponents: target.rawComponents ? JSON.parse(JSON.stringify(target.rawComponents)) : undefined,
            missingComponents: target.missingComponents ? [...target.missingComponents] : undefined,
          };
          entitiesRef.current[idx] = cloned;
          indexEntityIntoTile(cloned);
        }
      } else if (op.kind === 'entity-update') {
        const ent = entitiesRef.current.find((e) => e.uid === op.uid);
        if (ent) {
          ent.protoId = direction === 'undo' ? op.prevProtoId : op.nextProtoId;
          ent.rotation = direction === 'undo' ? op.prevRot : op.nextRot;
          ent.rawRotRad = direction === 'undo' ? op.prevRawRotRad : op.nextRawRotRad;
          if ('prevColor' in op || 'nextColor' in op) {
            ent.color = direction === 'undo' ? op.prevColor : op.nextColor;
          }
        }
      } else if (op.kind === 'decal-update') {
        const idx = decalsRef.current.findIndex((d) => d.uid === op.uid);
        if (idx >= 0) {
          decalsRef.current[idx] = direction === 'undo' ? { ...op.prev } : { ...op.next };
        }
      } else if (op.kind === 'decal-add') {
        if (direction === 'undo') {
          const idx = decalsRef.current.findIndex((d) => d.uid === op.dec.uid);
          if (idx >= 0) decalsRef.current.splice(idx, 1);
        } else if (!decalsRef.current.some((d) => d.uid === op.dec.uid)) {
          decalsRef.current.push(op.dec);
        }
      } else if (op.kind === 'decal-remove') {
        if (direction === 'undo') {
          if (!decalsRef.current.some((d) => d.uid === op.dec.uid)) decalsRef.current.push(op.dec);
        } else {
          const idx = decalsRef.current.findIndex((d) => d.uid === op.dec.uid);
          if (idx >= 0) decalsRef.current.splice(idx, 1);
        }
      } else if (op.kind === 'grid-snapshot') {
        const snap = direction === 'undo' ? op.prevGrids : op.nextGrids;
        const targetUid = direction === 'undo' ? op.prevActiveUid : op.nextActiveUid;
        applyGridsStateRef.current(cloneGridsForSnapshot(snap), targetUid);
      } else if (op.kind === 'batch') {
        if (direction === 'undo') {
          for (let i = op.ops.length - 1; i >= 0; i--) applySingleOp(op.ops[i], 'undo');
        } else {
          for (let i = 0; i < op.ops.length; i++) applySingleOp(op.ops[i], 'redo');
        }
      }
    },
    [tilesRef, decalsRef, entitiesRef, indexEntityIntoTile, unindexEntityFromTile, applyGridsStateRef]
  );

  const handleUndo = useCallback(() => {
    const op = undoStackRef.current.pop();
    if (!op) return;
    applySingleOp(op, 'undo');
    redoStackRef.current.push(op);
    syncCountsAndHistoryRef.current();
    scheduleRender();
  }, [applySingleOp, syncCountsAndHistoryRef, scheduleRender]);

  const handleRedo = useCallback(() => {
    const op = redoStackRef.current.pop();
    if (!op) return;
    applySingleOp(op, 'redo');
    undoStackRef.current.push(op);
    syncCountsAndHistoryRef.current();
    scheduleRender();
  }, [applySingleOp, syncCountsAndHistoryRef, scheduleRender]);

  const resetHistory = useCallback(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    activeStrokeOpsRef.current = null;
    setHistorySizes({ undo: 0, redo: 0 });
  }, []);

  return {
    undoStackRef,
    redoStackRef,
    activeStrokeOpsRef,
    historySizes,
    setHistorySizes,
    recordOp,
    commitStroke,
    handleUndo,
    handleRedo,
    resetHistory,
  };
}
