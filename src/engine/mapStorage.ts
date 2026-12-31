import type { PlacedDecal, PlacedEntity, PlacedTile, PreservedChildEntity, SerializedGridData } from '../types/ss14.ts';

export const FAVS_STORAGE_KEY = 'ss14-mapper-favs-v1';
export const LEGACY_MAP_STORAGE_KEY = 'ss14-mapper-map-v1';

const IDB_NAME = 'ss14-mapper-db';
const IDB_VERSION = 1;
const IDB_STORE = 'maps';
const IDB_AUTOSAVE_KEY = 'autosave';

export interface SavedGridV2 {
  uid: number;
  name: string;
  offsetX: number;
  offsetY: number;
  isShuttle: boolean;
  hasAtmos: boolean;
  visible: boolean;
  tiles: Array<[string, PlacedTile]>;
  decals: PlacedDecal[];
  entities: PlacedEntity[];
  origUid?: number;
  extraComponents?: Record<string, any>[];
  rawAtmos?: Record<string, any>;
  childEntities?: PreservedChildEntity[];
}

export interface SavedMapV2 {
  v: 2;
  activeGridUid: number;
  grids: SavedGridV2[];
  nextUid: number;
  nextDecalUid: number;
  mapExtraComponents?: Record<string, any>[];
}

export interface RestoredMapState {
  activeGridUid: number;
  grids: SerializedGridData[];
  nextUid: number;
  nextDecalUid: number;
  mapExtraComponents?: Record<string, any>[];
}

export interface MapSaveResult {
  ok: boolean;
  backend: 'indexeddb' | 'localstorage';
  error?: string;
}

export function loadFavs(): { entities: string[]; tiles: string[]; decals: string[] } {
  try {
    const raw = localStorage.getItem(FAVS_STORAGE_KEY);
    if (!raw) return { entities: [], tiles: [], decals: [] };
    const parsed = JSON.parse(raw);
    return {
      entities: Array.isArray(parsed?.entities) ? parsed.entities.map(String) : [],
      tiles: Array.isArray(parsed?.tiles) ? parsed.tiles.map(String) : [],
      decals: Array.isArray(parsed?.decals) ? parsed.decals.map(String) : [],
    };
  } catch {
    return { entities: [], tiles: [], decals: [] };
  }
}

export function saveFavs(favs: { entities: string[]; tiles: string[]; decals: string[] }): void {
  try {
    localStorage.setItem(FAVS_STORAGE_KEY, JSON.stringify(favs));
  } catch {
    // ignore favorites quota error
  }
}

export function serializeSavedMap(
  activeGridUid: number,
  grids: SerializedGridData[],
  nextUid: number,
  nextDecalUid: number,
  mapExtraComponents?: Record<string, any>[]
): SavedMapV2 {
  const saved: SavedMapV2 = {
    v: 2,
    activeGridUid,
    grids: grids.map((g) => {
      const entry: SavedGridV2 = {
        uid: g.uid,
        name: g.name,
        offsetX: g.offsetX,
        offsetY: g.offsetY,
        isShuttle: g.isShuttle,
        hasAtmos: g.hasAtmos,
        visible: g.visible,
        tiles: Array.from(g.tiles.entries()),
        decals: g.decals,
        entities: g.entities,
      };
      if (g.origUid !== undefined) entry.origUid = g.origUid;
      if (g.extraComponents && g.extraComponents.length > 0) entry.extraComponents = g.extraComponents;
      if (g.rawAtmos) entry.rawAtmos = g.rawAtmos;
      if (g.childEntities && g.childEntities.length > 0) entry.childEntities = g.childEntities;
      return entry;
    }),
    nextUid,
    nextDecalUid,
  };
  if (mapExtraComponents && mapExtraComponents.length > 0) {
    saved.mapExtraComponents = mapExtraComponents;
  }
  return saved;
}

