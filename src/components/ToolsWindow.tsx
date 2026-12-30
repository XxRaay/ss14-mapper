import React, { useState } from 'react';
import {
  BoxSelect,
  Check,
  Circle,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Dices,
  Eye,
  EyeOff,
  Minus,
  PaintBucket,
  Plus,
  RotateCw,
  Scissors,
  ShieldAlert,
  Sliders,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Wand2,
  Wind,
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
  ParallaxProto,
  TileProto,
  ToolPanelTab,
} from '../types/ss14.ts';
import type { ShapeKind } from '../engine/shapes.ts';
import {
  AUTO_TRIM_PRESETS,
  getAutoTrimPreset,
  isPresetAvailable,
  type AutoTrimBoundary,
  type AutoTrimMode,
  type AutoWearStyle,
} from '../engine/autoDecal.ts';
import { FloatingWindow } from './FloatingWindow.tsx';
import { DecalIcon, EntityIcon, TileIcon } from './SpritePreview.tsx';
import { getMessages, type UiLang } from '../i18n.ts';

const SHAPE_OPTIONS: Array<{ kind: ShapeKind; icon: React.ReactNode }> = [
  { kind: 'rect-fill', icon: <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" /> },
  { kind: 'rect-outline', icon: <Square className="w-3.5 h-3.5" aria-hidden="true" /> },
  { kind: 'line', icon: <Minus className="w-3.5 h-3.5 -rotate-45" aria-hidden="true" /> },
  { kind: 'circle-fill', icon: <Circle className="w-3.5 h-3.5 fill-current" aria-hidden="true" /> },
  { kind: 'circle-outline', icon: <Circle className="w-3.5 h-3.5" aria-hidden="true" /> },
];

export interface CompApplyMask {
  rotation: boolean;
  color: boolean;
  layerOrZ: boolean;
  cleanable: boolean;
}

interface ToolsWindowProps {
  uiLang: UiLang;
  activeTab: ToolPanelTab;
  onTabChange: (tab: ToolPanelTab) => void;
  activeTool: ActiveTool;
  onSetTool: (tool: ActiveTool) => void;
  // Shapes
  shapeKind: ShapeKind;
  onShapeKindChange: (kind: ShapeKind) => void;
  shapeTarget: 'tile' | 'entity' | 'decal';
  onShapeTargetChange: (target: 'tile' | 'entity' | 'decal') => void;
  selectedTile: TileProto | null;
  selectedEntity: EntityProto | null;
  selectedDecal: DecalProto | null;
  // Tile Noise
  tileNoiseItems: NoiseTileItem[];
  onTileNoiseItemsChange: (items: NoiseTileItem[]) => void;
  tileNoiseDensity: number;
  onTileNoiseDensityChange: (v: number) => void;
  tileNoiseSeed: number;
  onTileNoiseSeedChange: (v: number) => void;
  tileProtoMap: Map<string, TileProto>;
  // Decal Noise
  decalNoiseItems: NoiseDecalItem[];
  onDecalNoiseItemsChange: (items: NoiseDecalItem[]) => void;
  decalNoiseDensity: number;
  onDecalNoiseDensityChange: (v: number) => void;
  decalNoiseSeed: number;
  onDecalNoiseSeedChange: (v: number) => void;
  decalNoiseRotMode: 'fixed' | 'cardinal' | 'free';
  onDecalNoiseRotModeChange: (m: 'fixed' | 'cardinal' | 'free') => void;
  decalProtoMap: Map<string, DecalProto>;
  decalColor: string;
  decalUseColor: boolean;
  // Auto-decaling
  autoDecalMode: AutoTrimMode;
  onAutoDecalModeChange: (m: AutoTrimMode) => void;
  autoDecalPresetId: string;
  onAutoDecalPresetIdChange: (id: string) => void;
  autoDecalColor: string;
  onAutoDecalColorChange: (c: string) => void;
  autoDecalBoundary: AutoTrimBoundary;
  onAutoDecalBoundaryChange: (b: AutoTrimBoundary) => void;
  autoDecalWearStyle: AutoWearStyle;
  onAutoDecalWearStyleChange: (s: AutoWearStyle) => void;
  autoDecalWearDensity: number;
  onAutoDecalWearDensityChange: (v: number) => void;
  autoDecalWearSeed: number;
  onAutoDecalWearSeedChange: (v: number) => void;
  // Clipboard
  hasSelection: boolean;
  selectionCounts: { w: number; h: number; tiles: number; decals: number; entities: number } | null;
  clipboard: ClipboardData | null;
  onCopySelection: () => void;
  onCutSelection: () => void;
  onDeleteSelection: () => void;
  onClearSelection: () => void;
  onRotateClipboard: () => void;
  // Components copy
  copiedComp: CopiedComponentData | null;
  compApplyMask: CompApplyMask;
  onCompApplyMaskChange: (mask: CompApplyMask) => void;
  // Layers & Airtight overlay
  layers: LayerVisibility;
  onLayersChange: (next: LayerVisibility) => void;
  parallaxes: ParallaxProto[];
  activeParallaxId: string;
  onParallaxChange: (id: string) => void;
  // Multi-grid management
  grids: Array<MapGridMeta & { tileCount: number; decalCount: number; entityCount: number }>;
  activeGridUid: number;
  onSelectGrid: (uid: number) => void;
  onAddGrid: () => void;
  autoMergeOnBridge: boolean;
  onToggleAutoMergeOnBridge: () => void;
  onUpdateGrid: (uid: number, patch: Partial<MapGridMeta>) => void;
  onDeleteGrid: (uid: number) => void;
  onOpenGridVv?: (uid: number) => void;
  zIndex: number;
  onFocus: () => void;
  onClose: () => void;
}

const TAB_IDS: ToolPanelTab[] = [
  'shapes',
  'tile-noise',
  'decal-noise',
  'auto-decal',
  'clipboard',
  'components',
  'layers',
  'grids',
];

const LAYER_KEYS: Array<keyof LayerVisibility> = [
  'tiles',
  'decals',
  'walls',
  'windows',
  'doors',
  'power',
  'pipes',
  'furniture',
  'other',
];

export function ToolsWindow(props: ToolsWindowProps) {
  const t = getMessages(props.uiLang);
  const [yamlCopied, setYamlCopied] = useState(false);

  const addTileToNoise = () => {
    if (!props.selectedTile || props.selectedTile.isSpace) return;
    if (props.tileNoiseItems.some((it) => it.id === props.selectedTile!.id)) return;
    props.onTileNoiseItemsChange([...props.tileNoiseItems, { id: props.selectedTile.id, weight: 1 }]);
  };

  const addDecalToNoise = () => {
    if (!props.selectedDecal) return;
    if (props.decalNoiseItems.some((it) => it.id === props.selectedDecal!.id)) return;
    props.onDecalNoiseItemsChange([...props.decalNoiseItems, { id: props.selectedDecal.id, weight: 1 }]);
  };

  const copyYamlSnippet = async () => {
    const c = props.copiedComp;
    if (!c) return;
    let lines: string[] = [];
    if (c.kind === 'entity') {
      lines = [
        `- proto: ${c.protoId}`,
        `  entities:`,
        `  - components:`,
        `    - type: Transform`,
        `      rot: ${c.rotation * 90}deg`,
      ];
      if (c.color) lines.push(`    - type: AtmosPipeColor`, `      color: "${c.color}"`);
      if (c.pipeLayer !== undefined) lines.push(`    # pipeLayer: ${c.pipeLayer + 1}`);
      if (c.smoothKey) lines.push(`    # IconSmooth: key=${c.smoothKey}, mode=${c.smoothMode}`);
    } else if (c.kind === 'decal') {
      lines = [
        `- id: ${c.protoId}`,
        `  color: "${c.color ?? '#FFFFFF'}"`,
        `  angle: ${c.rotation}deg`,
        `  zIndex: ${c.zIndex ?? 0}`,
        `  cleanable: ${Boolean(c.cleanable)}`,
      ];
    } else {
      lines = [`- tile: ${c.protoId}`, `  variant: ${c.variant ?? 0}`];
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setYamlCopied(true);
      setTimeout(() => setYamlCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <FloatingWindow
      title={t.winTools}
      hotkeyLabel="F9"
      closeLabel={t.closeWindowAria}
      initialX={Math.max(12, Math.min(window.innerWidth - 336, 16))}
      initialY={Math.max(54, window.innerHeight - 410)}
      initialWidth={Math.min(352, Math.max(280, window.innerWidth - 20))}
      initialHeight={365}
      minWidth={272}
      minHeight={280}
      zIndex={props.zIndex}
      onFocus={props.onFocus}
      onClose={props.onClose}
    >
      {/* Tab bar */}
      <div className="px-1.5 pt-1.5 pb-1 border-b border-[#2e3144] flex flex-wrap gap-1 bg-[#17181f] shrink-0">
        {TAB_IDS.map((id) => {
          const active = props.activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => props.onTabChange(id)}
              className={`px-2 py-1 text-[11px] font-medium rounded-[2px] border whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                  : 'bg-[#232531] hover:bg-[#313447] border-[#34384e] text-[#a6acc4]'
              }`}
            >
              {t.toolTabs[id]}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto ss14-scroll p-2.5 flex flex-col gap-2.5 text-[12px]">
        {/* === SHAPES === */}
        {props.activeTab === 'shapes' && (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              {SHAPE_OPTIONS.map((opt) => {
                const active = props.activeTool === 'shape' && props.shapeKind === opt.kind;
                return (
                  <button
                    key={opt.kind}
                    type="button"
                    onClick={() => {
                      props.onShapeKindChange(opt.kind);
                      props.onSetTool('shape');
                    }}
                    className={`h-8 px-2 flex items-center gap-1.5 text-[11px] rounded-[2px] border transition-colors ${
                      active
                        ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                        : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
                    }`}
                  >
                    {opt.icon}
                    <span className="truncate">{t.shapeLabels[opt.kind]}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => props.onSetTool('flood-fill')}
                title={t.floodFillTitle}
                className={`h-8 px-2 flex items-center gap-1.5 text-[11px] rounded-[2px] border transition-colors ${
                  props.activeTool === 'flood-fill'
                    ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                    : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
                }`}
              >
                <PaintBucket className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="truncate">{t.floodFill}</span>
              </button>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-[#9fa4b8]">{t.shapeTargetLabel}</span>
              <div className="grid grid-cols-3 gap-1">
                {(['tile', 'entity', 'decal'] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      props.onShapeTargetChange(val);
                      props.onSetTool('shape');
                    }}
                    className={`h-7 text-[11px] rounded-[2px] border transition-colors ${
                      props.shapeTarget === val
                        ? 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                        : 'bg-[#20222e] hover:bg-[#2d3042] border-[#34384e] text-[#a6acc4]'
                    }`}
                  >
                    {t.shapeTargets[val]}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-2 rounded-[2px] bg-[#14151a] border border-[#2e3144] flex items-center gap-2 text-[11px]">
              {props.shapeTarget === 'tile' && props.selectedTile ? (
                <>
                  <TileIcon tile={props.selectedTile} size={26} />
                  <span className="truncate text-[#fff5ee]">{props.selectedTile.name}</span>
                </>
              ) : props.shapeTarget === 'entity' && props.selectedEntity ? (
                <>
                  <EntityIcon proto={props.selectedEntity} size={26} />
                  <span className="truncate text-[#fff5ee]">{props.selectedEntity.name}</span>
                </>
              ) : props.shapeTarget === 'decal' && props.selectedDecal ? (
                <>
                  <DecalIcon decal={props.selectedDecal} color={props.decalUseColor ? props.decalColor : '#FFFFFF'} size={26} />
                  <span className="truncate font-mono-ss14 text-[#fff5ee]">{props.selectedDecal.id}</span>
                </>
              ) : (
                <span className="text-[#8a90a8]">{t.selectElemFirst}</span>
              )}
            </div>

            <p className="text-[11px] text-[#8d93b0] leading-snug">
              {t.shapeHint}
            </p>
          </>
        )}

        {/* === TILE NOISE === */}
        {props.activeTab === 'tile-noise' && (
          <>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={addTileToNoise}
                disabled={!props.selectedTile || props.selectedTile.isSpace}
                className="flex-1 h-7 px-2 flex items-center justify-center gap-1 text-[11px] rounded-[2px] bg-[#2f3347] hover:bg-[#3f445e] disabled:opacity-40 border border-[#464966] text-[#fff5ee]"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="truncate">
                  {props.selectedTile && !props.selectedTile.isSpace ? props.selectedTile.name : t.pickTileF6}
                </span>
              </button>
              <button
                type="button"
                onClick={() => props.onSetTool('tile-noise')}
                className={`h-7 px-2.5 flex items-center gap-1 text-[11px] font-medium rounded-[2px] border ${
                  props.activeTool === 'tile-noise'
                    ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                    : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
                }`}
              >
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                {t.noiseFillBtn}
              </button>
            </div>

            <div className="flex flex-col gap-1 max-h-28 overflow-y-auto ss14-scroll">
              {props.tileNoiseItems.length === 0 ? (
                <div className="p-2 text-[11px] text-[#8a90a8] bg-[#14151a] rounded-[2px] border border-[#2e3144]">
                  {t.tileNoiseEmpty}
                </div>
              ) : (
                props.tileNoiseItems.map((it) => {
                  const tp = props.tileProtoMap.get(it.id);
                  if (!tp) return null;
                  return (
                    <div key={it.id} className="p-1 rounded-[2px] bg-[#14151a] border border-[#2b2e40] flex items-center gap-2 text-[11px]">
                      <TileIcon tile={tp} size={22} />
                      <span className="truncate flex-1 min-w-0">{tp.name}</span>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        value={it.weight}
                        onChange={(e) =>
                          props.onTileNoiseItemsChange(
                            props.tileNoiseItems.map((x) =>
                              x.id === it.id ? { ...x, weight: Number(e.target.value) } : x
                            )
                          )
                        }
                        aria-label={t.weightAria(tp.name)}
                        className="w-16 h-1 accent-[#a88b5e]"
                      />
                      <span className="font-mono-ss14 text-[10px] w-4 text-right text-[#a6acc4] tabular-nums">{it.weight}</span>
                      <button
                        type="button"
                        onClick={() => props.onTileNoiseItemsChange(props.tileNoiseItems.filter((x) => x.id !== it.id))}
                        aria-label={t.deleteAria(tp.name)}
                        className="text-[#8a90a8] hover:text-[#ff8080]"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#9fa4b8]">{t.density} <span className="font-mono-ss14 text-[#fff5ee]">{props.tileNoiseDensity}%</span></span>
              <input
                type="range"
                min={5}
                max={100}
                value={props.tileNoiseDensity}
                onChange={(e) => props.onTileNoiseDensityChange(Number(e.target.value))}
                className="flex-1 h-1.5 accent-[#a88b5e]"
              />
            </div>

            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="text-[#9fa4b8]">{t.seed}</span>
              <input
                type="number"
                value={props.tileNoiseSeed}
                onChange={(e) => props.onTileNoiseSeedChange(Number(e.target.value) || 0)}
                className="flex-1 h-6 px-1.5 font-mono-ss14 rounded-[2px] bg-[#13141a] border border-[#3a3d54] text-[#fff5ee]"
              />
              <button
                type="button"
                onClick={() => props.onTileNoiseSeedChange(Math.floor(Math.random() * 99999))}
                title={t.randomSeedTitle}
                className="h-6 px-2 rounded-[2px] bg-[#2a2d3d] hover:bg-[#3a3e54] border border-[#434763] text-[#d8dbe8]"
              >
                <Dices className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            <p className="text-[10px] text-[#8d93b0]">{t.tileNoiseHint}</p>
          </>
        )}

        {/* === DECAL NOISE === */}
        {props.activeTab === 'decal-noise' && (
          <>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={addDecalToNoise}
                disabled={!props.selectedDecal}
                className="flex-1 h-7 px-2 flex items-center justify-center gap-1 text-[11px] rounded-[2px] bg-[#2f3347] hover:bg-[#3f445e] disabled:opacity-40 border border-[#464966] text-[#fff5ee]"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="truncate font-mono-ss14">
                  {props.selectedDecal ? props.selectedDecal.id : t.pickDecalF8}
                </span>
              </button>
              <button
                type="button"
                onClick={() => props.onSetTool('decal-noise')}
                className={`h-7 px-2.5 flex items-center gap-1 text-[11px] font-medium rounded-[2px] border ${
                  props.activeTool === 'decal-noise'
                    ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                    : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
                }`}
              >
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                {t.noiseDecalBtn}
              </button>
            </div>

            <div className="flex flex-col gap-1 max-h-24 overflow-y-auto ss14-scroll">
              {props.decalNoiseItems.length === 0 ? (
                <div className="p-2 text-[11px] text-[#8a90a8] bg-[#14151a] rounded-[2px] border border-[#2e3144]">
                  {t.decalNoiseEmpty}
                </div>
              ) : (
                props.decalNoiseItems.map((it) => {
                  const dp = props.decalProtoMap.get(it.id);
                  if (!dp) return null;
                  return (
                    <div key={it.id} className="p-1 rounded-[2px] bg-[#14151a] border border-[#2b2e40] flex items-center gap-2 text-[11px]">
                      <DecalIcon decal={dp} color={props.decalUseColor || dp.defaultCustomColor ? props.decalColor : '#FFFFFF'} size={22} />
                      <span className="truncate flex-1 min-w-0 font-mono-ss14 text-[10px]">{dp.id}</span>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        value={it.weight}
                        onChange={(e) =>
                          props.onDecalNoiseItemsChange(
                            props.decalNoiseItems.map((x) =>
                              x.id === it.id ? { ...x, weight: Number(e.target.value) } : x
                            )
                          )
                        }
                        aria-label={t.weightAria(dp.id)}
                        className="w-16 h-1 accent-[#a88b5e]"
                      />
                      <span className="font-mono-ss14 text-[10px] w-4 text-right text-[#a6acc4] tabular-nums">{it.weight}</span>
                      <button
                        type="button"
                        onClick={() => props.onDecalNoiseItemsChange(props.decalNoiseItems.filter((x) => x.id !== it.id))}
                        aria-label={t.deleteAria(dp.id)}
                        className="text-[#8a90a8] hover:text-[#ff8080]"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#9fa4b8]">{t.density} <span className="font-mono-ss14 text-[#fff5ee]">{props.decalNoiseDensity}%</span></span>
              <input
                type="range"
                min={5}
                max={100}
                value={props.decalNoiseDensity}
                onChange={(e) => props.onDecalNoiseDensityChange(Number(e.target.value))}
                className="flex-1 h-1.5 accent-[#a88b5e]"
              />
            </div>

            <div className="flex items-center justify-between gap-1 text-[11px]">
              <span className="text-[#9fa4b8]">{t.rotModeLabel}</span>
              <div className="flex gap-1">
                {(['fixed', 'cardinal', 'free'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => props.onDecalNoiseRotModeChange(m)}
                    className={`px-2 py-0.5 text-[10px] rounded-[2px] border ${
                      props.decalNoiseRotMode === m
                        ? 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                        : 'bg-[#20222e] border-[#34384e] text-[#a6acc4]'
                    }`}
                  >
                    {t.rotModes[m]}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="text-[#9fa4b8]">{t.seed}</span>
              <input
                type="number"
                value={props.decalNoiseSeed}
                onChange={(e) => props.onDecalNoiseSeedChange(Number(e.target.value) || 0)}
                className="flex-1 h-6 px-1.5 font-mono-ss14 rounded-[2px] bg-[#13141a] border border-[#3a3d54] text-[#fff5ee]"
              />
              <button
                type="button"
                onClick={() => props.onDecalNoiseSeedChange(Math.floor(Math.random() * 99999))}
                title={t.randomSeedTitle}
                className="h-6 px-2 rounded-[2px] bg-[#2a2d3d] hover:bg-[#3a3e54] border border-[#434763] text-[#d8dbe8]"
              >
                <Dices className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </>
        )}

        {/* === AUTO-DECAL === */}
        {props.activeTab === 'auto-decal' && (() => {
          const activePreset = getAutoTrimPreset(props.autoDecalPresetId);
          const presetOk = isPresetAvailable(activePreset, props.decalProtoMap);
          const sampleCorner = props.decalProtoMap.get(activePreset.pieces.cornerNe);
          const sampleLine = props.decalProtoMap.get(activePreset.pieces.lineN);
          const sampleColor = activePreset.tintable ? props.autoDecalColor : '#FFFFFFFF';
          const modeTool: ActiveTool =
            props.autoDecalMode === 'brush'
              ? 'auto-decal-brush'
              : props.autoDecalMode === 'trim'
                ? 'auto-decal-trim'
                : 'auto-decal-wear';
          const isActive = props.activeTool === modeTool;

          return (
            <>
              <div className="grid grid-cols-3 gap-1">
                {(['brush', 'trim', 'wear'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      props.onAutoDecalModeChange(m);
                      props.onSetTool(
                        m === 'brush' ? 'auto-decal-brush' : m === 'trim' ? 'auto-decal-trim' : 'auto-decal-wear'
                      );
                    }}
                    className={`h-7 px-1.5 text-[11px] font-medium rounded-[2px] border transition-colors ${
                      props.autoDecalMode === m
                        ? 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                        : 'bg-[#20222e] hover:bg-[#2c2f40] border-[#34384e] text-[#a6acc4]'
                    }`}
                  >
                    {t.autoDecalModes[m]}
                  </button>
                ))}
              </div>

              {(props.autoDecalMode === 'brush' || props.autoDecalMode === 'trim') && (
                <>
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#9fa4b8]">{t.autoDecalPreset}</span>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={props.autoDecalPresetId}
                        onChange={(e) => {
                          const id = e.target.value;
                          props.onAutoDecalPresetIdChange(id);
                          const nextP = getAutoTrimPreset(id);
                          if (nextP.tintable) props.onAutoDecalColorChange(nextP.defaultColor);
                        }}
                        aria-label={t.autoDecalPreset}
                        className="flex-1 min-w-0 h-7 px-2 text-[11px] rounded-[2px] bg-[#13141a] border border-[#3a3d54] text-[#fff5ee] focus:outline-none focus:border-[#a88b5e]"
                      >
                        {AUTO_TRIM_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {props.uiLang === 'ru' ? p.labelRu : p.labelEn}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-1 p-0.5 rounded-[2px] bg-[#14151a] border border-[#2f3347] shrink-0">
                        {sampleCorner && <DecalIcon decal={sampleCorner} color={sampleColor} size={22} />}
                        {sampleLine && <DecalIcon decal={sampleLine} color={sampleColor} size={22} />}
                      </div>
                    </div>
                  </div>

                  {activePreset.tintable && (
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="text-[#9fa4b8]">{t.autoDecalColor}</span>
                      <input
                        type="color"
                        value={props.autoDecalColor.slice(0, 7)}
                        onChange={(e) =>
                          props.onAutoDecalColorChange(`${e.target.value.toUpperCase()}${props.autoDecalColor.slice(7) || 'FF'}`)
                        }
                        className="h-6 w-8 rounded-[2px] bg-transparent border border-[#3a3d54] cursor-pointer"
                      />
                      <span className="font-mono-ss14 text-[10px] text-[#c8cee6]">{props.autoDecalColor}</span>
                    </div>
                  )}

                  {!presetOk && (
                    <div className="p-1.5 text-[10px] text-[#ffd18a] bg-[#362814] border border-[#755320] rounded-[2px]">
                      {t.autoDecalPresetMissing}
                    </div>
                  )}

                  {props.autoDecalMode === 'trim' && (
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="text-[#9fa4b8]">{t.autoDecalBoundaryLabel}</span>
                      <div className="flex gap-1">
                        {(['walls', 'room'] as const).map((b) => (
                          <button
                            key={b}
                            type="button"
                            onClick={() => props.onAutoDecalBoundaryChange(b)}
                            className={`px-2 py-0.5 text-[10px] rounded-[2px] border ${
                              props.autoDecalBoundary === b
                                ? 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                                : 'bg-[#20222e] border-[#34384e] text-[#a6acc4]'
                            }`}
                          >
                            {b === 'walls' ? t.autoDecalBoundaryWalls : t.autoDecalBoundaryRoom}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {props.autoDecalMode === 'wear' && (
                <>
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="text-[#9fa4b8]">{t.autoDecalWearStyle}</span>
                    <div className="flex gap-1">
                      {(['dirty', 'rust', 'burnt', 'mixed'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => props.onAutoDecalWearStyleChange(st)}
                          className={`px-1.5 py-0.5 text-[10px] rounded-[2px] border ${
                            props.autoDecalWearStyle === st
                              ? 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                              : 'bg-[#20222e] border-[#34384e] text-[#a6acc4]'
                          }`}
                        >
                          {t.autoDecalWearStyles[st]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#9fa4b8]">
                      {t.density} <span className="font-mono-ss14 text-[#fff5ee]">{props.autoDecalWearDensity}%</span>
                    </span>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={props.autoDecalWearDensity}
                      onChange={(e) => props.onAutoDecalWearDensityChange(Number(e.target.value))}
                      className="flex-1 h-1.5 accent-[#a88b5e]"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className="text-[#9fa4b8]">{t.seed}</span>
                    <input
                      type="number"
                      value={props.autoDecalWearSeed}
                      onChange={(e) => props.onAutoDecalWearSeedChange(Number(e.target.value) || 0)}
                      className="flex-1 h-6 px-1.5 font-mono-ss14 rounded-[2px] bg-[#13141a] border border-[#3a3d54] text-[#fff5ee]"
                    />
                    <button
                      type="button"
                      onClick={() => props.onAutoDecalWearSeedChange(Math.floor(Math.random() * 99999))}
                      title={t.randomSeedTitle}
                      className="h-6 px-2 rounded-[2px] bg-[#2a2d3d] hover:bg-[#3a3e54] border border-[#434763] text-[#d8dbe8]"
                    >
                      <Dices className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </>
              )}

              <button
                type="button"
                onClick={() => props.onSetTool(modeTool)}
                className={`h-8 px-2.5 flex items-center justify-center gap-1.5 text-[11px] font-medium rounded-[2px] border ${
                  isActive
                    ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                    : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                {props.autoDecalMode === 'brush'
                  ? t.autoDecalActivateBrush
                  : props.autoDecalMode === 'trim'
                    ? t.autoDecalActivateTrim
                    : t.autoDecalActivateWear}
              </button>

              <p className="text-[10px] text-[#8d93b0] leading-snug">
                {props.autoDecalMode === 'brush'
                  ? t.autoDecalBrushHint
                  : props.autoDecalMode === 'trim'
                    ? t.autoDecalTrimHint
                    : t.autoDecalWearHint}
              </p>
            </>
          );
        })()}

        {/* === CLIPBOARD === */}
        {props.activeTab === 'clipboard' && (
          <>
            <button
              type="button"
              onClick={() => props.onSetTool('select')}
              className={`h-8 px-2.5 flex items-center justify-center gap-1.5 text-[11px] font-medium rounded-[2px] border ${
                props.activeTool === 'select'
                  ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                  : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
              }`}
            >
              <BoxSelect className="w-3.5 h-3.5" aria-hidden="true" />
              {t.selectAreaBtn}
            </button>

            {props.selectionCounts && (
              <div className="p-2 rounded-[2px] bg-[#14151a] border border-[#a88b5e]/50 text-[11px] font-mono-ss14 text-[#ffd966]">
                {t.selectionSummary(
                  props.selectionCounts.w,
                  props.selectionCounts.h,
                  props.selectionCounts.tiles,
                  props.selectionCounts.decals,
                  props.selectionCounts.entities
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!props.hasSelection}
                onClick={props.onCopySelection}
                className="h-7 px-2 flex items-center justify-center gap-1 text-[11px] rounded-[2px] bg-[#2c2f42] hover:bg-[#3d415b] disabled:opacity-40 border border-[#434763] text-[#fff5ee]"
              >
                <Copy className="w-3 h-3" aria-hidden="true" />
                {t.copyBtn}
              </button>
              <button
                type="button"
                disabled={!props.hasSelection}
                onClick={props.onCutSelection}
                className="h-7 px-2 flex items-center justify-center gap-1 text-[11px] rounded-[2px] bg-[#2c2f42] hover:bg-[#3d415b] disabled:opacity-40 border border-[#434763] text-[#fff5ee]"
              >
                <Scissors className="w-3 h-3" aria-hidden="true" />
                {t.cutBtn}
              </button>
              <button
                type="button"
                disabled={!props.clipboard}
                onClick={() => props.onSetTool('paste')}
                className={`h-7 px-2 flex items-center justify-center gap-1 text-[11px] rounded-[2px] border disabled:opacity-40 ${
                  props.activeTool === 'paste'
                    ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                    : 'bg-[#2c2f42] hover:bg-[#3d415b] border-[#434763] text-[#fff5ee]'
                }`}
              >
                <ClipboardPaste className="w-3 h-3" aria-hidden="true" />
                {t.pasteBtn}
              </button>
              <button
                type="button"
                disabled={!props.clipboard}
                onClick={props.onRotateClipboard}
                className="h-7 px-2 flex items-center justify-center gap-1 text-[11px] rounded-[2px] bg-[#2c2f42] hover:bg-[#3d415b] disabled:opacity-40 border border-[#434763] text-[#fff5ee]"
              >
                <RotateCw className="w-3 h-3" aria-hidden="true" />
                {t.rotateBtn}
              </button>
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={!props.hasSelection}
                onClick={props.onDeleteSelection}
                className="flex-1 h-7 px-2 flex items-center justify-center gap-1 text-[11px] rounded-[2px] bg-[#522424] hover:bg-[#6e2f2f] disabled:opacity-40 border border-[#8f3838] text-[#ffd4d4]"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                {t.deleteBtn}
              </button>
              <button
                type="button"
                disabled={!props.hasSelection}
                onClick={props.onClearSelection}
                className="h-7 px-2.5 text-[11px] rounded-[2px] bg-[#262938] hover:bg-[#363a50] disabled:opacity-40 border border-[#3c4059] text-[#d8dbe8]"
              >
                {t.clearSelBtn}
              </button>
            </div>

            {props.clipboard ? (
              <div className="p-2 rounded-[2px] bg-[#14151a] border border-[#3e6c45]/70 text-[11px] font-mono-ss14 text-[#b7efc0]">
                {t.clipboardSummary(
                  props.clipboard.width,
                  props.clipboard.height,
                  props.clipboard.tiles.length,
                  props.clipboard.decals.length,
                  props.clipboard.entities.length
                )}
              </div>
            ) : (
              <div className="text-[11px] text-[#8d93b0]">{t.clipboardEmpty}</div>
            )}
          </>
        )}

        {/* === COMPONENTS COPY === */}
        {props.activeTab === 'components' && (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => props.onSetTool('comp-copy')}
                className={`h-8 px-2 flex items-center justify-center gap-1 text-[11px] font-medium rounded-[2px] border ${
                  props.activeTool === 'comp-copy'
                    ? 'bg-[#2c5e7d] border-[#52b4e9] text-[#fff5ee]'
                    : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
                {t.compPickBtn}
              </button>
              <button
                type="button"
                disabled={!props.copiedComp}
                onClick={() => props.onSetTool('comp-apply')}
                className={`h-8 px-2 flex items-center justify-center gap-1 text-[11px] font-medium rounded-[2px] border disabled:opacity-40 ${
                  props.activeTool === 'comp-apply'
                    ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                    : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                {t.compApplyBtn}
              </button>
            </div>

            {props.copiedComp ? (
              <>
                <div className="p-2 rounded-[2px] bg-[#14151a] border border-[#3a4a5e] flex flex-col gap-1 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#fff5ee] truncate">{props.copiedComp.label}</span>
                    <span className="font-mono-ss14 text-[9px] uppercase px-1 rounded-[2px] bg-[#243242] text-[#8dd4ff]">
                      {props.copiedComp.kind}
                    </span>
                  </div>
                  <div className="font-mono-ss14 text-[10px] text-[#9fa4b8] truncate">{props.copiedComp.protoId}</div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-[#c7cde0] font-mono-ss14 pt-0.5">
                    <span>rot: {props.copiedComp.kind === 'decal' ? `${props.copiedComp.rotation}°` : `${props.copiedComp.rotation * 90}°`}</span>
                    {props.copiedComp.color && (
                      <span className="flex items-center gap-1">
                        col: <span className="inline-block w-2.5 h-2.5 rounded-[1px] border border-white/30" style={{ backgroundColor: props.copiedComp.color }} /> {props.copiedComp.color}
                      </span>
                    )}
                    {props.copiedComp.pipeLayer !== undefined && <span>layer: {props.copiedComp.pipeLayer + 1}</span>}
                    {props.copiedComp.zIndex !== undefined && <span>z: {props.copiedComp.zIndex}</span>}
                    {props.copiedComp.drawDepth !== undefined && <span>depth: {props.copiedComp.drawDepth}</span>}
                    {props.copiedComp.smoothKey && <span>smooth: {props.copiedComp.smoothKey}</span>}
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#d4d8e8]">
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={props.compApplyMask.rotation}
                      onChange={(e) => props.onCompApplyMaskChange({ ...props.compApplyMask, rotation: e.target.checked })}
                      className="accent-[#3e6c45]"
                    />
                    <span>{t.compRotation}</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={props.compApplyMask.color}
                      onChange={(e) => props.onCompApplyMaskChange({ ...props.compApplyMask, color: e.target.checked })}
                      className="accent-[#3e6c45]"
                    />
                    <span>{t.compColor}</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={props.compApplyMask.layerOrZ}
                      onChange={(e) => props.onCompApplyMaskChange({ ...props.compApplyMask, layerOrZ: e.target.checked })}
                      className="accent-[#3e6c45]"
                    />
                    <span>{t.compLayerZ}</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={props.compApplyMask.cleanable}
                      onChange={(e) => props.onCompApplyMaskChange({ ...props.compApplyMask, cleanable: e.target.checked })}
                      className="accent-[#3e6c45]"
                    />
                    <span>{t.compCleanable}</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={copyYamlSnippet}
                  className="h-7 px-2 flex items-center justify-center gap-1.5 text-[11px] rounded-[2px] bg-[#2a2d3d] hover:bg-[#3a3e54] border border-[#434763] text-[#d8dbe8]"
                >
                  {yamlCopied ? <Check className="w-3.5 h-3.5 text-[#7ee08f]" aria-hidden="true" /> : <ClipboardCopy className="w-3.5 h-3.5" aria-hidden="true" />}
                  <span>{yamlCopied ? t.yamlCopied : t.copyYaml}</span>
                </button>
              </>
            ) : (
              <p className="text-[11px] text-[#8d93b0] leading-snug">
                {t.compHint}
              </p>
            )}
          </>
        )}

        {/* === LAYERS & AIRTIGHT === */}
        {props.activeTab === 'layers' && (
          <>
            {props.parallaxes.length > 0 && (
              <div className="flex flex-col gap-1">
                <label htmlFor="ss14-parallax-select" className="text-[11px] text-[#9fa4b8]">
                  {t.parallaxLabel} ({props.parallaxes.length})
                </label>
                <select
                  id="ss14-parallax-select"
                  value={props.activeParallaxId}
                  onChange={(e) => props.onParallaxChange(e.target.value)}
                  aria-label={t.parallaxAria}
                  className="h-7 px-2 font-mono-ss14 text-[11px] rounded-[2px] bg-[#13141a] border border-[#3a3d54] text-[#fff5ee] focus:outline-none focus:border-[#a88b5e]"
                >
                  {props.parallaxes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id} ({p.layers.length})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                props.onLayersChange({ ...props.layers, lightingEnabled: !props.layers.lightingEnabled })
              }
              aria-pressed={props.layers.lightingEnabled}
              className={`h-8 px-2.5 flex items-center justify-center gap-1.5 text-[11px] font-medium rounded-[2px] border transition-colors ${
                props.layers.lightingEnabled
                  ? 'bg-[#4f4324] border-[#e6b812] text-[#fff5ee]'
                  : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
              }`}
            >
              <Sun className="w-3.5 h-3.5 text-[#ffd966]" aria-hidden="true" />
              {t.renderLightBtn}
            </button>

            {props.layers.lightingEnabled && (
              <div className="flex items-center gap-2 text-[11px] text-[#c7cde0]">
                <span className="shrink-0">{t.darkness}</span>
                <input
                  type="range"
                  min={15}
                  max={92}
                  value={Math.round(props.layers.ambientDarkness * 100)}
                  onChange={(e) =>
                    props.onLayersChange({ ...props.layers, ambientDarkness: Number(e.target.value) / 100 })
                  }
                  className="flex-1 h-1.5 accent-[#e6b812]"
                />
                <span className="font-mono-ss14 text-[10px] w-8 text-right tabular-nums">
                  {Math.round(props.layers.ambientDarkness * 100)}%
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  props.onLayersChange({ ...props.layers, airtightOverlay: !props.layers.airtightOverlay })
                }
                aria-pressed={props.layers.airtightOverlay}
                className={`h-7 px-2 flex items-center justify-center gap-1 text-[11px] font-medium rounded-[2px] border transition-colors ${
                  props.layers.airtightOverlay
                    ? 'bg-[#1d4e5e] border-[#3ad8ff] text-[#fff5ee]'
                    : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Airtight</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  props.onLayersChange({ ...props.layers, atmosOverlay: !props.layers.atmosOverlay })
                }
                aria-pressed={props.layers.atmosOverlay}
                className={`h-7 px-2 flex items-center justify-center gap-1 text-[11px] font-medium rounded-[2px] border transition-colors ${
                  props.layers.atmosOverlay
                    ? 'bg-[#1f4459] border-[#52b4e9] text-[#fff5ee]'
                    : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
                }`}
              >
                <Wind className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">fixgridatmos</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {LAYER_KEYS.map((key) => {
                const on = props.layers[key];
                return (
                  <label
                    key={key}
                    className={`px-2 py-1 rounded-[2px] border flex items-center gap-2 text-[11px] cursor-pointer transition-colors ${
                      on
                        ? 'bg-[#222532] border-[#3c4159] text-[#e8eaf5]'
                        : 'bg-[#15161c] border-[#262835] text-[#6d728a]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(on)}
                      onChange={() =>
                        props.onLayersChange({ ...props.layers, [key]: !props.layers[key] })
                      }
                      className="accent-[#3e6c45]"
                    />
                    <span>{t.layerLabels[key]}</span>
                  </label>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() =>
                props.onLayersChange({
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
                })
              }
              className="h-7 px-2 text-[11px] rounded-[2px] bg-[#2a2d3d] hover:bg-[#3a3e54] border border-[#434763] text-[#d8dbe8]"
            >
              {t.showAllLayers}
            </button>

            <p className="text-[10px] text-[#8d93b0] leading-snug">
              {t.airtightHint}
            </p>
          </>
        )}

        {/* === GRIDS === */}
        {props.activeTab === 'grids' && (
          <>
            <button
              type="button"
              onClick={props.onAddGrid}
              className="h-7 px-2 flex items-center justify-center gap-1 text-[11px] font-medium rounded-[2px] bg-[#2f3347] hover:bg-[#3f445e] border border-[#464966] text-[#fff5ee]"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{t.newGrid}</span>
            </button>

            <label
              className="flex items-center gap-2 px-2 py-1 rounded-[2px] bg-[#161923] border border-[#2f354a] text-[11px] text-[#cfd6ea] cursor-pointer"
              title={t.autoMergeBridgeTitle}
            >
              <input
                type="checkbox"
                checked={props.autoMergeOnBridge}
                onChange={props.onToggleAutoMergeOnBridge}
                className="accent-[#3e6c45]"
              />
              <span>{t.autoMergeBridge}</span>
            </label>

            <div className="flex flex-col gap-1.5">
              {props.grids.map((g) => {
                const active = g.uid === props.activeGridUid;
                return (
                  <div
                    key={g.uid}
                    className={`p-2 rounded-[2px] border flex flex-col gap-1.5 ${
                      active ? 'bg-[#26382b] border-[#5a9c64]' : 'bg-[#15161c] border-[#2e3144]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => props.onSelectGrid(g.uid)}
                        className={`text-[10px] font-mono-ss14 px-1.5 py-0.5 rounded-[2px] border shrink-0 ${
                          active
                            ? 'bg-[#3e6c45] border-[#7ee08f] text-[#fff5ee]'
                            : 'bg-[#252836] border-[#3d4159] text-[#b4bad1] hover:text-[#fff5ee]'
                        }`}
                      >
                        #{g.uid}
                      </button>
                      <input
                        type="text"
                        value={g.name}
                        onChange={(e) => props.onUpdateGrid(g.uid, { name: e.target.value })}
                        aria-label={t.gridNameAria(g.uid)}
                        className="flex-1 min-w-0 h-6 px-1.5 text-[11px] rounded-[2px] bg-[#101117] border border-[#32364a] text-[#fff5ee] focus:outline-none focus:border-[#a88b5e]"
                      />
                      {props.onOpenGridVv && (
                        <button
                          type="button"
                          onClick={() => props.onOpenGridVv?.(g.uid)}
                          title={t.vvGridTitle}
                          className="h-6 px-1.5 font-mono-ss14 text-[9px] font-semibold rounded-[2px] bg-[#2a2718] hover:bg-[#3f3a20] border border-[#6e6029] text-[#ffd966] shrink-0"
                        >
                          VV
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => props.onUpdateGrid(g.uid, { visible: !g.visible })}
                        title={g.visible ? t.hideGrid : t.showGrid}
                        className="h-6 w-6 flex items-center justify-center rounded-[2px] text-[#b4bad1] hover:bg-[#2f3347]"
                      >
                        {g.visible ? <Eye className="w-3.5 h-3.5" aria-hidden="true" /> : <EyeOff className="w-3.5 h-3.5 text-[#6d728a]" aria-hidden="true" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onDeleteGrid(g.uid)}
                        title={t.deleteGrid}
                        className="h-6 w-6 flex items-center justify-center rounded-[2px] text-[#9fa4b8] hover:text-[#ff8080] hover:bg-[#4a2222]"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-[#9fa4b8] font-mono-ss14">
                      <span>{t.gridCounts(g.tileCount, g.decalCount, g.entityCount)}</span>
                      <div className="flex items-center gap-2 font-sans">
                        <label className="flex items-center gap-1 cursor-pointer" title={t.gridAtmosTitle}>
                          <input
                            type="checkbox"
                            checked={g.hasAtmos}
                            onChange={() => props.onUpdateGrid(g.uid, { hasAtmos: !g.hasAtmos })}
                            className="accent-[#3e6c45]"
                          />
                          <Wind className="w-3 h-3 text-[#52b4e9]" aria-hidden="true" />
                          <span>Atmos</span>
                        </label>
                        <label className="flex items-center gap-1 cursor-pointer" title={t.gridShuttleTitle}>
                          <input
                            type="checkbox"
                            checked={g.isShuttle}
                            onChange={() => props.onUpdateGrid(g.uid, { isShuttle: !g.isShuttle })}
                            className="accent-[#3e6c45]"
                          />
                          <span>{t.shuttle}</span>
                        </label>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-[#9fa4b8] font-mono-ss14">
                      <span>pos:</span>
                      <label className="flex items-center gap-1">
                        X
                        <input
                          type="number"
                          value={g.offsetX}
                          onChange={(e) => props.onUpdateGrid(g.uid, { offsetX: Number(e.target.value) || 0 })}
                          className="w-12 h-5 px-1 rounded-[2px] bg-[#101117] border border-[#32364a] text-[#fff5ee]"
                        />
                      </label>
                      <label className="flex items-center gap-1">
                        Y
                        <input
                          type="number"
                          value={g.offsetY}
                          onChange={(e) => props.onUpdateGrid(g.uid, { offsetY: Number(e.target.value) || 0 })}
                          className="w-12 h-5 px-1 rounded-[2px] bg-[#101117] border border-[#32364a] text-[#fff5ee]"
                        />
                      </label>
                      {active && (
                        <span className="ml-auto text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-[2px] bg-[#2e4d36] text-[#9ee8aa]">
                          {t.activeGridBadge}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-[10px] text-[#8d93b0] leading-snug">
              {t.gridsHint}
            </p>
          </>
        )}
      </div>
    </FloatingWindow>
  );
}
