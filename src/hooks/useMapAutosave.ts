import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { SerializedGridData } from '../types/ss14.ts';
import {
  clearSavedMapFromStorage,
  loadSavedMapFromStorage,
  saveMapToStorage,
  serializeSavedMap,
  type RestoredMapState,
} from '../engine/mapStorage.ts';

interface UseMapAutosaveArgs {
  gridsListRef: MutableRefObject<SerializedGridData[]>;
  activeGridUidRef: MutableRefObject<number>;
  nextUidRef: MutableRefObject<number>;
  nextDecalUidRef: MutableRefObject<number>;
  mapExtraComponentsRef?: MutableRefObject<Record<string, any>[] | undefined>;
  flushActiveGridToList: () => void;
  mapRestoredRef: MutableRefObject<boolean>;
}

export function useMapAutosave({
  gridsListRef,
  activeGridUidRef,
  nextUidRef,
  nextDecalUidRef,
  mapExtraComponentsRef,
  flushActiveGridToList,
  mapRestoredRef,
}: UseMapAutosaveArgs) {
  const saveTimerRef = useRef<number | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, []);

  const scheduleSaveMap = useCallback(() => {
    if (!mapRestoredRef.current) return;
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    const runSave = () => {
      saveTimerRef.current = null;
      flushActiveGridToList();
      const payload = serializeSavedMap(
        activeGridUidRef.current,
        gridsListRef.current,
        nextUidRef.current,
        nextDecalUidRef.current,
        mapExtraComponentsRef?.current
      );
      void saveMapToStorage(payload).then((res) => {
        if (res.ok) {
          setSavedNotice(true);
          setSaveError(null);
        } else {
          setSavedNotice(false);
          setSaveError(res.error || 'Storage write failed');
        }
      });
    };
    saveTimerRef.current = window.setTimeout(() => {
      const ric = (window as any).requestIdleCallback;
      if (typeof ric === 'function') ric(runSave, { timeout: 1500 });
      else runSave();
    }, 1200);
  }, [mapRestoredRef, flushActiveGridToList, activeGridUidRef, gridsListRef, nextUidRef, nextDecalUidRef, mapExtraComponentsRef]);

  const restoreSavedMap = useCallback(async (): Promise<RestoredMapState | null> => {
    return loadSavedMapFromStorage();
  }, []);

  const clearSavedMap = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setSavedNotice(false);
    setSaveError(null);
    void clearSavedMapFromStorage();
  }, []);

  return {
    savedNotice,
    setSavedNotice,
    saveError,
    setSaveError,
    scheduleSaveMap,
    restoreSavedMap,
    clearSavedMap,
  };
}