export function deserializeSavedMap(saved: unknown): RestoredMapState | null {
  if (!saved || typeof saved !== 'object') return null;
  const obj = saved as Record<string, any>;

  if (obj.v === 2 && Array.isArray(obj.grids) && obj.grids.length > 0) {
    const grids: SerializedGridData[] = obj.grids.map((g: any) => {
      const grid: SerializedGridData = {
        uid: Number(g.uid) || 2,
        name: typeof g.name === 'string' ? g.name : 'grid',
        offsetX: Number(g.offsetX) || 0,
        offsetY: Number(g.offsetY) || 0,
        isShuttle: Boolean(g.isShuttle),
        hasAtmos: g.hasAtmos !== false,
        visible: g.visible !== false,
        tiles: new Map(Array.isArray(g.tiles) ? g.tiles : []),
        decals: Array.isArray(g.decals) ? g.decals : [],
        entities: Array.isArray(g.entities) ? g.entities : [],
      };
      if (typeof g.origUid === 'number' && Number.isFinite(g.origUid)) grid.origUid = g.origUid;
      if (Array.isArray(g.extraComponents) && g.extraComponents.length > 0) grid.extraComponents = g.extraComponents;
      if (g.rawAtmos && typeof g.rawAtmos === 'object') grid.rawAtmos = g.rawAtmos;
      if (Array.isArray(g.childEntities) && g.childEntities.length > 0) grid.childEntities = g.childEntities;
      return grid;
    });
    const active = grids.find((g) => g.uid === Number(obj.activeGridUid)) ?? grids[0];
    return {
      activeGridUid: active.uid,
      grids,
      nextUid: Number(obj.nextUid) || active.entities.length + 1,
      nextDecalUid: Number(obj.nextDecalUid) || active.decals.length + 1,
      ...(Array.isArray(obj.mapExtraComponents) && obj.mapExtraComponents.length > 0
        ? { mapExtraComponents: obj.mapExtraComponents }
        : {}),
    };
  }

  // Legacy v1 single-grid format
  if (obj.v === 1 && Array.isArray(obj.tiles)) {
    const tiles = new Map<string, PlacedTile>(obj.tiles);
    const decals: PlacedDecal[] = Array.isArray(obj.decals) ? obj.decals : [];
    const entities: PlacedEntity[] = Array.isArray(obj.entities) ? obj.entities : [];
    const grid: SerializedGridData = {
      uid: 2,
      name: 'grid',
      offsetX: 0,
      offsetY: 0,
      isShuttle: false,
      hasAtmos: true,
      visible: true,
      tiles,
      decals,
      entities,
    };
    return {
      activeGridUid: grid.uid,
      grids: [grid],
      nextUid: Number(obj.nextUid) || entities.length + 1,
      nextDecalUid: Number(obj.nextDecalUid) || decals.length + 1,
    };
  }

  return null;
}

function openMapDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGet(db: IDBDatabase, key: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const store = tx.objectStore(IDB_STORE);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
  });
}

function idbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const req = store.put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? req.error ?? new Error('IndexedDB write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function idbDelete(db: IDBDatabase, key: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    store.delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
  });
}

export async function loadSavedMapFromStorage(): Promise<RestoredMapState | null> {
  // 1. Prefer IndexedDB (no ~5MB localStorage ceiling)
  const db = await openMapDb();
  if (db) {
    try {
      const fromIdb = await idbGet(db, IDB_AUTOSAVE_KEY);
      const parsed = deserializeSavedMap(fromIdb);
      if (parsed) return parsed;
    } catch {
      // fall through to legacy localStorage check
    } finally {
      db.close();
    }
  }

  // 2. Fallback / one-time migration from legacy localStorage key
  try {
    const raw = localStorage.getItem(LEGACY_MAP_STORAGE_KEY);
    if (!raw) return null;
    const restored = deserializeSavedMap(JSON.parse(raw));
    if (restored) {
      const migrateDb = await openMapDb();
      if (migrateDb) {
        try {
          await idbPut(
            migrateDb,
            IDB_AUTOSAVE_KEY,
            serializeSavedMap(
              restored.activeGridUid,
              restored.grids,
              restored.nextUid,
              restored.nextDecalUid,
              restored.mapExtraComponents
            )
          );
          localStorage.removeItem(LEGACY_MAP_STORAGE_KEY);
        } catch {
          // keep legacy localStorage copy if migration fails
        } finally {
          migrateDb.close();
        }
      }
    }
    return restored;
  } catch {
    return null;
  }
}

export async function saveMapToStorage(payload: SavedMapV2): Promise<MapSaveResult> {
  const db = await openMapDb();
  if (db) {
    try {
      await idbPut(db, IDB_AUTOSAVE_KEY, payload);
      try {
        localStorage.removeItem(LEGACY_MAP_STORAGE_KEY);
      } catch {
        // ignore
      }
      return { ok: true, backend: 'indexeddb' };
    } catch (err: any) {
      return { ok: false, backend: 'indexeddb', error: String(err?.message ?? err) };
    } finally {
      db.close();
    }
  }

  // Fallback for environments without IndexedDB
  try {
    localStorage.setItem(LEGACY_MAP_STORAGE_KEY, JSON.stringify(payload));
    return { ok: true, backend: 'localstorage' };
  } catch (err: any) {
    return { ok: false, backend: 'localstorage', error: String(err?.message ?? err) };
  }
}

export async function clearSavedMapFromStorage(): Promise<void> {
  try {
    localStorage.removeItem(LEGACY_MAP_STORAGE_KEY);
  } catch {
    // ignore
  }
  const db = await openMapDb();
  if (!db) return;
  try {
    await idbDelete(db, IDB_AUTOSAVE_KEY);
  } catch {
    // ignore
  } finally {
    db.close();
  }
}
