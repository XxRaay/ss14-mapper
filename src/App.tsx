import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Blocks,
  Bug,
  Camera,
  Eye,
  FileCode2,
  Grid3x3,
  Layers,
  Link2,
  Pipette,
  Redo2,
  RefreshCw,
  RotateCw,
  Settings,
  ShieldCheck,
  Stamp,
  Sun,
  Trash2,
  Undo2,
  Wrench,
} from 'lucide-react';
import type {
  ActiveTool,
  ClipboardData,
  CopiedComponentData,
  DecalProto,
  EntityProto,
  LayerVisibility,
  MapGridMeta,
  NoiseDecalItem,
  NoiseTileItem,
  PlacedDecal,
  PlacedEntity,
  PlacedTile,
  PlacementModeOption,
  SerializedGridData,
  SS14IndexPayload,
  TileProto,
  ToolPanelTab,
} from './types/ss14.ts';
import { SS14ParallaxRenderer } from './engine/parallax.ts';
import { getNeighborPipesMask, isBasicGasPipeId, maskToGasPipeShape } from './engine/pipes.ts';
import { coordHashRng, getShapeCells, pickWeighted, type ShapeKind } from './engine/shapes.ts';
import { computeTileFloodFill } from './engine/floodfill.ts';
import {
  hashTileVariant,
  renderMapperCanvas,
  tileKey,
  type CameraState,
  type HoverState,
} from './engine/renderer.ts';
import { spriteCache } from './engine/sprites.ts';
import { EntitySpawnWindow } from './components/EntitySpawnWindow.tsx';
import { TileSpawnWindow } from './components/TileSpawnWindow.tsx';
import { DecalSpawnWindow } from './components/DecalSpawnWindow.tsx';
import { ToolsWindow, type CompApplyMask } from './components/ToolsWindow.tsx';
import { MapIOModal } from './components/MapIOModal.tsx';
import { RenderMapModal } from './components/RenderMapModal.tsx';
import { DeviceLinkModal } from './components/DeviceLinkModal.tsx';
import { AccessConfiguratorModal } from './components/AccessConfiguratorModal.tsx';
import { ViewVariablesWindow, type VvTarget } from './components/ViewVariablesWindow.tsx';
import {
  entityHasAccessReader,
  resetEntityAccessOverride,
  setEntityAccessGroups,
} from './engine/access.ts';
import { SetupModal } from './components/SetupModal.tsx';
import type { VvComponentCatalogItem } from './engine/vv.ts';
import { getMessages, localeToUiLang, type UiLang } from './i18n.ts';
import type { ImportResult } from './engine/ss14MapIO.ts';
import { applyWorldTileBatch, applyWorldTileOp, gridBaseX, gridBaseY, splitSingleGridKeepingLargest } from './engine/gridOps.ts';
import {
  applyDefaultLinks,
  clearEntityLinks,
  ensureSinkComponent,
  toggleEntityLink,
} from './engine/deviceLink.ts';
import {
  collectPresetCellSet,
  computeAutoDecalRegion,
  computeAutoWearPlacements,
  computeSmartBrushDelta,
  computeTrimPlacementsForCells,
  getAutoTrimPreset,
  getPresetDecalIds,
  type AutoTrimBoundary,
  type AutoTrimMode,
  type AutoWearStyle,
} from './engine/autoDecal.ts';
import { DecalIcon, EntityIcon, TileIcon } from './components/SpritePreview.tsx';
import { cloneGridsForSnapshot, pushHistoryEntry, type HistoryEntry } from './engine/history.ts';
import { buildClipboardFromSelection, rotateClipboardData } from './engine/clipboardOps.ts';
import { loadFavs, saveFavs } from './engine/mapStorage.ts';
import { useMapAutosave } from './hooks/useMapAutosave.ts';
import { useMapHistory } from './hooks/useMapHistory.ts';

const DEFAULT_LAYERS: LayerVisibility = {
  tiles: true,
  decals: true,
  walls: true,
  windows: true,
  doors: true,
  power: true,
  pipes: true,
  furniture: true,
  other: true,
  airtightOverlay: false,
  lightingEnabled: false,
  ambientDarkness: 0.72,
  atmosOverlay: false,
};

function Ss14LogoMark() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="w-5 h-5 shrink-0" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="3" stroke="currentColor" strokeWidth="1.75" />
      <path d="M12 3v18M3 12h18" stroke="#a88b5e" strokeWidth="1.35" strokeOpacity="0.85" />
      <rect x="9" y="9" width="6" height="6" rx="1" fill="#e6b812" />
    </svg>
  );
}

export default function App() {
  const [index, setIndex] = useState<SS14IndexPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [ss14Config, setSs14Config] = useState<{ ss14Root: string; locale: string; availableLocales: string[] }>({
    ss14Root: '',
    locale: 'en-US',
    availableLocales: [],
  });
  const [uiLang, setUiLang] = useState<UiLang>(() => {
    try {
      const saved = localStorage.getItem('ss14-mapper-ui-lang');
      if (saved === 'ru' || saved === 'en') return saved;
    } catch {
      // ignore
    }
    return typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en';
  });
  useEffect(() => {
    try {
      localStorage.setItem('ss14-mapper-ui-lang', uiLang);
    } catch {
      // ignore
    }
    document.documentElement.lang = uiLang;
    document.title = uiLang === 'ru' ? 'SS14 Маппер' : 'SS14 Mapper';
  }, [uiLang]);
  const t = getMessages(uiLang);

  // Floating windows (F5 / F6 / F8 / F9)
  const [showF5, setShowF5] = useState(true);
  const [showF6, setShowF6] = useState(false);
  const [showF8, setShowF8] = useState(false);
  const [showF9, setShowF9] = useState(false);
  const [f5Z, setF5Z] = useState(30);
  const [f6Z, setF6Z] = useState(29);
  const [f8Z, setF8Z] = useState(28);
  const [f9Z, setF9Z] = useState(27);
  const nextZRef = useRef(31);

  // Favorites (persisted in localStorage)
  const [favEntities, setFavEntities] = useState<Set<string>>(() => new Set(loadFavs().entities));
  const [favTiles, setFavTiles] = useState<Set<string>>(() => new Set(loadFavs().tiles));
  const [favDecals, setFavDecals] = useState<Set<string>>(() => new Set(loadFavs().decals));

  useEffect(() => {
    saveFavs({
      entities: Array.from(favEntities),
      tiles: Array.from(favTiles),
      decals: Array.from(favDecals),
    });
  }, [favEntities, favTiles, favDecals]);

  // F9 Mapping Tools state
  const [toolsTab, setToolsTab] = useState<ToolPanelTab>('shapes');
  const [shapeKind, setShapeKind] = useState<ShapeKind>('rect-fill');
  const [shapeTarget, setShapeTarget] = useState<'tile' | 'entity' | 'decal'>('tile');
  const [tileNoiseItems, setTileNoiseItems] = useState<NoiseTileItem[]>([]);
  const [tileNoiseDensity, setTileNoiseDensity] = useState(100);
  const [tileNoiseSeed, setTileNoiseSeed] = useState(42);
  const [decalNoiseItems, setDecalNoiseItems] = useState<NoiseDecalItem[]>([]);
  const [decalNoiseDensity, setDecalNoiseDensity] = useState(35);
  const [decalNoiseSeed, setDecalNoiseSeed] = useState(108);
  const [decalNoiseRotMode, setDecalNoiseRotMode] = useState<'fixed' | 'cardinal' | 'free'>('cardinal');
  const [autoDecalMode, setAutoDecalMode] = useState<AutoTrimMode>('brush');
  const [autoDecalPresetId, setAutoDecalPresetId] = useState<string>('warn');
  const [autoDecalColor, setAutoDecalColor] = useState<string>('#EFB34196');
  const [autoDecalBoundary, setAutoDecalBoundary] = useState<AutoTrimBoundary>('walls');
  const [autoDecalWearStyle, setAutoDecalWearStyle] = useState<AutoWearStyle>('dirty');
  const [autoDecalWearDensity, setAutoDecalWearDensity] = useState<number>(45);
  const [autoDecalWearSeed, setAutoDecalWearSeed] = useState<number>(777);
  const [selectionRect, setSelectionRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardData | null>(null);
  const [copiedComp, setCopiedComp] = useState<CopiedComponentData | null>(null);
  const [compApplyMask, setCompApplyMask] = useState<CompApplyMask>({
    rotation: true,
    color: true,
    layerOrZ: true,
    cleanable: true,
  });
  const [layers, setLayers] = useState<LayerVisibility>(DEFAULT_LAYERS);
  const [activeParallaxId, setActiveParallaxId] = useState<string>(() => {
    try {
      return localStorage.getItem('ss14-mapper-parallax') || 'Default';
    } catch {
      return 'Default';
    }
  });
  const [clearConfirm, setClearConfirm] = useState(false);
  const [mapIOMode, setMapIOMode] = useState<'export' | 'import' | null>(null);
  const [showRenderModal, setShowRenderModal] = useState(false);
  const [linkSourceUid, setLinkSourceUid] = useState<number | null>(null);
  const linkSourceUidRef = useRef<number | null>(null);
  linkSourceUidRef.current = linkSourceUid;
  const [linkModalPair, setLinkModalPair] = useState<{ sourceUid: number; sinkUid: number } | null>(null);
  const [linkRev, setLinkRev] = useState(0);
  const [vvWindows, setVvWindows] = useState<Array<{ id: string; target: VvTarget; x: number; y: number; z: number }>>([]);
  const [vvCatalog, setVvCatalog] = useState<VvComponentCatalogItem[]>([]);
  const vvCatalogRequestedRef = useRef(false);
  const topZRef = useRef(60);
  const [accessTargetUid, setAccessTargetUid] = useState<number | null>(null);
  const [copiedAccess, setCopiedAccess] = useState<string[][] | null>(null);
  const mapRestoredRef = useRef(false);
  const restoreStartedRef = useRef(false);
  const mapExtraComponentsRef = useRef<Record<string, any>[] | undefined>(undefined);
  const worldVersionRef = useRef(1);

  // Multi-grid management (starts truly empty with 0 grids, matching SS14 empty map!)
  const gridsListRef = useRef<SerializedGridData[]>([]);
  const [activeGridUid, setActiveGridUid] = useState<number>(0);
  const activeGridUidRef = useRef<number>(0);
  activeGridUidRef.current = activeGridUid;
  const [gridsSummary, setGridsSummary] = useState<Array<MapGridMeta & { tileCount: number; decalCount: number; entityCount: number }>>([]);
  const [autoMergeOnBridge, setAutoMergeOnBridge] = useState(true);
  const autoMergeOnBridgeRef = useRef(true);
  autoMergeOnBridgeRef.current = autoMergeOnBridge;

  const shapeDragRef = useRef<{ x0: number; y0: number; x1: number; y1: number; kind: ShapeKind; target: 'tile' | 'entity' | 'decal' } | null>(null);
  const noiseDragRectRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const selectingRef = useRef(false);
  const selectionRectRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  // Active tool & selections
  const [activeTool, setActiveTool] = useState<ActiveTool>('none');
  const [selectedEntity, setSelectedEntity] = useState<EntityProto | null>(null);
  const [selectedTile, setSelectedTile] = useState<TileProto | null>(null);
  const [selectedDecal, setSelectedDecal] = useState<DecalProto | null>(null);
  const [decalColor, setDecalColor] = useState('#EFB34196'); // SS14 Engineering stripe default
  const [decalUseColor, setDecalUseColor] = useState(true);
  const [decalSnap, setDecalSnap] = useState(true);
  const [decalAngle, setDecalAngle] = useState(0);
  const [decalZIndex, setDecalZIndex] = useState(0);
  const [decalCleanable, setDecalCleanable] = useState(false);
  const [replaceMode, setReplaceMode] = useState(true);
  const [placementMode, setPlacementMode] = useState<PlacementModeOption>('Default');
  const [pipeColor, setPipeColor] = useState('#0055CC'); // SS14 SprayPainter distro default
  const [pipeLayer, setPipeLayer] = useState<0 | 1 | 2>(0);
  const [pipeAutoShape, setPipeAutoShape] = useState(true);
  const [rotation, setRotation] = useState(0); // 0=South, 1=West, 2=North, 3=East
  const [tileBrushSize, setTileBrushSize] = useState(1);
  const [showGrid, setShowGrid] = useState(true);
  const [showSubfloor, setShowSubfloor] = useState(false);

  // HUD readouts
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [zoomPercent, setZoomPercent] = useState(150);
  const [counts, setCounts] = useState({ tiles: 0, decals: 0, entities: 0 });

  // World state in refs for zero-lag 60fps canvas rendering
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const camRef = useRef<CameraState>({ x: 0, y: 0, zoom: 1.5 });
  const parallaxRef = useRef(new SS14ParallaxRenderer());
  const tilesRef = useRef<Map<string, PlacedTile>>(new Map());
  const decalsRef = useRef<PlacedDecal[]>([]);
  const entitiesRef = useRef<PlacedEntity[]>([]);
  const entityByTileRef = useRef<Map<string, PlacedEntity[]>>(new Map());
  const nextUidRef = useRef(1);
  const nextDecalUidRef = useRef(1);
  const hoverRef = useRef<HoverState>({
    worldX: 0,
    worldY: 0,
    tileX: 0,
    tileY: 0,
    placeX: 0,
    placeY: 0,
    inside: false,
  });
  const hoveredEntityUidRef = useRef<number | null>(null);
  const hoveredDecalUidRef = useRef<number | null>(null);

  const applyGridsStateRef = useRef<(restored: SerializedGridData[], targetUid: number) => void>(() => {});
  const syncCountsAndHistoryRef = useRef<() => void>(() => {});
  const scheduleRenderRef = useRef<() => void>(() => {});
  const spaceDownRef = useRef(false);
  const keysDownRef = useRef<Set<string>>(new Set());
  const pointerStateRef = useRef<{
    panning: boolean;
    painting: boolean;
    erasing: boolean;
    lastX: number;
    lastY: number;
    lastTileKey: string;
  }>({
    panning: false,
    painting: false,
    erasing: false,
    lastX: 0,
    lastY: 0,
    lastTileKey: '',
  });
  const rafRef = useRef<number | null>(null);

  // Lookup maps
  const tileProtoMap = useMemo(() => {
    const m = new Map<string, TileProto>();
    if (index) {
      for (const t of index.tiles) m.set(t.id, t);
    }
    return m;
  }, [index]);

  const entityProtoMap = useMemo(() => {
    const m = new Map<string, EntityProto>();
    if (index) {
      for (const e of index.entities) m.set(e.id, e);
    }
    return m;
  }, [index]);

  const decalProtoMap = useMemo(() => {
    const m = new Map<string, DecalProto>();
    if (index) {
      for (const d of index.decals) m.set(d.id, d);
    }
    return m;
  }, [index]);

  // Keep latest state accessible in RAF / pointer handlers
  const stateRef = useRef({
    activeTool,
    selectedEntity,
    selectedTile,
    selectedDecal,
    decalColor,
    decalUseColor,
    decalSnap,
    decalAngle,
    decalZIndex,
    decalCleanable,
    replaceMode,
    placementMode,
    pipeColor,
    pipeLayer,
    pipeAutoShape,
    rotation,
    tileBrushSize,
    showGrid,
    showSubfloor,
    tileProtoMap,
    entityProtoMap,
    decalProtoMap,
    shapeKind,
    shapeTarget,
    tileNoiseItems,
    tileNoiseDensity,
    tileNoiseSeed,
    decalNoiseItems,
    decalNoiseDensity,
    decalNoiseSeed,
    decalNoiseRotMode,
    autoDecalMode,
    autoDecalPresetId,
    autoDecalColor,
    autoDecalBoundary,
    autoDecalWearStyle,
    autoDecalWearDensity,
    autoDecalWearSeed,
    clipboard,
    copiedComp,
    compApplyMask,
    layers,
  });
  stateRef.current = {
    activeTool,
    selectedEntity,
    selectedTile,
    selectedDecal,
    decalColor,
    decalUseColor,
    decalSnap,
    decalAngle,
    decalZIndex,
    decalCleanable,
    replaceMode,
    placementMode,
    pipeColor,
    pipeLayer,
    pipeAutoShape,
    rotation,
    tileBrushSize,
    showGrid,
    showSubfloor,
    tileProtoMap,
    entityProtoMap,
    decalProtoMap,
    shapeKind,
    shapeTarget,
    tileNoiseItems,
    tileNoiseDensity,
    tileNoiseSeed,
    decalNoiseItems,
    decalNoiseDensity,
    decalNoiseSeed,
    decalNoiseRotMode,
    autoDecalMode,
    autoDecalPresetId,
    autoDecalColor,
    autoDecalBoundary,
    autoDecalWearStyle,
    autoDecalWearDensity,
    autoDecalWearSeed,
    clipboard,
    copiedComp,
    compApplyMask,
    layers,
  };

  // Spatial bucket helpers
  const indexEntityIntoTile = useCallback((ent: PlacedEntity) => {
    const k = tileKey(Math.round(ent.x), Math.round(ent.y));
    let list = entityByTileRef.current.get(k);
    if (!list) {
      list = [];
      entityByTileRef.current.set(k, list);
    }
    list.push(ent);
  }, []);

  const unindexEntityFromTile = useCallback((ent: PlacedEntity) => {
    const k = tileKey(Math.round(ent.x), Math.round(ent.y));
    const list = entityByTileRef.current.get(k);
    if (!list) return;
    const idx = list.findIndex((x) => x.uid === ent.uid);
    if (idx >= 0) list.splice(idx, 1);
    if (list.length === 0) entityByTileRef.current.delete(k);
  }, []);

  const flushActiveGridToList = useCallback(() => {
    const active = gridsListRef.current.find((g) => g.uid === activeGridUidRef.current);
    if (active) {
      active.tiles = tilesRef.current;
      active.decals = decalsRef.current;
      active.entities = entitiesRef.current;
    }
  }, []);

  const refreshGridsSummary = useCallback(() => {
    flushActiveGridToList();
    setGridsSummary(
      gridsListRef.current.map((g) => ({
        uid: g.uid,
        name: g.name,
        offsetX: g.offsetX,
        offsetY: g.offsetY,
        isShuttle: g.isShuttle,
        hasAtmos: g.hasAtmos,
        visible: g.visible,
        tileCount: g.tiles.size,
        decalCount: g.decals.length,
        entityCount: g.entities.length,
      }))
    );
  }, [flushActiveGridToList]);

  const rebuildEntitySpatialIndex = useCallback(() => {
    entityByTileRef.current.clear();
    for (const ent of entitiesRef.current) {
      const k = tileKey(Math.round(ent.x), Math.round(ent.y));
      let list = entityByTileRef.current.get(k);
      if (!list) {
        list = [];
        entityByTileRef.current.set(k, list);
      }
      list.push(ent);
    }
  }, []);

  const {
    savedNotice,
    setSavedNotice,
    saveError,
    scheduleSaveMap,
    restoreSavedMap,
    clearSavedMap,
  } = useMapAutosave({
    gridsListRef,
    activeGridUidRef,
    nextUidRef,
    nextDecalUidRef,
    mapExtraComponentsRef,
    flushActiveGridToList,
    mapRestoredRef,
  });

  const scheduleRenderStable = useCallback(() => scheduleRenderRef.current(), []);
  const {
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
  } = useMapHistory({
    tilesRef,
    decalsRef,
    entitiesRef,
    indexEntityIntoTile,
    unindexEntityFromTile,
    applyGridsStateRef,
    syncCountsAndHistoryRef,
    scheduleRender: scheduleRenderStable,
  });

  const syncCountsAndHistory = useCallback(() => {
    worldVersionRef.current += 1;
    setCounts({
      tiles: tilesRef.current.size,
      decals: decalsRef.current.length,
      entities: entitiesRef.current.length,
    });
    setHistorySizes({ undo: undoStackRef.current.length, redo: redoStackRef.current.length });
    refreshGridsSummary();
    scheduleSaveMap();
  }, [refreshGridsSummary, scheduleSaveMap, setHistorySizes, undoStackRef, redoStackRef]);
  syncCountsAndHistoryRef.current = syncCountsAndHistory;

  const scheduleRender = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.clientWidth;
      const cssH = canvas.clientHeight;
      if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
        canvas.width = Math.floor(cssW * dpr);
        canvas.height = Math.floor(cssH * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      const s = stateRef.current;
      renderMapperCanvas(
        ctx,
        cssW,
        cssH,
        camRef.current,
        parallaxRef.current,
        tilesRef.current,
        s.tileProtoMap,
        decalsRef.current,
        s.decalProtoMap,
        entitiesRef.current,
        entityByTileRef.current,
        s.entityProtoMap,
        hoverRef.current,
        {
          showGrid: s.showGrid,
          showSubfloor: s.showSubfloor,
          activeTool: s.activeTool,
          selectedEntity: s.selectedEntity,
          selectedTile: s.selectedTile,
          selectedDecal: s.selectedDecal,
          decalColor: s.decalColor,
          decalUseColor: s.decalUseColor,
          decalAngle: s.decalAngle,
          decalSnap: s.decalSnap,
          rotation: s.rotation,
          pipeColor: s.pipeColor,
          tileBrushSize: s.tileBrushSize,
          hoveredEntityUid: hoveredEntityUidRef.current,
          hoveredDecalUid: hoveredDecalUidRef.current,
          selectionRect: selectionRectRef.current,
          shapeDrag: shapeDragRef.current,
          noiseDragRect: noiseDragRectRef.current,
          clipboard: s.clipboard,
          layers: s.layers,
          otherGrids: gridsListRef.current.filter((g) => g.uid !== activeGridUidRef.current),
          activeGridOffset: (() => {
            const ag = gridsListRef.current.find((g) => g.uid === activeGridUidRef.current);
            return ag ? { x: ag.offsetX, y: ag.offsetY } : { x: 0, y: 0 };
          })(),
          activeGridVisible: (() => {
            const ag = gridsListRef.current.find((g) => g.uid === activeGridUidRef.current);
            return ag ? ag.visible : true;
          })(),
          worldVersion: worldVersionRef.current,
          linkSourceUid: linkSourceUidRef.current,
          autoDecal: {
            presetId: s.autoDecalPresetId,
            color: s.autoDecalColor,
            boundary: s.autoDecalBoundary,
            wearStyle: s.autoDecalWearStyle,
            wearDensity: s.autoDecalWearDensity,
            wearSeed: s.autoDecalWearSeed,
          },
        }
      );
      ctx.restore();
    });
  }, []);
  scheduleRenderRef.current = scheduleRender;

  const handleClearMap = useCallback(() => {
    if (!clearConfirm) {
      setClearConfirm(true);
      window.setTimeout(() => setClearConfirm(false), 3000);
      return;
    }
    setClearConfirm(false);
    const prevActive = gridsListRef.current.find((g) => g.uid === activeGridUidRef.current);
    const prevOffX = prevActive?.offsetX ?? 0;
    const prevOffY = prevActive?.offsetY ?? 0;
    camRef.current.x += prevOffX;
    camRef.current.y += prevOffY;
    hoverRef.current.worldX += prevOffX;
    hoverRef.current.worldY += prevOffY;
    hoverRef.current.tileX = Math.floor(hoverRef.current.worldX + 0.5);
    hoverRef.current.tileY = Math.floor(hoverRef.current.worldY + 0.5);
    tilesRef.current = new Map();
    decalsRef.current = [];
    entitiesRef.current = [];
    entityByTileRef.current.clear();
    gridsListRef.current = [];
    mapExtraComponentsRef.current = undefined;
    setActiveGridUid(0);
    activeGridUidRef.current = 0;
    refreshGridsSummary();
    resetHistory();
    setSelectionRect(null);
    clearSavedMap();
    setCounts({ tiles: 0, decals: 0, entities: 0 });
    worldVersionRef.current += 1;
    scheduleRender();
  }, [clearConfirm, refreshGridsSummary, scheduleRender, resetHistory, clearSavedMap]);

  const handleSelectGrid = useCallback(
    (uid: number) => {
      if (uid === activeGridUidRef.current) return;
      flushActiveGridToList();
      const prev = gridsListRef.current.find((g) => g.uid === activeGridUidRef.current);
      const target = gridsListRef.current.find((g) => g.uid === uid);
      if (!target) return;
      const dx = (prev?.offsetX ?? 0) - target.offsetX;
      const dy = (prev?.offsetY ?? 0) - target.offsetY;
      camRef.current.x += dx;
      camRef.current.y += dy;
      hoverRef.current.worldX += dx;
      hoverRef.current.worldY += dy;
      hoverRef.current.tileX = Math.floor(hoverRef.current.worldX + 0.5);
      hoverRef.current.tileY = Math.floor(hoverRef.current.worldY + 0.5);
      activeGridUidRef.current = uid;
      setActiveGridUid(uid);
      tilesRef.current = target.tiles;
      decalsRef.current = target.decals;
      entitiesRef.current = target.entities;
      rebuildEntitySpatialIndex();
      undoStackRef.current = [];
      redoStackRef.current = [];
      setSelectionRect(null);
      setCounts({
        tiles: tilesRef.current.size,
        decals: decalsRef.current.length,
        entities: entitiesRef.current.length,
      });
      setHistorySizes({ undo: 0, redo: 0 });
      refreshGridsSummary();
      worldVersionRef.current += 1;
      scheduleRender();
    },
    [flushActiveGridToList, rebuildEntitySpatialIndex, refreshGridsSummary, scheduleRender]
  );

  const cloneGridsSnapshot = useCallback((): SerializedGridData[] => {
    flushActiveGridToList();
    return cloneGridsForSnapshot(gridsListRef.current);
  }, [flushActiveGridToList]);

  const applyGridsState = useCallback(
    (nextGrids: SerializedGridData[], nextActiveUid: number) => {
      const prevActive = gridsListRef.current.find((g) => g.uid === activeGridUidRef.current);
      const prevOffX = prevActive?.offsetX ?? 0;
      const prevOffY = prevActive?.offsetY ?? 0;
      gridsListRef.current = nextGrids;
      const nextActive = nextGrids.find((g) => g.uid === nextActiveUid) ?? nextGrids[0];
      if (!nextActive) {
        camRef.current.x += prevOffX;
        camRef.current.y += prevOffY;
        hoverRef.current.worldX += prevOffX;
        hoverRef.current.worldY += prevOffY;
        hoverRef.current.tileX = Math.floor(hoverRef.current.worldX + 0.5);
        hoverRef.current.tileY = Math.floor(hoverRef.current.worldY + 0.5);
        activeGridUidRef.current = 0;
        setActiveGridUid(0);
        tilesRef.current = new Map();
        decalsRef.current = [];
        entitiesRef.current = [];
        entityByTileRef.current.clear();
        worldVersionRef.current += 1;
        setCounts({ tiles: 0, decals: 0, entities: 0 });
        refreshGridsSummary();
        return;
      }
      const dx = prevOffX - nextActive.offsetX;
      const dy = prevOffY - nextActive.offsetY;
      if (Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9) {
        camRef.current.x += dx;
        camRef.current.y += dy;
        hoverRef.current.worldX += dx;
        hoverRef.current.worldY += dy;
        hoverRef.current.tileX = Math.floor(hoverRef.current.worldX + 0.5);
        hoverRef.current.tileY = Math.floor(hoverRef.current.worldY + 0.5);
      }
      activeGridUidRef.current = nextActive.uid;
      setActiveGridUid(nextActive.uid);
      tilesRef.current = nextActive.tiles;
      decalsRef.current = nextActive.decals;
      entitiesRef.current = nextActive.entities;
      rebuildEntitySpatialIndex();
      worldVersionRef.current += 1;
      setCounts({
        tiles: nextActive.tiles.size,
        decals: nextActive.decals.length,
        entities: nextActive.entities.length,
      });
      refreshGridsSummary();
    },
    [rebuildEntitySpatialIndex, refreshGridsSummary]
  );
  applyGridsStateRef.current = applyGridsState;

  const handleAddGrid = useCallback(() => {
    flushActiveGridToList();
    const maxUid = gridsListRef.current.reduce((m, g) => Math.max(m, g.uid), 1);
    const newUid = maxUid + 1;
    const newGrid: SerializedGridData = {
      uid: newUid,
      name: `grid-${newUid}`,
      offsetX: 0,
      offsetY: 0,
      isShuttle: false,
      hasAtmos: true,
      visible: true,
      tiles: new Map(),
      decals: [],
      entities: [],
    };
    gridsListRef.current.push(newGrid);
    handleSelectGrid(newUid);
    scheduleSaveMap();
  }, [flushActiveGridToList, handleSelectGrid, scheduleSaveMap]);

  const handleUpdateGrid = useCallback(
    (uid: number, patch: Partial<MapGridMeta>) => {
      const g = gridsListRef.current.find((x) => x.uid === uid);
      if (!g) return;
      Object.assign(g, patch);
      refreshGridsSummary();
      worldVersionRef.current += 1;
      scheduleSaveMap();
      scheduleRender();
    },
    [refreshGridsSummary, scheduleSaveMap, scheduleRender]
  );

  const handleDeleteGrid = useCallback(
    (uid: number) => {
      flushActiveGridToList();
      const prevOffX = gridsListRef.current.find((g) => g.uid === activeGridUidRef.current)?.offsetX ?? 0;
      const prevOffY = gridsListRef.current.find((g) => g.uid === activeGridUidRef.current)?.offsetY ?? 0;
      gridsListRef.current = gridsListRef.current.filter((g) => g.uid !== uid);
      if (gridsListRef.current.length === 0) {
        camRef.current.x += prevOffX;
        camRef.current.y += prevOffY;
        hoverRef.current.worldX += prevOffX;
        hoverRef.current.worldY += prevOffY;
        hoverRef.current.tileX = Math.floor(hoverRef.current.worldX + 0.5);
        hoverRef.current.tileY = Math.floor(hoverRef.current.worldY + 0.5);
        activeGridUidRef.current = 0;
        setActiveGridUid(0);
        tilesRef.current = new Map();
        decalsRef.current = [];
        entitiesRef.current = [];
        entityByTileRef.current.clear();
        setCounts({ tiles: 0, decals: 0, entities: 0 });
      } else if (activeGridUidRef.current === uid) {
        const next = gridsListRef.current[0];
        const dx = prevOffX - next.offsetX;
        const dy = prevOffY - next.offsetY;
        camRef.current.x += dx;
        camRef.current.y += dy;
        hoverRef.current.worldX += dx;
        hoverRef.current.worldY += dy;
        hoverRef.current.tileX = Math.floor(hoverRef.current.worldX + 0.5);
        hoverRef.current.tileY = Math.floor(hoverRef.current.worldY + 0.5);
        activeGridUidRef.current = next.uid;
        setActiveGridUid(next.uid);
        tilesRef.current = next.tiles;
        decalsRef.current = next.decals;
        entitiesRef.current = next.entities;
        rebuildEntitySpatialIndex();
        setCounts({ tiles: next.tiles.size, decals: next.decals.length, entities: next.entities.length });
      }
      refreshGridsSummary();
      worldVersionRef.current += 1;
      scheduleSaveMap();
      scheduleRender();
    },
    [flushActiveGridToList, rebuildEntitySpatialIndex, refreshGridsSummary, scheduleSaveMap, scheduleRender]
  );

  const ensureVvCatalog = useCallback(() => {
    if (vvCatalogRequestedRef.current) return;
    vvCatalogRequestedRef.current = true;
    fetch('/api/components')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.components)) setVvCatalog(data.components);
      })
      .catch(() => {
        vvCatalogRequestedRef.current = false;
      });
  }, []);

  const focusVvWindow = useCallback((id: string) => {
    const z = ++topZRef.current;
    setVvWindows((prev) => prev.map((w) => (w.id === id ? { ...w, z } : w)));
  }, []);

  const openVvWindow = useCallback((target: VvTarget) => {
    const id = `${target.kind}-${target.uid}`;
    const z = ++topZRef.current;
    setVvWindows((prev) => {
      const existing = prev.find((w) => w.id === id);
      if (existing) {
        return prev.map((w) => (w.id === id ? { ...w, z } : w));
      }
      const offset = (prev.length % 6) * 28;
      const x = Math.max(40, Math.min(window.innerWidth - 460, 140 + offset));
      const y = Math.max(54, Math.min(window.innerHeight - 360, 86 + offset));
      return [...prev, { id, target, x, y, z }];
    });
  }, []);

  const handleImportMapComplete = useCallback(
    (result: ImportResult) => {
      if (result.grids.length === 0) return;
      gridsListRef.current = result.grids;
      const first = result.grids[0];
      activeGridUidRef.current = first.uid;
      setActiveGridUid(first.uid);
      tilesRef.current = first.tiles;
      decalsRef.current = first.decals;
      entitiesRef.current = first.entities;
      rebuildEntitySpatialIndex();

      // Ensure unique next UIDs
      let maxE = 1;
      let maxD = 1;
      for (const g of result.grids) {
        for (const e of g.entities) if (e.uid >= maxE) maxE = e.uid + 1;
        for (const d of g.decals) if (d.uid >= maxD) maxD = d.uid + 1;
      }
      nextUidRef.current = maxE;
      nextDecalUidRef.current = maxD;

      undoStackRef.current = [];
      redoStackRef.current = [];
      setSelectionRect(null);

      // Center camera on first grid's bounds
      let sumX = 0;
      let sumY = 0;
      let cnt = 0;
      for (const k of first.tiles.keys()) {
        const [tx, ty] = k.split(',').map(Number);
        if (Number.isFinite(tx) && Number.isFinite(ty)) {
          sumX += tx;
          sumY += ty;
          cnt++;
        }
      }
      if (cnt === 0) {
        for (const e of first.entities) {
          sumX += e.x;
          sumY += e.y;
          cnt++;
        }
      }
      if (cnt > 0) {
        camRef.current.x = sumX / cnt;
        camRef.current.y = sumY / cnt;
      }

      setCounts({
        tiles: first.tiles.size,
        decals: first.decals.length,
        entities: first.entities.length,
      });
      setHistorySizes({ undo: 0, redo: 0 });
      refreshGridsSummary();

      mapExtraComponentsRef.current = result.category === 'Map' ? result.mapExtraComponents : undefined;
      if (result.category === 'Map') {
        const nextParallaxId = result.parallaxId || 'Default';
        setActiveParallaxId(nextParallaxId);
        try {
          localStorage.setItem('ss14-mapper-parallax', nextParallaxId);
        } catch {
          // ignore
        }
        const found = (index?.parallaxes ?? []).find((p) => p.id === nextParallaxId);
        if (found) {
          parallaxRef.current.setParallax(found.id, found.layers, true);
        }
      }

      worldVersionRef.current += 1;
      scheduleSaveMap();
      scheduleRender();
    },
    [index, rebuildEntitySpatialIndex, refreshGridsSummary, scheduleSaveMap, scheduleRender]
  );

  // Load SS14 index directly from backend plugin reading configured SS14 repository
  const loadIndex = useCallback(
    async (forceReload = false) => {
      try {
        if (forceReload) setReloading(true);
        else setLoading(true);
        setError(null);

        const cfgRes = await fetch('/api/config');
        if (cfgRes.ok) {
          const cfg = await cfgRes.json();
          setSs14Config({
            ss14Root: cfg.ss14Root || '',
            locale: cfg.locale || 'en-US',
            availableLocales: Array.isArray(cfg.availableLocales) ? cfg.availableLocales : [],
          });
          if (!cfg.configured) {
            setNeedsSetup(true);
            setLoading(false);
            setReloading(false);
            return;
          }
          setNeedsSetup(false);
          if (cfg.locale) {
            setUiLang((prev) => {
              const saved = localStorage.getItem('ss14-mapper-ui-lang');
              return saved === 'ru' || saved === 'en' ? prev : localeToUiLang(cfg.locale);
            });
          }
        }

        if (forceReload) {
          const r = await fetch('/api/reload');
          if (r.status === 412) {
            setNeedsSetup(true);
            return;
          }
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
        }
        const res = await fetch('/api/index');
        if (res.status === 412) {
          setNeedsSetup(true);
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = (await res.json()) as SS14IndexPayload;
        spriteCache.setAssetScope(`${payload.ss14Root}|${payload.locale}|${payload.loadedAt}`);
        const allP = payload.parallaxes ?? [];
        const savedId = (() => {
          try {
            return localStorage.getItem('ss14-mapper-parallax') || 'Default';
          } catch {
            return 'Default';
          }
        })();
        const chosen = allP.find((p) => p.id === savedId) ?? allP.find((p) => p.id === 'Default') ?? null;
        if (chosen) {
          parallaxRef.current.setParallax(chosen.id, chosen.layers, true);
          setActiveParallaxId(chosen.id);
        } else {
          parallaxRef.current.init(payload.parallax, 'Default');
          setActiveParallaxId('Default');
        }
        setIndex(payload);

        // Preselect Steel Floor only if nothing selected yet
        setSelectedTile((prev) => prev ?? payload.tiles.find((t) => t.id === 'FloorSteel') ?? payload.tiles.find((t) => t.id === 'Plating') ?? payload.tiles[0] ?? null);

        // Restore autosaved map once after initial load (IndexedDB with automatic legacy localStorage migration)
        if (!restoreStartedRef.current) {
          restoreStartedRef.current = true;
          try {
            const restored = await restoreSavedMap();
            if (restored && restored.grids.length > 0) {
              gridsListRef.current = restored.grids;
              mapExtraComponentsRef.current = restored.mapExtraComponents;
              const active = restored.grids.find((g) => g.uid === restored.activeGridUid) ?? restored.grids[0];
              activeGridUidRef.current = active.uid;
              setActiveGridUid(active.uid);
              tilesRef.current = active.tiles;
              decalsRef.current = active.decals;
              entitiesRef.current = active.entities;
              rebuildEntitySpatialIndex();
              nextUidRef.current = restored.nextUid;
              nextDecalUidRef.current = restored.nextDecalUid;
              setCounts({ tiles: active.tiles.size, decals: active.decals.length, entities: active.entities.length });
              refreshGridsSummary();
              worldVersionRef.current += 1;
              if (active.tiles.size || active.decals.length || active.entities.length) setSavedNotice(true);
            }
          } catch {
            // ignore corrupted storage
          } finally {
            mapRestoredRef.current = true;
          }
        }
        scheduleRender();
      } catch (err: any) {
        setError(String(err?.message ?? err));
      } finally {
        setLoading(false);
        setReloading(false);
      }
    },
    [scheduleRender]
  );

  useEffect(() => {
    loadIndex(false);
  }, [loadIndex]);

  // Re-render whenever any texture or RSI meta finishes loading
  useEffect(() => {
    const unsub = spriteCache.onAssetLoaded(scheduleRender);
    return unsub;
  }, [scheduleRender]);

  useEffect(() => {
    selectionRectRef.current = selectionRect;
    scheduleRender();
  }, [activeTool, selectedEntity, selectedTile, selectedDecal, decalColor, decalUseColor, decalAngle, decalSnap, pipeColor, pipeLayer, rotation, tileBrushSize, showGrid, showSubfloor, selectionRect, clipboard, layers, autoDecalMode, autoDecalPresetId, autoDecalColor, autoDecalBoundary, autoDecalWearStyle, autoDecalWearDensity, autoDecalWearSeed, scheduleRender]);

  // Smooth WASD / Arrow panning loop
  useEffect(() => {
    let animId = 0;
    let lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const keys = keysDownRef.current;
      let vx = 0;
      let vy = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) vx -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) vx += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) vy += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) vy -= 1;
      if (vx !== 0 || vy !== 0) {
        const speed = 14 / Math.max(0.4, camRef.current.zoom);
        camRef.current.x += vx * speed * dt;
        camRef.current.y += vy * speed * dt;
        scheduleRender();
      }
      animId = requestAnimationFrame(tick);
    };
    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [scheduleRender]);

  useEffect(() => {
    const onResize = () => scheduleRender();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [scheduleRender]);

  // Coordinate conversions
  const computeHover = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return hoverRef.current;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const tilePx = 32 * camRef.current.zoom;
    const worldX = camRef.current.x + (sx - rect.width / 2) / tilePx;
    const worldY = camRef.current.y - (sy - rect.height / 2) / tilePx;
    const tileX = Math.floor(worldX + 0.5);
    const tileY = Math.floor(worldY + 0.5);

    const s = stateRef.current;
    let effMode = s.placementMode;
    if (effMode === 'Default') {
      const pm = s.selectedEntity?.placementMode;
      if (pm === 'SnapgridBorder') effMode = 'SnapgridBorder';
      else if (pm === 'Free' || pm === 'PlaceFree') effMode = 'Free';
      else effMode = 'SnapgridCenter';
    }

    let placeX = tileX;
    let placeY = tileY;
    if (effMode === 'SnapgridBorder') {
      placeX = Math.floor(worldX) + 0.5;
      placeY = Math.floor(worldY) + 0.5;
    } else if (effMode === 'Free') {
      placeX = Math.round(worldX * 32) / 32;
      placeY = Math.round(worldY * 32) / 32;
    }

    hoverRef.current = { worldX, worldY, tileX, tileY, placeX, placeY, inside: true };

    // Determine topmost hovered entity for Pick / EraseEntity highlight
    const tileEnts = entityByTileRef.current.get(tileKey(tileX, tileY));
    if (tileEnts && tileEnts.length > 0) {
      let best = tileEnts[0];
      let bestDepth = s.entityProtoMap.get(best.protoId)?.drawDepth ?? 0;
      for (let i = 1; i < tileEnts.length; i++) {
        const d = s.entityProtoMap.get(tileEnts[i].protoId)?.drawDepth ?? 0;
        if (d > bestDepth || (d === bestDepth && tileEnts[i].uid > best.uid)) {
          best = tileEnts[i];
          bestDepth = d;
        }
      }
      hoveredEntityUidRef.current = best.uid;
    } else {
      hoveredEntityUidRef.current = null;
    }

    // Only scan decals on hover when using decal-inspecting tools (saves O(N) per mousemove on huge maps!)
    if (s.activeTool === 'erase-decal' || s.activeTool === 'pick' || s.activeTool === 'comp-copy' || s.activeTool === 'comp-apply') {
      let bestDecal: PlacedDecal | null = null;
      for (let i = 0; i < decalsRef.current.length; i++) {
        const d = decalsRef.current[i];
        if (Math.abs(d.x - worldX) <= 0.52 && Math.abs(d.y - worldY) <= 0.52) {
          if (!bestDecal || d.zIndex > bestDecal.zIndex || (d.zIndex === bestDecal.zIndex && d.uid > bestDecal.uid)) {
            bestDecal = d;
          }
        }
      }
      hoveredDecalUidRef.current = bestDecal ? bestDecal.uid : null;
    } else {
      hoveredDecalUidRef.current = null;
    }

    return hoverRef.current;
  }, []);

  const placeTileAt = useCallback(
    (centerX: number, centerY: number, tileProto: TileProto | null) => {
      flushActiveGridToList();
      const half = stateRef.current.tileBrushSize === 3 ? 1 : 0;
      const startActive = gridsListRef.current.find((g) => g.uid === activeGridUidRef.current);
      const baseWX = startActive ? gridBaseX(startActive) : 0;
      const baseWY = startActive ? gridBaseY(startActive) : 0;

      // Compute world coordinates up front so a 3x3 brush stays aligned even if a grid is created/switched
      const targets: Array<{ wx: number; wy: number; lx: number; ly: number }> = [];
      for (let dy = -half; dy <= half; dy++) {
        for (let dx = -half; dx <= half; dx++) {
          const lx = centerX + dx;
          const ly = centerY + dy;
          targets.push({ wx: baseWX + lx, wy: baseWY + ly, lx, ly });
        }
      }

      // Fast path: check if single-tile edit stays purely on the active grid with NO create/split/merge!
      let changed = false;
      let structuralChange = false;
      const prevSnapshot = cloneGridsSnapshot();
      const prevActiveUid = activeGridUidRef.current;

      let curGrids = gridsListRef.current;
      let curActiveUid = activeGridUidRef.current;
      const simpleOps: HistoryEntry[] = [];

      for (const tgt of targets) {
        const nextTile: PlacedTile | null =
          !tileProto || tileProto.isSpace
            ? null
            : { id: tileProto.id, variant: hashTileVariant(tgt.wx, tgt.wy, tileProto.variants) };
        const res = applyWorldTileOp(
          curGrids,
          curActiveUid,
          tgt.wx,
          tgt.wy,
          nextTile,
          stateRef.current.tileProtoMap,
          { autoMergeOnBridge: autoMergeOnBridgeRef.current }
        );
        if (!res.changed) continue;
        changed = true;
        const prevAct = curGrids.find((g) => g.uid === curActiveUid);
        const nextAct = res.grids.find((g) => g.uid === res.activeGridUid);
        const offsetChanged = Boolean(
          prevAct && nextAct && (prevAct.offsetX !== nextAct.offsetX || prevAct.offsetY !== nextAct.offsetY)
        );
        if (
          res.createdGridUid !== undefined ||
          res.removedGridUid !== undefined ||
          (res.splitGridUids && res.splitGridUids.length > 0) ||
          (res.mergedGridUids && res.mergedGridUids.length > 0) ||
          res.activeGridUid !== prevActiveUid ||
          offsetChanged
        ) {
          structuralChange = true;
        } else if (startActive) {
          const k = tileKey(tgt.lx, tgt.ly);
          const prevTile = startActive.tiles.get(k);
          simpleOps.push({ kind: 'tile', key: k, prev: prevTile, next: nextTile ?? undefined });
        }
        curGrids = res.grids;
        curActiveUid = res.activeGridUid;
      }

      if (!changed) return;

      if (structuralChange) {
        applyGridsState(curGrids, curActiveUid);
        recordOp({
          kind: 'grid-snapshot',
          prevGrids: prevSnapshot,
          prevActiveUid,
          nextGrids: cloneGridsSnapshot(),
          nextActiveUid: curActiveUid,
        });
      } else {
        const updatedActive = curGrids.find((g) => g.uid === curActiveUid);
        if (updatedActive) {
          gridsListRef.current = curGrids;
          tilesRef.current = updatedActive.tiles;
        }
        for (const op of simpleOps) recordOp(op);
      }
      syncCountsAndHistory();
      scheduleRender();
    },
    [flushActiveGridToList, cloneGridsSnapshot, applyGridsState, recordOp, syncCountsAndHistory, scheduleRender]
  );

  const placeTilesBatch = useCallback(
    (items: Array<{ x: number; y: number; tileProto: TileProto | null }>) => {
      if (items.length === 0) return;
      flushActiveGridToList();
      const startActive = gridsListRef.current.find((g) => g.uid === activeGridUidRef.current);
      const baseWX = startActive ? gridBaseX(startActive) : 0;
      const baseWY = startActive ? gridBaseY(startActive) : 0;

      // Resolve ALL coordinates into immutable world space BEFORE touching any grid!
      const worldEntries = items.map(({ x, y, tileProto }) => {
        const wx = baseWX + x;
        const wy = baseWY + y;
        const tile: PlacedTile | null =
          !tileProto || tileProto.isSpace
            ? null
            : { id: tileProto.id, variant: hashTileVariant(wx, wy, tileProto.variants) };
        return { wx, wy, tile };
      });

      const prevSnapshot = cloneGridsSnapshot();
      const prevActiveUid = activeGridUidRef.current;

      const res = applyWorldTileBatch(
        gridsListRef.current,
        activeGridUidRef.current,
        worldEntries,
        stateRef.current.tileProtoMap,
        { autoMergeOnBridge: autoMergeOnBridgeRef.current }
      );
      if (!res.changed) return;

      applyGridsState(res.grids, res.activeGridUid);
      recordOp({
        kind: 'grid-snapshot',
        prevGrids: prevSnapshot,
        prevActiveUid,
        nextGrids: cloneGridsSnapshot(),
        nextActiveUid: res.activeGridUid,
      });
      syncCountsAndHistory();
      scheduleRender();
    },
    [flushActiveGridToList, cloneGridsSnapshot, applyGridsState, recordOp, syncCountsAndHistory, scheduleRender]
  );

  const autoShapeBasicPipesAround = useCallback(
    (cx: number, cy: number, layer: 0 | 1 | 2) => {
      const s = stateRef.current;
      const lookup = {
        getEntitiesAtTile(tx: number, ty: number) {
          return entityByTileRef.current.get(tileKey(tx, ty)) ?? [];
        },
        getProto(protoId: string) {
          return s.entityProtoMap.get(protoId);
        },
      };
      const offsets: Array<[number, number]> = [
        [0, 0],
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ];
      for (const [dx, dy] of offsets) {
        const tx = cx + dx;
        const ty = cy + dy;
        const ents = entityByTileRef.current.get(tileKey(tx, ty));
        if (!ents) continue;
        for (const ent of ents) {
          if (!isBasicGasPipeId(ent.protoId)) continue;
          const ep = s.entityProtoMap.get(ent.protoId);
          if ((ep?.pipeLayer ?? 0) !== layer) continue;
          const mask = getNeighborPipesMask(tx, ty, layer, lookup);
          if (mask === 0) continue; // keep standalone pipe as user placed it
          const shape = maskToGasPipeShape(mask, layer);
          if (!s.entityProtoMap.has(shape.protoId)) continue;
          if (ent.protoId !== shape.protoId || ent.rotation !== shape.rotation) {
            recordOp({
              kind: 'entity-update',
              uid: ent.uid,
              prevProtoId: ent.protoId,
              prevRot: ent.rotation,
              nextProtoId: shape.protoId,
              nextRot: shape.rotation,
            });
            ent.protoId = shape.protoId;
            ent.rotation = shape.rotation;
            ent.rawRotRad = undefined;
          }
        }
      }
    },
    [recordOp]
  );

  const removeTopEntityAt = useCallback(
    (tx: number, ty: number) => {
      const k = tileKey(tx, ty);
      const list = entityByTileRef.current.get(k);
      if (!list || list.length === 0) return false;
      let best = list[0];
      let bestDepth = stateRef.current.entityProtoMap.get(best.protoId)?.drawDepth ?? 0;
      for (let i = 1; i < list.length; i++) {
        const d = stateRef.current.entityProtoMap.get(list[i].protoId)?.drawDepth ?? 0;
        if (d > bestDepth || (d === bestDepth && list[i].uid > best.uid)) {
          best = list[i];
          bestDepth = d;
        }
      }
      const idx = entitiesRef.current.findIndex((e) => e.uid === best.uid);
      if (idx >= 0) {
        const [removed] = entitiesRef.current.splice(idx, 1);
        unindexEntityFromTile(removed);
        recordOp({ kind: 'entity-remove', ent: removed });
        const remProto = stateRef.current.entityProtoMap.get(removed.protoId);
        if (remProto?.isPipe && stateRef.current.pipeAutoShape) {
          autoShapeBasicPipesAround(tx, ty, (remProto.pipeLayer ?? 0) as 0 | 1 | 2);
        }
        syncCountsAndHistory();
        scheduleRender();
        return true;
      }
      return false;
    },
    [recordOp, syncCountsAndHistory, unindexEntityFromTile, autoShapeBasicPipesAround, scheduleRender]
  );

  const placeEntityAt = useCallback(
    (px: number, py: number, proto: EntityProto, isDrag = false) => {
      const tx = Math.round(px);
      const ty = Math.round(py);
      const k = tileKey(tx, ty);
      const existingAtTile = [...(entityByTileRef.current.get(k) ?? [])];
      const s = stateRef.current;

      // Apply selected pipe layer variant (Alt1 / Alt2) automatically if available
      let targetProto = proto;
      if (proto.isPipe && proto.pipeAltProtos) {
        const altId = proto.pipeAltProtos[s.pipeLayer];
        if (altId) {
          const alt = s.entityProtoMap.get(altId);
          if (alt) targetProto = alt;
        }
      }
      const effPipeLayer: 0 | 1 | 2 = (targetProto.pipeLayer ?? 0) as 0 | 1 | 2;
      const effColor = targetProto.isPipe ? s.pipeColor : undefined;

      // Prevent stacking duplicate entity on exact same spot (or update pipe color if clicked)
      const sameSpot = existingAtTile.find(
        (e) =>
          e.protoId === targetProto.id &&
          Math.abs(e.x - px) < 0.05 &&
          Math.abs(e.y - py) < 0.05
      );
      if (sameSpot) {
        if (!isDrag && (sameSpot.rotation !== s.rotation || (effColor && sameSpot.color !== effColor))) {
          sameSpot.rotation = s.rotation;
          sameSpot.rawRotRad = undefined;
          if (effColor) sameSpot.color = effColor;
          scheduleRender();
        }
        return;
      }

      // SS14 PlacementReplacement (walls replace walls, cables replace same-voltage cables, pipes replace same-layer pipes!)
      if (s.replaceMode) {
        for (const other of existingAtTile) {
          if (Math.abs(other.x - px) > 0.2 || Math.abs(other.y - py) > 0.2) continue;
          const otherProto = s.entityProtoMap.get(other.protoId);
          if (!otherProto) continue;
          const sameReplKey = targetProto.replacementKey && otherProto.replacementKey === targetProto.replacementKey;
          const sameCableGroup =
            targetProto.cableVis?.nodeGroup && otherProto.cableVis?.nodeGroup === targetProto.cableVis.nodeGroup;
          const samePipeLayer =
            targetProto.isPipe &&
            otherProto.isPipe &&
            (otherProto.pipeLayer ?? 0) === effPipeLayer;
          if (sameReplKey || sameCableGroup || samePipeLayer) {
            const idx = entitiesRef.current.findIndex((e) => e.uid === other.uid);
            if (idx >= 0) {
              const [rem] = entitiesRef.current.splice(idx, 1);
              unindexEntityFromTile(rem);
              recordOp({ kind: 'entity-remove', ent: rem });
            }
          }
        }
      }

      const ent: PlacedEntity = {
        uid: nextUidRef.current++,
        protoId: targetProto.id,
        x: px,
        y: py,
        rotation: targetProto.noRot ? 0 : s.rotation,
        color: effColor,
      };
      entitiesRef.current.push(ent);
      indexEntityIntoTile(ent);
      recordOp({ kind: 'entity-add', ent });

      // Auto-shape basic GasPipe* (Straight/Bend/TJunction/Fourway/Half) + neighbors on the same layer!
      if (targetProto.isPipe && s.pipeAutoShape) {
        autoShapeBasicPipesAround(tx, ty, effPipeLayer);
      }

      syncCountsAndHistory();
      scheduleRender();
    },
    [indexEntityIntoTile, unindexEntityFromTile, recordOp, autoShapeBasicPipesAround, syncCountsAndHistory, scheduleRender]
  );

  const placeDecalAt = useCallback(
    (wx: number, wy: number, proto: DecalProto) => {
      const s = stateRef.current;
      const dx = s.decalSnap ? Math.floor(wx + 0.5) : Math.round(wx * 32) / 32;
      const dy = s.decalSnap ? Math.floor(wy + 0.5) : Math.round(wy * 32) / 32;
      const effColor = s.decalUseColor || proto.defaultCustomColor ? s.decalColor : '#FFFFFF';

      // Avoid stacking identical decal on exact same position & angle while dragging
      const dup = decalsRef.current.some(
        (d) =>
          d.id === proto.id &&
          Math.abs(d.x - dx) < 0.05 &&
          Math.abs(d.y - dy) < 0.05 &&
          d.angle === s.decalAngle &&
          d.color === effColor
      );
      if (dup) return;

      const dec: PlacedDecal = {
        uid: nextDecalUidRef.current++,
        id: proto.id,
        x: dx,
        y: dy,
        color: effColor,
        angle: s.decalAngle,
        zIndex: s.decalZIndex,
        cleanable: s.decalCleanable,
      };
      decalsRef.current.push(dec);
      recordOp({ kind: 'decal-add', dec });
      syncCountsAndHistory();
      scheduleRender();
    },
    [recordOp, syncCountsAndHistory, scheduleRender]
  );

  const removeTopDecalAt = useCallback(
    (wx: number, wy: number) => {
      let bestIdx = -1;
      let best: PlacedDecal | null = null;
      for (let i = 0; i < decalsRef.current.length; i++) {
        const d = decalsRef.current[i];
        if (Math.abs(d.x - wx) <= 0.52 && Math.abs(d.y - wy) <= 0.52) {
          if (!best || d.zIndex > best.zIndex || (d.zIndex === best.zIndex && d.uid > best.uid)) {
            best = d;
            bestIdx = i;
          }
        }
      }
      if (bestIdx >= 0) {
        const [removed] = decalsRef.current.splice(bestIdx, 1);
        recordOp({ kind: 'decal-remove', dec: removed });
        syncCountsAndHistory();
        scheduleRender();
        return true;
      }
      return false;
    },
    [recordOp, syncCountsAndHistory, scheduleRender]
  );

  const pickAt = useCallback(
    (tx: number, ty: number, wx: number, wy: number) => {
      const s = stateRef.current;
      const list = entityByTileRef.current.get(tileKey(tx, ty));
      if (list && list.length > 0) {
        let best = list[0];
        let bestDepth = s.entityProtoMap.get(best.protoId)?.drawDepth ?? 0;
        for (let i = 1; i < list.length; i++) {
          const d = s.entityProtoMap.get(list[i].protoId)?.drawDepth ?? 0;
          if (d > bestDepth || (d === bestDepth && list[i].uid > best.uid)) {
            best = list[i];
            bestDepth = d;
          }
        }
        const proto = s.entityProtoMap.get(best.protoId);
        if (proto) {
          setSelectedEntity(proto);
          setRotation(best.rotation);
          if (proto.isPipe) {
            if (best.color) setPipeColor(best.color);
            setPipeLayer((proto.pipeLayer ?? 0) as 0 | 1 | 2);
          }
          setActiveTool('entity');
          scheduleRender();
          return;
        }
      }
      let bestDec: PlacedDecal | null = null;
      for (let i = 0; i < decalsRef.current.length; i++) {
        const d = decalsRef.current[i];
        if (Math.abs(d.x - wx) <= 0.52 && Math.abs(d.y - wy) <= 0.52) {
          if (!bestDec || d.zIndex > bestDec.zIndex || (d.zIndex === bestDec.zIndex && d.uid > bestDec.uid)) {
            bestDec = d;
          }
        }
      }
      if (bestDec) {
        const dp = s.decalProtoMap.get(bestDec.id);
        if (dp) {
          setSelectedDecal(dp);
          setDecalColor(bestDec.color);
          setDecalAngle(bestDec.angle);
          setDecalZIndex(bestDec.zIndex);
          setActiveTool('decal');
          scheduleRender();
          return;
        }
      }
      const placedTile = tilesRef.current.get(tileKey(tx, ty));
      if (placedTile) {
        const tp = s.tileProtoMap.get(placedTile.id);
        if (tp) {
          setSelectedTile(tp);
          setActiveTool('tile');
          scheduleRender();
        }
      }
    },
    [scheduleRender]
  );

  const toggleFavEntity = useCallback((id: string) => {
    setFavEntities((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const toggleFavTile = useCallback((id: string) => {
    setFavTiles((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const toggleFavDecal = useCallback((id: string) => {
    setFavDecals((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Clipboard helpers (Copy / Cut / Delete / Paste / Rotate 90° CW)
  const copySelectionToClipboard = useCallback(() => {
    const sel = selectionRectRef.current;
    if (!sel) return null;
    const data = buildClipboardFromSelection(sel, tilesRef.current, decalsRef.current, entitiesRef.current);
    setClipboard(data);
    return data;
  }, []);

  const deleteSelectionContents = useCallback(() => {
    const sel = selectionRectRef.current;
    if (!sel) return;
    const minX = Math.min(sel.x0, sel.x1);
    const maxX = Math.max(sel.x0, sel.x1);
    const minY = Math.min(sel.y0, sel.y1);
    const maxY = Math.max(sel.y0, sel.y1);
    const ops: HistoryEntry[] = [];

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const k = tileKey(x, y);
        const prev = tilesRef.current.get(k);
        if (prev) {
          tilesRef.current.delete(k);
          ops.push({ kind: 'tile', key: k, prev, next: undefined });
        }
      }
    }
    const keepDecals: PlacedDecal[] = [];
    for (const d of decalsRef.current) {
      if (d.x >= minX - 0.5 && d.x <= maxX + 0.5 && d.y >= minY - 0.5 && d.y <= maxY + 0.5) {
        ops.push({ kind: 'decal-remove', dec: d });
      } else {
        keepDecals.push(d);
      }
    }
    decalsRef.current = keepDecals;

    const keepEnts: PlacedEntity[] = [];
    for (const e of entitiesRef.current) {
      if (e.x >= minX - 0.5 && e.x <= maxX + 0.5 && e.y >= minY - 0.5 && e.y <= maxY + 0.5) {
        unindexEntityFromTile(e);
        ops.push({ kind: 'entity-remove', ent: e });
      } else {
        keepEnts.push(e);
      }
    }
    entitiesRef.current = keepEnts;

    if (ops.length > 0) {
      pushHistoryEntry(undoStackRef.current, ops.length === 1 ? ops[0] : { kind: 'batch', ops });
      redoStackRef.current = [];
      syncCountsAndHistory();
      scheduleRender();
    }
  }, [unindexEntityFromTile, syncCountsAndHistory, scheduleRender, undoStackRef, redoStackRef]);

  const cutSelectionToClipboard = useCallback(() => {
    const data = copySelectionToClipboard();
    if (!data) return;
    deleteSelectionContents();
    setActiveTool('paste');
  }, [copySelectionToClipboard, deleteSelectionContents]);

  const rotateClipboard = useCallback(() => {
    setClipboard((prev) => (prev ? rotateClipboardData(prev, stateRef.current.entityProtoMap) : prev));
  }, []);

  const pasteClipboardAt = useCallback(
    (baseX: number, baseY: number) => {
      const cb = stateRef.current.clipboard;
      if (!cb) return;
      const prevGrids = cloneGridsSnapshot();
      const prevActiveUid = activeGridUidRef.current;
      flushActiveGridToList();

      const startActive = gridsListRef.current.find((g) => g.uid === prevActiveUid);
      const baseWX = startActive ? gridBaseX(startActive) : 0;
      const baseWY = startActive ? gridBaseY(startActive) : 0;
      const pasteWorldX = baseWX + baseX;
      const pasteWorldY = baseWY + baseY;

      // Build pasted content in world coords as a standalone candidate grid
      let nextEntUid = nextUidRef.current;
      let nextDecUid = nextDecalUidRef.current;
      const pastedTiles = new Map<string, PlacedTile>();
      for (const t of cb.tiles) {
        const tx = Math.round(t.dx);
        const ty = Math.round(t.dy);
        pastedTiles.set(tileKey(tx, ty), { ...t.tile });
      }
      const pastedDecals: PlacedDecal[] = cb.decals.map((d) => ({
        uid: nextDecUid++,
        ...d.dec,
        x: d.dx,
        y: d.dy,
      }));
      const pastedEntities: PlacedEntity[] = cb.entities.map((e) => ({
        uid: nextEntUid++,
        ...e.ent,
        x: e.dx,
        y: e.dy,
      }));
      nextUidRef.current = nextEntUid;
      nextDecalUidRef.current = nextDecUid;

      if (pastedTiles.size === 0 && pastedDecals.length === 0 && pastedEntities.length === 0) return;

      // If clipboard has tiles and doesn't touch an existing grid (or starts from 0 grids), spawn as its own separate grid!
      const s = stateRef.current;
      const usedUids = new Set(gridsListRef.current.map((g) => g.uid));
      let nextGid = Math.max(2, ...gridsListRef.current.map((g) => g.uid + 1));
      const allocGid = () => {
        while (usedUids.has(nextGid)) nextGid++;
        const u = nextGid++;
        usedUids.add(u);
        return u;
      };

      const checkTouchesExisting = (g: SerializedGridData): boolean => {
        if (g.tiles.size === 0 || pastedTiles.size === 0) return false;
        const gox = gridBaseX(g);
        const goy = gridBaseY(g);
        for (const k of pastedTiles.keys()) {
          const comma = k.indexOf(',');
          const wx = pasteWorldX + Number(k.slice(0, comma));
          const wy = pasteWorldY + Number(k.slice(comma + 1));
          const lx = wx - gox;
          const ly = wy - goy;
          if (
            g.tiles.has(tileKey(lx, ly)) ||
            g.tiles.has(tileKey(lx + 1, ly)) ||
            g.tiles.has(tileKey(lx - 1, ly)) ||
            g.tiles.has(tileKey(lx, ly + 1)) ||
            g.tiles.has(tileKey(lx, ly - 1))
          ) {
            return true;
          }
        }
        return false;
      };

      const touching =
        pastedTiles.size > 0
          ? gridsListRef.current.find(checkTouchesExisting)
          : startActive;

      let nextGrids: SerializedGridData[];
      let nextActiveUid: number;

      if (pastedTiles.size > 0 && !touching) {
        // Spawn as a brand-new separate grid at the pasted world coordinates!
        const newUid = allocGid();
        const newGrid: SerializedGridData = {
          uid: newUid,
          name: `grid-${newUid}`,
          offsetX: pasteWorldX,
          offsetY: pasteWorldY,
          isShuttle: false,
          hasAtmos: true,
          visible: true,
          tiles: pastedTiles,
          decals: pastedDecals,
          entities: pastedEntities,
        };
        const { primary, spawned } = splitSingleGridKeepingLargest(newGrid, s.tileProtoMap, allocGid);
        nextGrids = [...gridsListRef.current, primary, ...spawned];
        nextActiveUid = primary.uid;
      } else {
        // Merge pasted content onto the target grid (touching or active grid)
        const target = touching ?? startActive;
        if (!target) return;
        const offDX = pasteWorldX - gridBaseX(target);
        const offDY = pasteWorldY - gridBaseY(target);
        const tiles = new Map(target.tiles);
        for (const [k, tile] of pastedTiles.entries()) {
          const comma = k.indexOf(',');
          const tx = Number(k.slice(0, comma)) + offDX;
          const ty = Number(k.slice(comma + 1)) + offDY;
          tiles.set(tileKey(tx, ty), { ...tile });
        }
        const decals = [
          ...target.decals,
          ...pastedDecals.map((d) => ({ ...d, x: d.x + offDX, y: d.y + offDY })),
        ];
        const entities = [
          ...target.entities,
          ...pastedEntities.map((e) => ({ ...e, x: e.x + offDX, y: e.y + offDY })),
        ];
        const updatedTarget: SerializedGridData = { ...target, tiles, decals, entities };
        const { primary, spawned } = splitSingleGridKeepingLargest(updatedTarget, s.tileProtoMap, allocGid);
        nextGrids = [
          ...gridsListRef.current.map((g) => (g.uid === target.uid ? primary : g)),
          ...spawned,
        ];
        nextActiveUid = primary.uid;
      }

      applyGridsState(nextGrids, nextActiveUid);
      recordOp({
        kind: 'grid-snapshot',
        prevGrids,
        prevActiveUid,
        nextGrids: cloneGridsSnapshot(),
        nextActiveUid,
      });
      syncCountsAndHistory();
      scheduleRender();
    },
    [flushActiveGridToList, cloneGridsSnapshot, applyGridsState, recordOp, syncCountsAndHistory, scheduleRender]
  );

  // Component copy / apply helpers
  const copyComponentAt = useCallback((tx: number, ty: number, wx: number, wy: number) => {
    const s = stateRef.current;
    const list = entityByTileRef.current.get(tileKey(tx, ty));
    if (list && list.length > 0) {
      let best = list[0];
      let bestDepth = s.entityProtoMap.get(best.protoId)?.drawDepth ?? 0;
      for (let i = 1; i < list.length; i++) {
        const d = s.entityProtoMap.get(list[i].protoId)?.drawDepth ?? 0;
        if (d > bestDepth || (d === bestDepth && list[i].uid > best.uid)) {
          best = list[i];
          bestDepth = d;
        }
      }
      const ep = s.entityProtoMap.get(best.protoId);
      if (ep) {
        setCopiedComp({
          kind: 'entity',
          protoId: ep.id,
          label: ep.name,
          rotation: best.rotation,
          color: best.color ?? ep.pipeColor,
          pipeLayer: ep.pipeLayer,
          drawDepth: ep.drawDepth,
          placementMode: ep.placementMode,
          smoothKey: ep.iconSmooth?.key,
          smoothMode: ep.iconSmooth?.mode,
          replacementKey: ep.replacementKey,
          tags: ep.tags,
          folder: ep.folder,
        });
        setShowF9(true);
        setToolsTab('components');
        return;
      }
    }
    let bestDec: PlacedDecal | null = null;
    for (const d of decalsRef.current) {
      if (Math.abs(d.x - wx) <= 0.52 && Math.abs(d.y - wy) <= 0.52) {
        if (!bestDec || d.zIndex > bestDec.zIndex || (d.zIndex === bestDec.zIndex && d.uid > bestDec.uid)) bestDec = d;
      }
    }
    if (bestDec) {
      setCopiedComp({
        kind: 'decal',
        protoId: bestDec.id,
        label: bestDec.id,
        rotation: bestDec.angle,
        color: bestDec.color,
        zIndex: bestDec.zIndex,
        cleanable: bestDec.cleanable,
      });
      setShowF9(true);
      setToolsTab('components');
      return;
    }
    const tile = tilesRef.current.get(tileKey(tx, ty));
    if (tile) {
      const tp = s.tileProtoMap.get(tile.id);
      if (tp) {
        setCopiedComp({ kind: 'tile', protoId: tp.id, label: tp.name, rotation: 0, variant: tile.variant });
        setShowF9(true);
        setToolsTab('components');
      }
    }
  }, []);

  const applyComponentAt = useCallback(
    (tx: number, ty: number, wx: number, wy: number) => {
      const s = stateRef.current;
      const cc = s.copiedComp;
      if (!cc) return;
      const mask = s.compApplyMask;

      if (cc.kind === 'entity') {
        const list = entityByTileRef.current.get(tileKey(tx, ty));
        if (!list || list.length === 0) return;
        let best = list[0];
        let bestDepth = s.entityProtoMap.get(best.protoId)?.drawDepth ?? 0;
        for (let i = 1; i < list.length; i++) {
          const d = s.entityProtoMap.get(list[i].protoId)?.drawDepth ?? 0;
          if (d > bestDepth || (d === bestDepth && list[i].uid > best.uid)) {
            best = list[i];
            bestDepth = d;
          }
        }
        const prevProtoId = best.protoId;
        const prevRot = best.rotation;
        const prevColor = best.color;
        if (mask.rotation) {
          best.rotation = cc.rotation;
          best.rawRotRad = undefined;
        }
        if (mask.color && cc.color) best.color = cc.color;
        if (mask.layerOrZ && cc.pipeLayer !== undefined) {
          const ep = s.entityProtoMap.get(best.protoId);
          const altId = ep?.pipeAltProtos?.[cc.pipeLayer];
          if (altId && s.entityProtoMap.has(altId)) best.protoId = altId;
        }
        recordOp({
          kind: 'entity-update',
          uid: best.uid,
          prevProtoId,
          prevRot,
          prevColor,
          nextProtoId: best.protoId,
          nextRot: best.rotation,
          nextColor: best.color,
        });
        syncCountsAndHistory();
        scheduleRender();
      } else if (cc.kind === 'decal') {
        let bestDec: PlacedDecal | null = null;
        for (const d of decalsRef.current) {
          if (Math.abs(d.x - wx) <= 0.52 && Math.abs(d.y - wy) <= 0.52) {
            if (!bestDec || d.zIndex > bestDec.zIndex || (d.zIndex === bestDec.zIndex && d.uid > bestDec.uid)) bestDec = d;
          }
        }
        if (!bestDec) return;
        const prev = { ...bestDec };
        if (mask.rotation) bestDec.angle = cc.rotation;
        if (mask.color && cc.color) bestDec.color = cc.color;
        if (mask.layerOrZ && cc.zIndex !== undefined) bestDec.zIndex = cc.zIndex;
        if (mask.cleanable && cc.cleanable !== undefined) bestDec.cleanable = cc.cleanable;
        recordOp({ kind: 'decal-update', uid: bestDec.uid, prev, next: { ...bestDec } });
        syncCountsAndHistory();
        scheduleRender();
      }
    },
    [recordOp, syncCountsAndHistory, scheduleRender]
  );

  // Selection counts memo for F9 Буфер tab
  const selectionCounts = useMemo(() => {
    if (!selectionRect) return null;
    const minX = Math.min(selectionRect.x0, selectionRect.x1);
    const maxX = Math.max(selectionRect.x0, selectionRect.x1);
    const minY = Math.min(selectionRect.y0, selectionRect.y1);
    const maxY = Math.max(selectionRect.y0, selectionRect.y1);
    let tiles = 0;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (tilesRef.current.has(tileKey(x, y))) tiles++;
      }
    }
    const decals = decalsRef.current.filter(
      (d) => d.x >= minX - 0.5 && d.x <= maxX + 0.5 && d.y >= minY - 0.5 && d.y <= maxY + 0.5
    ).length;
    const entities = entitiesRef.current.filter(
      (e) => e.x >= minX - 0.5 && e.x <= maxX + 0.5 && e.y >= minY - 0.5 && e.y <= maxY + 0.5
    ).length;
    return { w: maxX - minX + 1, h: maxY - minY + 1, tiles, decals, entities };
  }, [selectionRect, counts]);

  // Canvas pointer handlers
  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      const hover = computeHover(e.clientX, e.clientY);
      const ps = pointerStateRef.current;
      ps.lastX = e.clientX;
      ps.lastY = e.clientY;
      ps.lastTileKey = '';

      // MMB or Space+LMB -> pan
      if (e.button === 1 || (e.button === 0 && spaceDownRef.current)) {
        ps.panning = true;
        return;
      }

      const s = stateRef.current;

      // RMB -> quick erase (entity, decal, or tile depending on tool)
      if (e.button === 2) {
        ps.erasing = true;
        activeStrokeOpsRef.current = [];
        if (s.activeTool === 'auto-decal-brush') {
          const preset = getAutoTrimPreset(s.autoDecalPresetId);
          const cellSet = collectPresetCellSet(decalsRef.current, preset.id);
          const ck = tileKey(hover.tileX, hover.tileY);
          if (cellSet.has(ck)) {
            cellSet.delete(ck);
            const { toRemove, toAdd } = computeSmartBrushDelta(
              decalsRef.current,
              cellSet,
              [{ x: hover.tileX, y: hover.tileY }],
              preset,
              { color: s.autoDecalColor, decalProtos: s.decalProtoMap }
            );
            const remUids = new Set(toRemove.map((d) => d.uid));
            if (remUids.size > 0) {
              decalsRef.current = decalsRef.current.filter((d) => !remUids.has(d.uid));
              for (const d of toRemove) recordOp({ kind: 'decal-remove', dec: d });
            }
            for (const p of toAdd) {
              const dec: PlacedDecal = { uid: nextDecalUidRef.current++, ...p };
              decalsRef.current.push(dec);
              recordOp({ kind: 'decal-add', dec });
            }
            worldVersionRef.current += 1;
            scheduleRender();
          }
        } else if (s.activeTool === 'tile' || s.activeTool === 'erase-tile') {
          placeTileAt(hover.tileX, hover.tileY, null);
        } else if (s.activeTool === 'decal' || s.activeTool === 'erase-decal') {
          removeTopDecalAt(hover.worldX, hover.worldY);
        } else {
          removeTopEntityAt(hover.tileX, hover.tileY);
        }
        ps.lastTileKey = tileKey(hover.tileX, hover.tileY);
        return;
      }

      if (e.button === 0) {
        if (s.activeTool === 'access') {
          const list = entityByTileRef.current.get(tileKey(hover.tileX, hover.tileY)) ?? [];
          const sorted = [...list].sort(
            (a, b) => (s.entityProtoMap.get(b.protoId)?.drawDepth ?? 0) - (s.entityProtoMap.get(a.protoId)?.drawDepth ?? 0)
          );
          const pick = sorted.find((ent) => entityHasAccessReader(ent, s.entityProtoMap.get(ent.protoId))) ?? sorted[0];
          if (pick) {
            setAccessTargetUid(pick.uid);
          }
          return;
        }
        if (s.activeTool === 'vv') {
          const list = entityByTileRef.current.get(tileKey(hover.tileX, hover.tileY)) ?? [];
          const topEnt = [...list].sort(
            (a, b) => (s.entityProtoMap.get(b.protoId)?.drawDepth ?? 0) - (s.entityProtoMap.get(a.protoId)?.drawDepth ?? 0)
          )[0];
          if (topEnt) {
            openVvWindow({ kind: 'entity', uid: topEnt.uid });
          } else if (activeGridUidRef.current) {
            openVvWindow({ kind: 'grid', uid: activeGridUidRef.current });
          }
          return;
        }
        if (s.activeTool === 'pick') {
          pickAt(hover.tileX, hover.tileY, hover.worldX, hover.worldY);
          return;
        }
        if (s.activeTool === 'device-link') {
          const list = entityByTileRef.current.get(tileKey(hover.tileX, hover.tileY)) ?? [];
          // Pick topmost entity that has source or sink ports
          const linkable = [...list]
            .sort((a, b) => (s.entityProtoMap.get(b.protoId)?.drawDepth ?? 0) - (s.entityProtoMap.get(a.protoId)?.drawDepth ?? 0))
            .find((ent) => {
              const p = s.entityProtoMap.get(ent.protoId);
              return Boolean(
                p?.sourcePorts?.length ||
                  p?.sinkPorts?.length ||
                  ent.rawComponents?.some((c) => c?.type === 'DeviceLinkSource' || c?.type === 'DeviceLinkSink')
              );
            });
          if (!linkable) {
            setLinkSourceUid(null);
            linkSourceUidRef.current = null;
            scheduleRender();
            return;
          }
          const curSrcUid = linkSourceUidRef.current;
          if (curSrcUid === null) {
            setLinkSourceUid(linkable.uid);
            linkSourceUidRef.current = linkable.uid;
            scheduleRender();
            return;
          }
          if (curSrcUid === linkable.uid) {
            setLinkSourceUid(null);
            linkSourceUidRef.current = null;
            scheduleRender();
            return;
          }
          setLinkModalPair({ sourceUid: curSrcUid, sinkUid: linkable.uid });
          return;
        }
        if (s.activeTool === 'comp-copy') {
          copyComponentAt(hover.tileX, hover.tileY, hover.worldX, hover.worldY);
          return;
        }
        if (s.activeTool === 'comp-apply') {
          applyComponentAt(hover.tileX, hover.tileY, hover.worldX, hover.worldY);
          return;
        }
        if (s.activeTool === 'paste') {
          pasteClipboardAt(hover.tileX, hover.tileY);
          return;
        }
        if (s.activeTool === 'select') {
          selectingRef.current = true;
          const rect = { x0: hover.tileX, y0: hover.tileY, x1: hover.tileX, y1: hover.tileY };
          selectionRectRef.current = rect;
          setSelectionRect(rect);
          scheduleRender();
          return;
        }
        if (s.activeTool === 'shape') {
          shapeDragRef.current = {
            x0: hover.tileX,
            y0: hover.tileY,
            x1: hover.tileX,
            y1: hover.tileY,
            kind: s.shapeKind,
            target: s.shapeTarget,
          };
          scheduleRender();
          return;
        }
        if (s.activeTool === 'flood-fill' && s.selectedTile) {
          const { cells } = computeTileFloodFill(
            hover.tileX,
            hover.tileY,
            tilesRef.current,
            entityByTileRef.current,
            s.entityProtoMap
          );
          if (cells.length > 0) {
            placeTilesBatch(cells.map((c) => ({ x: c.x, y: c.y, tileProto: s.selectedTile })));
          }
          return;
        }
        if (s.activeTool === 'tile-noise' || s.activeTool === 'decal-noise') {
          noiseDragRectRef.current = { x0: hover.tileX, y0: hover.tileY, x1: hover.tileX, y1: hover.tileY };
          scheduleRender();
          return;
        }
        if (s.activeTool === 'auto-decal-trim') {
          if (gridsListRef.current.length === 0) return;
          const cells = computeAutoDecalRegion(
            hover.tileX,
            hover.tileY,
            s.autoDecalBoundary,
            tilesRef.current,
            entityByTileRef.current,
            s.entityProtoMap,
            s.tileProtoMap
          );
          if (cells.length === 0) return;
          const preset = getAutoTrimPreset(s.autoDecalPresetId);
          const ownedIds = getPresetDecalIds(preset.id);
          const cellKeys = new Set(cells.map((c) => tileKey(c.x, c.y)));
          const placements = computeTrimPlacementsForCells(cells, preset, {
            color: s.autoDecalColor,
            decalProtos: s.decalProtoMap,
          });
          activeStrokeOpsRef.current = [];
          const removed: PlacedDecal[] = [];
          decalsRef.current = decalsRef.current.filter((d) => {
            if (ownedIds.has(d.id) && cellKeys.has(tileKey(Math.round(d.x), Math.round(d.y)))) {
              removed.push(d);
              return false;
            }
            return true;
          });
          for (const d of removed) recordOp({ kind: 'decal-remove', dec: d });
          for (const p of placements) {
            const dec: PlacedDecal = { uid: nextDecalUidRef.current++, ...p };
            decalsRef.current.push(dec);
            recordOp({ kind: 'decal-add', dec });
          }
          commitStroke();
          worldVersionRef.current += 1;
          scheduleSaveMap();
          scheduleRender();
          return;
        }
        if (s.activeTool === 'auto-decal-wear') {
          if (gridsListRef.current.length === 0) return;
          const cells = computeAutoDecalRegion(
            hover.tileX,
            hover.tileY,
            'walls',
            tilesRef.current,
            entityByTileRef.current,
            s.entityProtoMap,
            s.tileProtoMap
          );
          if (cells.length === 0) return;
          const placements = computeAutoWearPlacements(
            cells,
            entityByTileRef.current,
            s.entityProtoMap,
            {
              style: s.autoDecalWearStyle,
              density: s.autoDecalWearDensity,
              seed: s.autoDecalWearSeed,
              decalProtos: s.decalProtoMap,
            }
          );
          if (placements.length === 0) return;
          activeStrokeOpsRef.current = [];
          for (const p of placements) {
            const dec: PlacedDecal = { uid: nextDecalUidRef.current++, ...p };
            decalsRef.current.push(dec);
            recordOp({ kind: 'decal-add', dec });
          }
          commitStroke();
          worldVersionRef.current += 1;
          scheduleSaveMap();
          scheduleRender();
          return;
        }
        ps.painting = true;
        activeStrokeOpsRef.current = [];
        if (s.activeTool === 'auto-decal-brush') {
          if (gridsListRef.current.length > 0) {
            const preset = getAutoTrimPreset(s.autoDecalPresetId);
            const cellSet = collectPresetCellSet(decalsRef.current, preset.id);
            const ck = tileKey(hover.tileX, hover.tileY);
            if (!cellSet.has(ck)) {
              cellSet.add(ck);
              const { toRemove, toAdd } = computeSmartBrushDelta(
                decalsRef.current,
                cellSet,
                [{ x: hover.tileX, y: hover.tileY }],
                preset,
                { color: s.autoDecalColor, decalProtos: s.decalProtoMap }
              );
              const remUids = new Set(toRemove.map((d) => d.uid));
              if (remUids.size > 0) {
                decalsRef.current = decalsRef.current.filter((d) => !remUids.has(d.uid));
                for (const d of toRemove) recordOp({ kind: 'decal-remove', dec: d });
              }
              for (const p of toAdd) {
                const dec: PlacedDecal = { uid: nextDecalUidRef.current++, ...p };
                decalsRef.current.push(dec);
                recordOp({ kind: 'decal-add', dec });
              }
              worldVersionRef.current += 1;
              scheduleRender();
            }
          }
        } else if (s.activeTool === 'tile' && s.selectedTile) {
          placeTileAt(hover.tileX, hover.tileY, s.selectedTile);
        } else if (s.activeTool === 'decal' && s.selectedDecal) {
          placeDecalAt(hover.worldX, hover.worldY, s.selectedDecal);
        } else if (s.activeTool === 'erase-decal') {
          removeTopDecalAt(hover.worldX, hover.worldY);
        } else if (s.activeTool === 'erase-tile') {
          placeTileAt(hover.tileX, hover.tileY, null);
        } else if (s.activeTool === 'erase-entity') {
          removeTopEntityAt(hover.tileX, hover.tileY);
        } else if (s.activeTool === 'entity' && s.selectedEntity) {
          placeEntityAt(hover.placeX, hover.placeY, s.selectedEntity, false);
        }
        ps.lastTileKey = tileKey(hover.tileX, hover.tileY);
      }
    },
    [computeHover, placeTileAt, placeDecalAt, removeTopDecalAt, removeTopEntityAt, placeEntityAt, pickAt]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const ps = pointerStateRef.current;
      if (ps.panning) {
        const tilePx = 32 * camRef.current.zoom;
        const dx = e.clientX - ps.lastX;
        const dy = e.clientY - ps.lastY;
        camRef.current.x -= dx / tilePx;
        camRef.current.y += dy / tilePx;
        ps.lastX = e.clientX;
        ps.lastY = e.clientY;
        scheduleRender();
        return;
      }

      const hover = computeHover(e.clientX, e.clientY);
      setCursorCoords((prev) =>
        prev.x === hover.tileX && prev.y === hover.tileY ? prev : { x: hover.tileX, y: hover.tileY }
      );

      if (selectingRef.current && selectionRectRef.current) {
        selectionRectRef.current = { ...selectionRectRef.current, x1: hover.tileX, y1: hover.tileY };
        scheduleRender();
        return;
      }
      if (shapeDragRef.current) {
        shapeDragRef.current = { ...shapeDragRef.current, x1: hover.tileX, y1: hover.tileY };
        scheduleRender();
        return;
      }
      if (noiseDragRectRef.current) {
        noiseDragRectRef.current = { ...noiseDragRectRef.current, x1: hover.tileX, y1: hover.tileY };
        scheduleRender();
        return;
      }

      const s = stateRef.current;
      const curKey = `${Math.round(hover.placeX * 4)},${Math.round(hover.placeY * 4)}`;
      if (ps.erasing) {
        if (curKey !== ps.lastTileKey) {
          if (s.activeTool === 'auto-decal-brush') {
            const preset = getAutoTrimPreset(s.autoDecalPresetId);
            const cellSet = collectPresetCellSet(decalsRef.current, preset.id);
            const ck = tileKey(hover.tileX, hover.tileY);
            if (cellSet.has(ck)) {
              cellSet.delete(ck);
              const { toRemove, toAdd } = computeSmartBrushDelta(
                decalsRef.current,
                cellSet,
                [{ x: hover.tileX, y: hover.tileY }],
                preset,
                { color: s.autoDecalColor, decalProtos: s.decalProtoMap }
              );
              const remUids = new Set(toRemove.map((d) => d.uid));
              if (remUids.size > 0) {
                decalsRef.current = decalsRef.current.filter((d) => !remUids.has(d.uid));
                for (const d of toRemove) recordOp({ kind: 'decal-remove', dec: d });
              }
              for (const p of toAdd) {
                const dec: PlacedDecal = { uid: nextDecalUidRef.current++, ...p };
                decalsRef.current.push(dec);
                recordOp({ kind: 'decal-add', dec });
              }
              worldVersionRef.current += 1;
            }
          } else if (s.activeTool === 'tile' || s.activeTool === 'erase-tile') {
            placeTileAt(hover.tileX, hover.tileY, null);
          } else if (s.activeTool === 'decal' || s.activeTool === 'erase-decal') {
            removeTopDecalAt(hover.worldX, hover.worldY);
          } else {
            removeTopEntityAt(hover.tileX, hover.tileY);
          }
          ps.lastTileKey = curKey;
        }
      } else if (ps.painting && curKey !== ps.lastTileKey) {
        if (s.activeTool === 'auto-decal-brush') {
          if (gridsListRef.current.length > 0) {
            const preset = getAutoTrimPreset(s.autoDecalPresetId);
            const cellSet = collectPresetCellSet(decalsRef.current, preset.id);
            const ck = tileKey(hover.tileX, hover.tileY);
            if (!cellSet.has(ck)) {
              cellSet.add(ck);
              const { toRemove, toAdd } = computeSmartBrushDelta(
                decalsRef.current,
                cellSet,
                [{ x: hover.tileX, y: hover.tileY }],
                preset,
                { color: s.autoDecalColor, decalProtos: s.decalProtoMap }
              );
              const remUids = new Set(toRemove.map((d) => d.uid));
              if (remUids.size > 0) {
                decalsRef.current = decalsRef.current.filter((d) => !remUids.has(d.uid));
                for (const d of toRemove) recordOp({ kind: 'decal-remove', dec: d });
              }
              for (const p of toAdd) {
                const dec: PlacedDecal = { uid: nextDecalUidRef.current++, ...p };
                decalsRef.current.push(dec);
                recordOp({ kind: 'decal-add', dec });
              }
              worldVersionRef.current += 1;
            }
          }
        } else if (s.activeTool === 'tile' && s.selectedTile) {
          placeTileAt(hover.tileX, hover.tileY, s.selectedTile);
        } else if (s.activeTool === 'decal' && s.selectedDecal) {
          placeDecalAt(hover.worldX, hover.worldY, s.selectedDecal);
        } else if (s.activeTool === 'erase-decal') {
          removeTopDecalAt(hover.worldX, hover.worldY);
        } else if (s.activeTool === 'erase-tile') {
          placeTileAt(hover.tileX, hover.tileY, null);
        } else if (s.activeTool === 'erase-entity') {
          removeTopEntityAt(hover.tileX, hover.tileY);
        } else if (s.activeTool === 'entity' && s.selectedEntity) {
          placeEntityAt(hover.placeX, hover.placeY, s.selectedEntity, true);
        }
        ps.lastTileKey = curKey;
      }

      scheduleRender();
    },
    [computeHover, placeTileAt, placeDecalAt, removeTopDecalAt, removeTopEntityAt, placeEntityAt, scheduleRender]
  );

  const handlePointerUp = useCallback(() => {
    const ps = pointerStateRef.current;
    const s = stateRef.current;

    if (selectingRef.current) {
      selectingRef.current = false;
      if (selectionRectRef.current) setSelectionRect({ ...selectionRectRef.current });
      scheduleRender();
      return;
    }

    if (shapeDragRef.current) {
      const sd = shapeDragRef.current;
      shapeDragRef.current = null;
      const cells = getShapeCells(sd.kind, sd.x0, sd.y0, sd.x1, sd.y1);
      activeStrokeOpsRef.current = [];
      if (sd.target === 'tile' && s.selectedTile) {
        placeTilesBatch(cells.map((c) => ({ x: c.x, y: c.y, tileProto: s.selectedTile })));
      } else if (sd.target === 'entity' && s.selectedEntity) {
        for (const c of cells) placeEntityAt(c.x, c.y, s.selectedEntity, true);
      } else if (sd.target === 'decal' && s.selectedDecal) {
        for (const c of cells) placeDecalAt(c.x, c.y, s.selectedDecal);
      }
      commitStroke();
      scheduleRender();
      return;
    }

    if (noiseDragRectRef.current) {
      const nr = noiseDragRectRef.current;
      noiseDragRectRef.current = null;
      const minX = Math.min(nr.x0, nr.x1);
      const maxX = Math.max(nr.x0, nr.x1);
      const minY = Math.min(nr.y0, nr.y1);
      const maxY = Math.max(nr.y0, nr.y1);
      activeStrokeOpsRef.current = [];

      if (s.activeTool === 'tile-noise' && s.tileNoiseItems.length > 0) {
        const batch: Array<{ x: number; y: number; tileProto: TileProto | null }> = [];
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            const dens = coordHashRng(s.tileNoiseSeed, x, y, 1) * 100;
            if (dens > s.tileNoiseDensity) continue;
            const pick = pickWeighted(s.tileNoiseItems, coordHashRng(s.tileNoiseSeed, x, y, 2));
            if (!pick) continue;
            const tp = s.tileProtoMap.get(pick.id);
            if (tp) batch.push({ x, y, tileProto: tp });
          }
        }
        placeTilesBatch(batch);
      } else if (s.activeTool === 'decal-noise' && s.decalNoiseItems.length > 0) {
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            const dens = coordHashRng(s.decalNoiseSeed, x, y, 11) * 100;
            if (dens > s.decalNoiseDensity) continue;
            const pick = pickWeighted(s.decalNoiseItems, coordHashRng(s.decalNoiseSeed, x, y, 12));
            if (!pick) continue;
            const dp = s.decalProtoMap.get(pick.id);
            if (!dp) continue;
            const angle =
              s.decalNoiseRotMode === 'cardinal'
                ? Math.floor(coordHashRng(s.decalNoiseSeed, x, y, 13) * 4) * 90
                : s.decalNoiseRotMode === 'free'
                  ? Math.floor(coordHashRng(s.decalNoiseSeed, x, y, 13) * 360)
                  : s.decalAngle;
            const dec: PlacedDecal = {
              uid: nextDecalUidRef.current++,
              id: dp.id,
              x,
              y,
              color: s.decalUseColor || dp.defaultCustomColor ? s.decalColor : '#FFFFFF',
              angle,
              zIndex: s.decalZIndex,
              cleanable: s.decalCleanable,
            };
            decalsRef.current.push(dec);
            recordOp({ kind: 'decal-add', dec });
          }
        }
      }
      commitStroke();
      syncCountsAndHistory();
      scheduleRender();
      return;
    }

    ps.panning = false;
    ps.painting = false;
    ps.erasing = false;
    commitStroke();
  }, [commitStroke, placeTilesBatch, placeEntityAt, placeDecalAt, recordOp, syncCountsAndHistory, scheduleRender]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      const oldZoom = camRef.current.zoom;
      const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
      const newZoom = Math.max(0.25, Math.min(5, oldZoom * factor));
      if (newZoom === oldZoom) return;

      const oldTilePx = 32 * oldZoom;
      const newTilePx = 32 * newZoom;
      const wx = camRef.current.x + (sx - rect.width / 2) / oldTilePx;
      const wy = camRef.current.y - (sy - rect.height / 2) / oldTilePx;
      camRef.current.zoom = newZoom;
      camRef.current.x = wx - (sx - rect.width / 2) / newTilePx;
      camRef.current.y = wy + (sy - rect.height / 2) / newTilePx;

      setZoomPercent(Math.round(newZoom * 100));
      computeHover(e.clientX, e.clientY);
      scheduleRender();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [computeHover, scheduleRender]);

  const bringF5Front = useCallback(() => {
    setF5Z(nextZRef.current++);
  }, []);
  const bringF6Front = useCallback(() => {
    setF6Z(nextZRef.current++);
  }, []);
  const bringF8Front = useCallback(() => {
    setF8Z(nextZRef.current++);
  }, []);
  const bringF9Front = useCallback(() => {
    setF9Z(nextZRef.current++);
  }, []);

  // Global keyboard shortcuts (F5 = Entity menu, F6 = Tile menu, F8 = Decal menu, R/Q = Rotate, G = Grid, T = Subfloor, E = Pick, Ctrl+Z/Y)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if (e.code === 'F5') {
        e.preventDefault();
        setShowF5((v) => {
          const next = !v;
          if (next) setF5Z(nextZRef.current++);
          return next;
        });
        return;
      }
      if (e.code === 'F6') {
        e.preventDefault();
        setShowF6((v) => {
          const next = !v;
          if (next) setF6Z(nextZRef.current++);
          return next;
        });
        return;
      }
      if (e.code === 'F8') {
        e.preventDefault();
        setShowF8((v) => {
          const next = !v;
          if (next) setF8Z(nextZRef.current++);
          return next;
        });
        return;
      }
      if (e.code === 'F9') {
        e.preventDefault();
        setShowF9((v) => {
          const next = !v;
          if (next) setF9Z(nextZRef.current++);
          return next;
        });
        return;
      }

      if (isTyping) return;

      if (e.code === 'Space') {
        spaceDownRef.current = true;
      }
      keysDownRef.current.add(e.code);

      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyC' && selectionRectRef.current) {
        e.preventDefault();
        copySelectionToClipboard();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyX' && selectionRectRef.current) {
        e.preventDefault();
        cutSelectionToClipboard();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyV' && stateRef.current.clipboard) {
        e.preventDefault();
        setActiveTool('paste');
        return;
      }
      if (e.code === 'Delete' && selectionRectRef.current) {
        e.preventDefault();
        deleteSelectionContents();
        return;
      }
      if (e.code === 'KeyR') {
        e.preventDefault();
        if (stateRef.current.activeTool === 'paste') rotateClipboard();
        else if (stateRef.current.activeTool === 'decal') setDecalAngle((a) => (a + 90) % 360);
        else setRotation((r) => (r + 1) % 4);
      } else if (e.code === 'KeyQ') {
        e.preventDefault();
        if (stateRef.current.activeTool === 'decal') setDecalAngle((a) => (a + 270) % 360);
        else setRotation((r) => (r + 3) % 4);
      } else if (e.code === 'KeyG') {
        setShowGrid((g) => !g);
      } else if (e.code === 'KeyT') {
        setShowSubfloor((s) => !s);
      } else if (e.code === 'KeyL') {
        setLayers((prev) => ({ ...prev, lightingEnabled: !prev.lightingEnabled }));
      } else if (e.code === 'KeyE') {
        setActiveTool((prev) => (prev === 'pick' ? (selectedEntity ? 'entity' : selectedTile ? 'tile' : 'none') : 'pick'));
      } else if (e.code === 'KeyU' && !e.ctrlKey && !e.metaKey) {
        setActiveTool((prev) => (prev === 'access' ? 'none' : 'access'));
      } else if (e.code === 'KeyV' && !e.ctrlKey && !e.metaKey) {
        if (e.shiftKey && hoveredEntityUidRef.current !== null) {
          openVvWindow({ kind: 'entity', uid: hoveredEntityUidRef.current });
        } else {
          setActiveTool((prev) => (prev === 'vv' ? 'none' : 'vv'));
        }
      } else if (e.code === 'KeyJ') {
        setActiveTool((prev) => {
          const next = prev === 'device-link' ? 'none' : 'device-link';
          if (next !== 'device-link') {
            setLinkSourceUid(null);
            linkSourceUidRef.current = null;
          }
          return next;
        });
      } else if (e.code === 'Escape') {
        setActiveTool('none');
        setLinkSourceUid(null);
        linkSourceUidRef.current = null;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDownRef.current = false;
      keysDownRef.current.delete(e.code);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleUndo, handleRedo, selectedEntity, selectedTile]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#030306]">
      {/* Full-viewport SS14 Space Canvas */}
      <canvas
        ref={canvasRef}
        className={`w-full h-full block ${
          spaceDownRef.current ? 'cursor-grab' : activeTool === 'pick' ? 'cursor-crosshair' : 'cursor-default'
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          hoverRef.current.inside = false;
          hoveredEntityUidRef.current = null;
          scheduleRender();
        }}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* Minimal SS14 NanoUI Top Bar */}
      <header className="fixed top-0 left-0 right-0 h-10 z-40 px-2.5 bg-[#1b1c22]/92 border-b border-[#383c54] backdrop-blur-md flex items-center justify-between gap-2">
        {/* Brand */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <Ss14LogoMark />
          <span className="text-[13px] font-semibold tracking-tight text-[#fff5ee] whitespace-nowrap">
            {t.appName}
          </span>
        </div>

        {/* Center mapping controls */}
        <nav className="flex items-center gap-1 min-w-0 shrink-0" aria-label={t.navAria}>
          <button
            type="button"
            onClick={() =>
              setShowF5((v) => {
                const next = !v;
                if (next) bringF5Front();
                return next;
              })
            }
            aria-pressed={showF5}
            className={`h-7 px-2 flex items-center gap-1 text-[11px] font-medium rounded-[2px] border transition-colors whitespace-nowrap active:scale-[0.97] ${
              showF5
                ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                : 'bg-[#2c2f42] hover:bg-[#3d415b] border-[#434763] text-[#d8dbe8]'
            }`}
          >
            <Blocks className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline">{t.entities}</span>
            <kbd className="font-mono-ss14 text-[9px] px-1 rounded-[2px] bg-black/30 text-[#e8dcc2]">F5</kbd>
          </button>

          <button
            type="button"
            onClick={() =>
              setShowF6((v) => {
                const next = !v;
                if (next) bringF6Front();
                return next;
              })
            }
            aria-pressed={showF6}
            className={`h-7 px-2 flex items-center gap-1 text-[11px] font-medium rounded-[2px] border transition-colors whitespace-nowrap active:scale-[0.97] ${
              showF6
                ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                : 'bg-[#2c2f42] hover:bg-[#3d415b] border-[#434763] text-[#d8dbe8]'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline">{t.tiles}</span>
            <kbd className="font-mono-ss14 text-[9px] px-1 rounded-[2px] bg-black/30 text-[#e8dcc2]">F6</kbd>
          </button>

          <button
            type="button"
            onClick={() =>
              setShowF8((v) => {
                const next = !v;
                if (next) bringF8Front();
                return next;
              })
            }
            aria-pressed={showF8}
            className={`h-7 px-2 flex items-center gap-1 text-[11px] font-medium rounded-[2px] border transition-colors whitespace-nowrap active:scale-[0.97] ${
              showF8
                ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                : 'bg-[#2c2f42] hover:bg-[#3d415b] border-[#434763] text-[#d8dbe8]'
            }`}
          >
            <Stamp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline">{t.decals}</span>
            <kbd className="font-mono-ss14 text-[9px] px-1 rounded-[2px] bg-black/30 text-[#e8dcc2]">F8</kbd>
          </button>

          <button
            type="button"
            onClick={() =>
              setShowF9((v) => {
                const next = !v;
                if (next) bringF9Front();
                return next;
              })
            }
            aria-pressed={showF9}
            title={t.toolsTitle}
            className={`h-7 px-2 flex items-center gap-1 text-[11px] font-medium rounded-[2px] border transition-colors whitespace-nowrap active:scale-[0.97] ${
              showF9
                ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                : 'bg-[#2c2f42] hover:bg-[#3d415b] border-[#434763] text-[#d8dbe8]'
            }`}
          >
            <Wrench className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden lg:inline">{t.tools}</span>
            <kbd className="font-mono-ss14 text-[9px] px-1 rounded-[2px] bg-black/30 text-[#e8dcc2]">F9</kbd>
          </button>

          <span className="w-px h-5 bg-[#383c54] mx-0.5 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={() => setRotation((r) => (r + 1) % 4)}
            title={t.rotateTitle}
            aria-label={t.rotateAria}
            className="h-7 px-1.5 flex items-center gap-1 text-[11px] rounded-[2px] bg-[#262938] hover:bg-[#363a50] border border-[#3c4059] text-[#d8dbe8] transition-colors whitespace-nowrap active:scale-[0.97]"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden lg:inline font-mono-ss14 text-[10px]">{rotation * 90}°</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveTool((prev) =>
                prev === 'pick' ? (selectedEntity ? 'entity' : selectedTile ? 'tile' : 'none') : 'pick'
              )
            }
            aria-pressed={activeTool === 'pick'}
            title={t.pickTitle}
            aria-label={t.pickAria}
            className={`h-7 w-7 flex items-center justify-center rounded-[2px] border transition-colors active:scale-[0.97] ${
              activeTool === 'pick'
                ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
            }`}
          >
            <Pipette className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveTool((prev) => {
                const next = prev === 'device-link' ? 'none' : 'device-link';
                if (next !== 'device-link') {
                  setLinkSourceUid(null);
                  linkSourceUidRef.current = null;
                }
                return next;
              })
            }
            aria-pressed={activeTool === 'device-link'}
            title={t.linkTitle}
            aria-label={t.linkAria}
            className={`h-7 w-7 flex items-center justify-center rounded-[2px] border transition-colors active:scale-[0.97] ${
              activeTool === 'device-link'
                ? 'bg-[#1f4f5c] border-[#00FFFF] text-[#d9ffff]'
                : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTool((prev) => (prev === 'access' ? 'none' : 'access'))}
            aria-pressed={activeTool === 'access'}
            title={t.accessTitle}
            aria-label={t.accessAria}
            className={`h-7 w-7 flex items-center justify-center rounded-[2px] border transition-colors active:scale-[0.97] ${
              activeTool === 'access'
                ? 'bg-[#4f3b18] border-[#f5b041] text-[#fff1cc]'
                : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#f5c26b]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTool((prev) => (prev === 'vv' ? 'none' : 'vv'))}
            aria-pressed={activeTool === 'vv'}
            title={t.vvTitle}
            aria-label={t.vvAria}
            className={`h-7 px-2 flex items-center justify-center gap-1 rounded-[2px] border text-[11px] font-mono-ss14 font-semibold transition-colors active:scale-[0.97] ${
              activeTool === 'vv'
                ? 'bg-[#4f4318] border-[#ffd966] text-[#fff6cc]'
                : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#ffd966]'
            }`}
          >
            <Bug className="w-3.5 h-3.5" aria-hidden="true" />
            <span>VV</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            aria-pressed={showGrid}
            title={t.gridTitle}
            aria-label={t.gridAria}
            className={`h-7 w-7 flex items-center justify-center rounded-[2px] border transition-colors active:scale-[0.97] ${
              showGrid
                ? 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#9fa4b8]'
            }`}
          >
            <Grid3x3 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setLayers((prev) => ({ ...prev, lightingEnabled: !prev.lightingEnabled }))}
            aria-pressed={layers.lightingEnabled}
            title={t.lightTitle}
            aria-label={t.lightAria}
            className={`h-7 w-7 flex items-center justify-center rounded-[2px] border transition-colors active:scale-[0.97] ${
              layers.lightingEnabled
                ? 'bg-[#4f4324] border-[#e6b812] text-[#ffd966]'
                : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#9fa4b8]'
            }`}
          >
            <Sun className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setShowSubfloor((s) => !s)}
            aria-pressed={showSubfloor}
            title={t.subfloorTitle}
            aria-label={t.subfloorAria}
            className={`h-7 px-1.5 flex items-center gap-1 text-[11px] rounded-[2px] border transition-colors whitespace-nowrap active:scale-[0.97] ${
              showSubfloor
                ? 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#9fa4b8]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">{t.subfloor}</span>
          </button>

          <span className="w-px h-5 bg-[#383c54] mx-1 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={handleUndo}
            disabled={historySizes.undo === 0}
            title={t.undoTitle}
            aria-label={t.undoAria}
            className="h-7 w-7 flex items-center justify-center rounded-[2px] bg-[#262938] hover:bg-[#363a50] disabled:opacity-35 disabled:pointer-events-none border border-[#3c4059] text-[#d8dbe8] transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={historySizes.redo === 0}
            title={t.redoTitle}
            aria-label={t.redoAria}
            className="h-7 w-7 flex items-center justify-center rounded-[2px] bg-[#262938] hover:bg-[#363a50] disabled:opacity-35 disabled:pointer-events-none border border-[#3c4059] text-[#d8dbe8] transition-colors"
          >
            <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </nav>

        {/* Right telemetry */}
        <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono-ss14 tabular-nums text-[#b6bcda]">
          <span className="hidden 2xl:inline text-[#8d93b0] whitespace-nowrap">
            {t.statsLine(counts.tiles, counts.decals, counts.entities)}
            {saveError ? (
              <span className="ml-2 text-[#ff7b7b]" title={`${t.saveErrorTitle}: ${saveError}`}>● {t.saveError}</span>
            ) : (
              savedNotice && <span className="ml-2 text-[#7ee08f]" title={t.savedTitle}>● {t.saved}</span>
            )}
          </span>
          <button
            type="button"
            onClick={() => setShowRenderModal(true)}
            disabled={counts.tiles === 0 && counts.decals === 0 && counts.entities === 0 && gridsSummary.length === 0}
            title={t.renderTitle}
            aria-label={t.renderAria}
            className="h-7 px-1.5 flex items-center gap-1 rounded-[2px] border border-[#4a5275] bg-[#242a3d] hover:bg-[#323a54] disabled:opacity-35 disabled:pointer-events-none text-[10px] font-mono-ss14 text-[#b8d0ff] transition-colors shrink-0"
          >
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">{t.renderButton}</span>
          </button>
          <button
            type="button"
            onClick={() => setMapIOMode('export')}
            title={t.yamlTitle}
            aria-label={t.yamlAria}
            className="h-7 px-1.5 flex items-center gap-1 rounded-[2px] border border-[#4a5275] bg-[#242a3d] hover:bg-[#323a54] text-[10px] font-mono-ss14 text-[#b8d0ff] transition-colors shrink-0"
          >
            <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">YAML</span>
          </button>
          <button
            type="button"
            onClick={handleClearMap}
            disabled={counts.tiles === 0 && counts.decals === 0 && counts.entities === 0}
            title={clearConfirm ? t.clearConfirmTitle : t.clearMap}
            aria-label={t.clearMap}
            className={`h-7 px-1.5 flex items-center gap-1 rounded-[2px] border text-[10px] transition-colors disabled:opacity-30 disabled:pointer-events-none ${
              clearConfirm
                ? 'bg-[#ab3232] border-[#ff6b6b] text-[#fff5ee]'
                : 'bg-[#262938] hover:bg-[#4f2626] border-[#3c4059] text-[#b6bcda] hover:text-[#ffb4b4]'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            {clearConfirm && <span>{t.clearConfirm}</span>}
          </button>
          <span className="px-1.5 py-0.5 rounded-[2px] bg-[#13141a] border border-[#333850]">
            {cursorCoords.x}, {cursorCoords.y}
          </span>
          <span className="hidden md:inline px-1.5 py-0.5 rounded-[2px] bg-[#13141a] border border-[#333850]">
            {zoomPercent}%
          </span>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            title={t.settingsTitle}
            aria-label={t.settingsTitle}
            className="h-7 w-7 flex items-center justify-center rounded-[2px] bg-[#262938] hover:bg-[#363a50] border border-[#3c4059] text-[#d8dbe8] transition-colors"
          >
            <Settings className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => loadIndex(true)}
            disabled={reloading || needsSetup}
            title={t.reloadTitle}
            aria-label={t.reloadTitle}
            className="h-7 w-7 flex items-center justify-center rounded-[2px] bg-[#262938] hover:bg-[#363a50] disabled:opacity-50 border border-[#3c4059] text-[#d8dbe8] transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${reloading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Loading / Error / Setup overlays */}
      {loading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06070c]/85 backdrop-blur-sm">
          <div className="ss14-window px-6 py-5 rounded-[4px] flex flex-col items-center gap-3 max-w-sm text-center">
            <Ss14LogoMark />
            <div className="text-[14px] font-semibold text-[#fff5ee]">
              {t.loadingTitle}
            </div>
            <div className="text-[12px] text-[#9fa4b8]">
              {t.loadingDesc}
            </div>
          </div>
        </div>
      )}

      {(needsSetup || showSettings) && !loading && (
        <SetupModal
          isFirstRun={needsSetup}
          initialPath={ss14Config.ss14Root}
          initialLocale={ss14Config.locale}
          initialLocales={ss14Config.availableLocales}
          uiLang={uiLang}
          onUiLangChange={setUiLang}
          onSaved={(cfg) => {
            setSs14Config(cfg);
            setNeedsSetup(false);
            setShowSettings(false);
            loadIndex(false);
          }}
          onClose={needsSetup ? undefined : () => setShowSettings(false)}
        />
      )}

      {error && !needsSetup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06070c]/85 backdrop-blur-sm p-4">
          <div className="ss14-window px-6 py-5 rounded-[4px] flex flex-col items-center gap-3 max-w-md text-center border-[#ab3232]">
            <div className="text-[14px] font-semibold text-[#ff9090]">{t.errorTitle}</div>
            <div className="text-[12px] text-[#d0d3e2] font-mono-ss14 break-all">{error}</div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="h-8 px-4 rounded-[2px] bg-[#2c2f42] hover:bg-[#3d415b] border border-[#464966] text-[12px] text-[#fff5ee]"
              >
                {t.openSettings}
              </button>
              <button
                type="button"
                onClick={() => loadIndex(true)}
                className="h-8 px-4 rounded-[2px] bg-[#3a3d54] hover:bg-[#4f5373] border border-[#565b7d] text-[12px] text-[#fff5ee]"
              >
                {t.retry}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating F5 Entity Spawn Window */}
      {index && showF5 && (
        <EntitySpawnWindow
          uiLang={uiLang}
          entities={index.entities}
          selectedId={selectedEntity?.id ?? null}
          eraseMode={activeTool === 'erase-entity'}
          replaceMode={replaceMode}
          placementMode={placementMode}
          pipeColor={pipeColor}
          pipeLayer={pipeLayer}
          pipeAutoShape={pipeAutoShape}
          selectedIsPipe={Boolean(selectedEntity?.isPipe)}
          favorites={favEntities}
          onToggleFavorite={toggleFavEntity}
          zIndex={f5Z}
          onFocus={bringF5Front}
          onClose={() => setShowF5(false)}
          onSelect={(proto) => {
            setSelectedEntity(proto);
            if (proto.isPipe && proto.pipeColor) setPipeColor(proto.pipeColor);
            setActiveTool('entity');
          }}
          onToggleErase={() =>
            setActiveTool((prev) =>
              prev === 'erase-entity' ? (selectedEntity ? 'entity' : 'none') : 'erase-entity'
            )
          }
          onToggleReplace={() => setReplaceMode((v) => !v)}
          onPlacementModeChange={setPlacementMode}
          onPipeColorChange={setPipeColor}
          onPipeLayerChange={setPipeLayer}
          onTogglePipeAutoShape={() => setPipeAutoShape((v) => !v)}
        />
      )}

      {/* Floating F6 Tile Spawn Window */}
      {index && showF6 && (
        <TileSpawnWindow
          uiLang={uiLang}
          tiles={index.tiles}
          selectedId={selectedTile?.id ?? null}
          eraseMode={activeTool === 'erase-tile'}
          brushSize={tileBrushSize}
          favorites={favTiles}
          onToggleFavorite={toggleFavTile}
          zIndex={f6Z}
          onFocus={bringF6Front}
          onClose={() => setShowF6(false)}
          onSelect={(tile) => {
            setSelectedTile(tile);
            setActiveTool('tile');
          }}
          onToggleErase={() =>
            setActiveTool((prev) =>
              prev === 'erase-tile' ? (selectedTile ? 'tile' : 'none') : 'erase-tile'
            )
          }
          onBrushSizeChange={setTileBrushSize}
        />
      )}

      {/* Floating F8 Decal Spawn Window */}
      {index && showF8 && (
        <DecalSpawnWindow
          uiLang={uiLang}
          decals={index.decals}
          palettes={index.palettes}
          selectedId={selectedDecal?.id ?? null}
          eraseMode={activeTool === 'erase-decal'}
          decalColor={decalColor}
          decalUseColor={decalUseColor}
          decalSnap={decalSnap}
          decalAngle={decalAngle}
          decalZIndex={decalZIndex}
          decalCleanable={decalCleanable}
          favorites={favDecals}
          onToggleFavorite={toggleFavDecal}
          zIndex={f8Z}
          onFocus={bringF8Front}
          onClose={() => setShowF8(false)}
          onSelect={(dec) => {
            setSelectedDecal(dec);
            if (dec.defaultCustomColor) setDecalUseColor(true);
            setActiveTool('decal');
          }}
          onToggleErase={() =>
            setActiveTool((prev) =>
              prev === 'erase-decal' ? (selectedDecal ? 'decal' : 'none') : 'erase-decal'
            )
          }
          onColorChange={setDecalColor}
          onToggleUseColor={() => setDecalUseColor((v) => !v)}
          onToggleSnap={() => setDecalSnap((v) => !v)}
          onAngleChange={setDecalAngle}
          onZIndexChange={setDecalZIndex}
          onToggleCleanable={() => setDecalCleanable((v) => !v)}
        />
      )}

      {/* Floating F9 Mapping Tools Window */}
      {index && showF9 && (
        <ToolsWindow
          uiLang={uiLang}
          activeTab={toolsTab}
          onTabChange={setToolsTab}
          activeTool={activeTool}
          onSetTool={setActiveTool}
          shapeKind={shapeKind}
          onShapeKindChange={setShapeKind}
          shapeTarget={shapeTarget}
          onShapeTargetChange={setShapeTarget}
          selectedTile={selectedTile}
          selectedEntity={selectedEntity}
          selectedDecal={selectedDecal}
          tileNoiseItems={tileNoiseItems}
          onTileNoiseItemsChange={setTileNoiseItems}
          tileNoiseDensity={tileNoiseDensity}
          onTileNoiseDensityChange={setTileNoiseDensity}
          tileNoiseSeed={tileNoiseSeed}
          onTileNoiseSeedChange={setTileNoiseSeed}
          tileProtoMap={tileProtoMap}
          decalNoiseItems={decalNoiseItems}
          onDecalNoiseItemsChange={setDecalNoiseItems}
          decalNoiseDensity={decalNoiseDensity}
          onDecalNoiseDensityChange={setDecalNoiseDensity}
          decalNoiseSeed={decalNoiseSeed}
          onDecalNoiseSeedChange={setDecalNoiseSeed}
          decalNoiseRotMode={decalNoiseRotMode}
          onDecalNoiseRotModeChange={setDecalNoiseRotMode}
          decalProtoMap={decalProtoMap}
          decalColor={decalColor}
          decalUseColor={decalUseColor}
          autoDecalMode={autoDecalMode}
          onAutoDecalModeChange={setAutoDecalMode}
          autoDecalPresetId={autoDecalPresetId}
          onAutoDecalPresetIdChange={setAutoDecalPresetId}
          autoDecalColor={autoDecalColor}
          onAutoDecalColorChange={setAutoDecalColor}
          autoDecalBoundary={autoDecalBoundary}
          onAutoDecalBoundaryChange={setAutoDecalBoundary}
          autoDecalWearStyle={autoDecalWearStyle}
          onAutoDecalWearStyleChange={setAutoDecalWearStyle}
          autoDecalWearDensity={autoDecalWearDensity}
          onAutoDecalWearDensityChange={setAutoDecalWearDensity}
          autoDecalWearSeed={autoDecalWearSeed}
          onAutoDecalWearSeedChange={setAutoDecalWearSeed}
          hasSelection={Boolean(selectionRect)}
          selectionCounts={selectionCounts}
          clipboard={clipboard}
          onCopySelection={copySelectionToClipboard}
          onCutSelection={cutSelectionToClipboard}
          onDeleteSelection={deleteSelectionContents}
          onClearSelection={() => setSelectionRect(null)}
          onRotateClipboard={rotateClipboard}
          copiedComp={copiedComp}
          compApplyMask={compApplyMask}
          onCompApplyMaskChange={setCompApplyMask}
          layers={layers}
          onLayersChange={setLayers}
          parallaxes={index.parallaxes ?? []}
          activeParallaxId={activeParallaxId}
          onParallaxChange={(id) => {
            setActiveParallaxId(id);
            try {
              localStorage.setItem('ss14-mapper-parallax', id);
            } catch {
              // ignore
            }
            const found = (index.parallaxes ?? []).find((p) => p.id === id);
            if (found) {
              parallaxRef.current.setParallax(found.id, found.layers, true);
              scheduleRender();
            }
          }}
          grids={gridsSummary}
          activeGridUid={activeGridUid}
          onSelectGrid={handleSelectGrid}
          onAddGrid={handleAddGrid}
          autoMergeOnBridge={autoMergeOnBridge}
          onToggleAutoMergeOnBridge={() => setAutoMergeOnBridge((v) => !v)}
          onUpdateGrid={handleUpdateGrid}
          onDeleteGrid={handleDeleteGrid}
          onOpenGridVv={(uid) => openVvWindow({ kind: 'grid', uid })}
          zIndex={f9Z}
          onFocus={bringF9Front}
          onClose={() => setShowF9(false)}
        />
      )}

      {/* SS14 YAML v7 Export / Import Modal */}
      {index && mapIOMode && (
        <MapIOModal
          uiLang={uiLang}
          mode={mapIOMode}
          onModeChange={setMapIOMode}
          grids={(() => {
            flushActiveGridToList();
            return gridsListRef.current;
          })()}
          activeGridUid={activeGridUid}
          activeParallaxId={activeParallaxId}
          mapExtraComponents={mapExtraComponentsRef.current}
          linkedPortsFormat={index.linkedPortsFormat}
          decalFormat={index.decalFormat}
          entityProtos={entityProtoMap}
          tileProtos={tileProtoMap}
          onImportComplete={handleImportMapComplete}
          onClose={() => setMapIOMode(null)}
        />
      )}

      {/* High-Resolution Map Image Render Modal */}
      {index && showRenderModal && (
        <RenderMapModal
          uiLang={uiLang}
          grids={(() => {
            flushActiveGridToList();
            return gridsListRef.current;
          })()}
          activeGridUid={activeGridUid}
          initialLayers={layers}
          initialShowGrid={showGrid}
          initialShowSubfloor={showSubfloor}
          parallax={parallaxRef.current}
          tileProtos={tileProtoMap}
          decalProtos={decalProtoMap}
          entityProtos={entityProtoMap}
          worldVersion={worldVersionRef.current}
          onClose={() => setShowRenderModal(false)}
        />
      )}

      {/* 1:1 SS14 Net#Link ™ Device Linking Modal */}
      {index && linkModalPair && (() => {
        const srcEnt = entitiesRef.current.find((e) => e.uid === linkModalPair.sourceUid);
        const snkEnt = entitiesRef.current.find((e) => e.uid === linkModalPair.sinkUid);
        const srcProto = srcEnt ? entityProtoMap.get(srcEnt.protoId) : undefined;
        const snkProto = snkEnt ? entityProtoMap.get(snkEnt.protoId) : undefined;
        if (!srcEnt || !snkEnt || !srcProto || !snkProto) return null;
        const srcPortMap = new Map((index.sourcePorts ?? []).map((p) => [p.id, p]));
        const snkPortMap = new Map((index.sinkPorts ?? []).map((p) => [p.id, p]));
        const commitEntitiesUpdate = (nextSrc: PlacedEntity, nextSnk?: PlacedEntity) => {
          const sIdx = entitiesRef.current.findIndex((e) => e.uid === nextSrc.uid);
          if (sIdx >= 0) entitiesRef.current[sIdx] = nextSrc;
          if (nextSnk) {
            const kIdx = entitiesRef.current.findIndex((e) => e.uid === nextSnk.uid);
            if (kIdx >= 0) entitiesRef.current[kIdx] = nextSnk;
          }
          rebuildEntitySpatialIndex();
          worldVersionRef.current += 1;
          setLinkRev((v) => v + 1);
          scheduleSaveMap();
          scheduleRender();
        };
        return (
          <DeviceLinkModal
            key={`${linkModalPair.sourceUid}-${linkModalPair.sinkUid}-${linkRev}`}
            uiLang={uiLang}
            sourceEnt={srcEnt}
            sinkEnt={snkEnt}
            sourceProto={srcProto}
            sinkProto={snkProto}
            sourcePortProtos={srcPortMap}
            sinkPortProtos={snkPortMap}
            onToggleLink={(srcPort, sinkPort) => {
              const { source, added } = toggleEntityLink(srcEnt, snkEnt, srcPort, sinkPort, index.linkedPortsFormat);
              commitEntitiesUpdate(source, added ? ensureSinkComponent(snkEnt) : undefined);
            }}
            onClearLinks={() => {
              commitEntitiesUpdate(clearEntityLinks(srcEnt, snkEnt, index.linkedPortsFormat));
            }}
            onLinkDefaults={(defaults) => {
              const nextSrc = applyDefaultLinks(srcEnt, snkEnt, defaults, index.linkedPortsFormat);
              commitEntitiesUpdate(nextSrc, defaults.length > 0 ? ensureSinkComponent(snkEnt) : undefined);
            }}
            onClose={() => setLinkModalPair(null)}
          />
        );
      })()}

      {/* Floating RobustToolbox-style View Variables Windows (supports multiple open simultaneously!) */}
      {index && vvWindows.map((win) => {
        const activeGrid = gridsListRef.current.find((g) => g.uid === activeGridUidRef.current) ?? null;
        const gridTarget =
          win.target.kind === 'grid'
            ? gridsListRef.current.find((g) => g.uid === win.target.uid) ?? null
            : activeGrid;
        const entTarget =
          win.target.kind === 'entity'
            ? entitiesRef.current.find((e) => e.uid === win.target.uid) ?? null
            : null;
        const entProto = entTarget ? entityProtoMap.get(entTarget.protoId) ?? null : null;
        return (
          <ViewVariablesWindow
            key={win.id}
            uiLang={uiLang}
            target={win.target}
            grid={gridTarget}
            entity={entTarget}
            entityProto={entProto}
            allEntities={entitiesRef.current}
            entityProtoMap={entityProtoMap}
            componentCatalog={vvCatalog}
            onEnsureCatalog={ensureVvCatalog}
            onUpdateEntity={(prev, next) => {
              const idx = entitiesRef.current.findIndex((e) => e.uid === prev.uid);
              if (idx < 0) return;
              unindexEntityFromTile(entitiesRef.current[idx]);
              entitiesRef.current[idx] = next;
              indexEntityIntoTile(next);
              recordOp({
                kind: 'entity-replace',
                uid: prev.uid,
                prev: {
                  ...prev,
                  rawComponents: prev.rawComponents ? JSON.parse(JSON.stringify(prev.rawComponents)) : undefined,
                  missingComponents: prev.missingComponents ? [...prev.missingComponents] : undefined,
                },
                next: {
                  ...next,
                  rawComponents: next.rawComponents ? JSON.parse(JSON.stringify(next.rawComponents)) : undefined,
                  missingComponents: next.missingComponents ? [...next.missingComponents] : undefined,
                },
              });
              syncCountsAndHistory();
              scheduleRender();
            }}
            onDeleteEntity={(uid) => {
              const idx = entitiesRef.current.findIndex((e) => e.uid === uid);
              if (idx < 0) return;
              const [removed] = entitiesRef.current.splice(idx, 1);
              unindexEntityFromTile(removed);
              recordOp({ kind: 'entity-remove', ent: removed });
              syncCountsAndHistory();
              scheduleRender();
            }}
            onUpdateGrid={(uid, patch) => {
              const g = gridsListRef.current.find((x) => x.uid === uid);
              if (!g) return;
              Object.assign(g, patch);
              refreshGridsSummary();
              worldVersionRef.current += 1;
              scheduleSaveMap();
              scheduleRender();
            }}
            onOpenEntityVv={(uid) => openVvWindow({ kind: 'entity', uid })}
            onOpenLinkTool={(srcUid) => {
              setLinkSourceUid(srcUid);
              linkSourceUidRef.current = srcUid;
              setActiveTool('device-link');
              scheduleRender();
            }}
            onOpenAccessConfigurator={(uid) => setAccessTargetUid(uid)}
            initialX={win.x}
            initialY={win.y}
            zIndex={win.z}
            onFocus={() => focusVvWindow(win.id)}
            onClose={() => setVvWindows((prev) => prev.filter((w) => w.id !== win.id))}
          />
        );
      })}

      {/* SS14 Access Configurator Modal (AccessReader OR-of-ANDs editor) */}
      {index && accessTargetUid !== null && (() => {
        const ent = entitiesRef.current.find((e) => e.uid === accessTargetUid);
        if (!ent) return null;
        const proto = entityProtoMap.get(ent.protoId) ?? null;
        const applyAccessUpdate = (nextEnt: PlacedEntity) => {
          const idx = entitiesRef.current.findIndex((e) => e.uid === ent.uid);
          if (idx < 0) return;
          const prev = ent;
          entitiesRef.current[idx] = nextEnt;
          recordOp({
            kind: 'entity-replace',
            uid: prev.uid,
            prev: {
              ...prev,
              rawComponents: prev.rawComponents ? JSON.parse(JSON.stringify(prev.rawComponents)) : undefined,
              missingComponents: prev.missingComponents ? [...prev.missingComponents] : undefined,
            },
            next: {
              ...nextEnt,
              rawComponents: nextEnt.rawComponents ? JSON.parse(JSON.stringify(nextEnt.rawComponents)) : undefined,
              missingComponents: nextEnt.missingComponents ? [...nextEnt.missingComponents] : undefined,
            },
          });
          setLinkRev((v) => v + 1);
          syncCountsAndHistory();
          scheduleRender();
        };
        return (
          <AccessConfiguratorModal
            key={ent.uid}
            uiLang={uiLang}
            entity={ent}
            proto={proto}
            accessLevels={index.accessLevels ?? []}
            accessGroups={index.accessGroups ?? []}
            copiedAccess={copiedAccess}
            onCopyAccess={(g) => setCopiedAccess(g.map((x) => [...x]))}
            onChangeAccess={(nextGroups) => applyAccessUpdate(setEntityAccessGroups(ent, nextGroups, proto))}
            onResetOverride={() => applyAccessUpdate(resetEntityAccessOverride(ent))}
            onClose={() => setAccessTargetUid(null)}
          />
        );
      })()}

      {/* Active Tool Status Chip (bottom-center/right, out of F5's way) */}
      <div className="fixed bottom-3 right-3 z-30 flex items-center gap-2 px-3 py-1.5 rounded-[3px] bg-[#1b1c22]/90 border border-[#383c54] backdrop-blur-md text-[11px] text-[#cfd4e8] max-w-[90vw]">
        {activeTool === 'entity' && selectedEntity ? (
          <>
            <EntityIcon proto={selectedEntity} size={22} />
            <span className="font-medium text-[#fff5ee] truncate max-w-[200px]">{selectedEntity.name}</span>
            <span className="text-[#8d93b0] hidden sm:inline">· {t.rotLabels[rotation]}</span>
          </>
        ) : activeTool === 'decal' && selectedDecal ? (
          <>
            <DecalIcon
              decal={selectedDecal}
              color={decalUseColor || selectedDecal.defaultCustomColor ? decalColor : '#FFFFFF'}
              size={22}
            />
            <span className="font-medium font-mono-ss14 text-[#fff5ee] truncate max-w-[200px]">{selectedDecal.id}</span>
            <span className="text-[#8d93b0] font-mono-ss14">{decalAngle}° · Z:{decalZIndex}</span>
          </>
        ) : activeTool === 'tile' && selectedTile ? (
          <>
            <TileIcon tile={selectedTile} size={22} />
            <span className="font-medium text-[#fff5ee] truncate max-w-[200px]">{selectedTile.name}</span>
            <span className="text-[#8d93b0] font-mono-ss14">{tileBrushSize}×{tileBrushSize}</span>
          </>
        ) : activeTool === 'erase-decal' ? (
          <span className="text-[#ff9c9c] font-medium">{t.statusEraseDecal}</span>
        ) : activeTool === 'erase-entity' ? (
          <span className="text-[#ff9c9c] font-medium">{t.statusEraseEntity}</span>
        ) : activeTool === 'erase-tile' ? (
          <span className="text-[#ff9c9c] font-medium">{t.statusEraseTile}</span>
        ) : activeTool === 'pick' ? (
          <span className="text-[#91e8a1] font-medium">{t.statusPick}</span>
        ) : activeTool === 'shape' ? (
          <span className="text-[#a8c8ff] font-medium">{t.statusShape}</span>
        ) : activeTool === 'flood-fill' ? (
          <span className="text-[#ffd966] font-medium">{t.statusFlood}</span>
        ) : activeTool === 'tile-noise' ? (
          <span className="text-[#ffd966] font-medium">{t.statusTileNoise}</span>
        ) : activeTool === 'decal-noise' ? (
          <span className="text-[#8dd4ff] font-medium">{t.statusDecalNoise}</span>
        ) : activeTool === 'auto-decal-brush' ? (
          <span className="text-[#8df0b4] font-medium">{t.statusAutoDecalBrush}</span>
        ) : activeTool === 'auto-decal-trim' ? (
          <span className="text-[#ffd966] font-medium">{t.statusAutoDecalTrim}</span>
        ) : activeTool === 'auto-decal-wear' ? (
          <span className="text-[#ffaa70] font-medium">{t.statusAutoDecalWear}</span>
        ) : activeTool === 'select' ? (
          <span className="text-[#ffd966] font-medium">{t.statusSelect}</span>
        ) : activeTool === 'paste' && clipboard ? (
          <span className="text-[#91e8a1] font-medium">{t.statusPaste(clipboard.width, clipboard.height)}</span>
        ) : activeTool === 'comp-copy' ? (
          <span className="text-[#8dd4ff] font-medium">{t.statusCompCopy}</span>
        ) : activeTool === 'comp-apply' ? (
          <span className="text-[#91e8a1] font-medium">{t.statusCompApply}</span>
        ) : activeTool === 'access' ? (
          <span className="text-[#f5c26b] font-medium">{t.statusAccessPick}</span>
        ) : activeTool === 'vv' ? (
          <span className="text-[#ffd966] font-medium">{t.statusVvPick}</span>
        ) : activeTool === 'device-link' ? (
          <span className="text-[#52e6ff] font-medium">
            {linkSourceUid !== null
              ? (() => {
                  const ent = entitiesRef.current.find((e) => e.uid === linkSourceUid);
                  const proto = ent ? entityProtoMap.get(ent.protoId) : undefined;
                  return t.statusLinkPickSink(proto?.name ?? `#${linkSourceUid}`);
                })()
              : t.statusLinkPickSource}
          </span>
        ) : (
          <span className="text-[#9fa4b8]">
            {t.statusIdle}
          </span>
        )}
      </div>
    </div>
  );
}
