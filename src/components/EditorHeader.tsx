import React from 'react';
import {
  Blocks,
  Bug,
  Camera,
  Eye,
  FileCode2,
  FlipHorizontal2,
  Grid3x3,
  Layers,
  Link2,
  Pipette,
  Redo2,
  RefreshCw,
  RotateCw,
  Ruler,
  Settings,
  ShieldCheck,
  Stamp,
  Sun,
  Trash2,
  Undo2,
  Wrench,
} from 'lucide-react';
import type { ActiveTool } from '../types/ss14.ts';
import type { MirrorMode } from '../engine/mirror.ts';
import type { getMessages } from '../i18n.ts';

export function Ss14LogoMark() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="w-5 h-5 shrink-0" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="3" stroke="currentColor" strokeWidth="1.75" />
      <path d="M12 3v18M3 12h18" stroke="#a88b5e" strokeWidth="1.35" strokeOpacity="0.85" />
      <rect x="9" y="9" width="6" height="6" rx="1" fill="#e6b812" />
    </svg>
  );
}

export interface EditorHeaderProps {
  t: ReturnType<typeof getMessages>;
  showF5: boolean;
  showF6: boolean;
  showF8: boolean;
  showF9: boolean;
  onToggleF5: () => void;
  onToggleF6: () => void;
  onToggleF8: () => void;
  onToggleF9: () => void;
  rotation: number;
  onRotate: () => void;
  activeTool: ActiveTool;
  onTogglePick: () => void;
  onToggleLink: () => void;
  onToggleAccess: () => void;
  onToggleVv: () => void;
  onToggleRuler: () => void;
  mirrorMode: MirrorMode;
  onCycleMirror: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  lightingEnabled: boolean;
  onToggleLighting: () => void;
  showSubfloor: boolean;
  onToggleSubfloor: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  counts: { tiles: number; decals: number; entities: number };
  gridsCount: number;
  saveError: string | null;
  savedNotice: boolean;
  onOpenRender: () => void;
  onOpenYaml: () => void;
  clearConfirm: boolean;
  onClearMap: () => void;
  cursorCoords: { x: number; y: number };
  zoomPercent: number;
  onOpenSettings: () => void;
  onReload: () => void;
  reloading: boolean;
  needsSetup: boolean;
}

const MIRROR_LABEL: Record<MirrorMode, string> = {
  off: '',
  x: 'X',
  y: 'Y',
  both: 'XY',
};

export function EditorHeader({
  t,
  showF5,
  showF6,
  showF8,
  showF9,
  onToggleF5,
  onToggleF6,
  onToggleF8,
  onToggleF9,
  rotation,
  onRotate,
  activeTool,
  onTogglePick,
  onToggleLink,
  onToggleAccess,
  onToggleVv,
  onToggleRuler,
  mirrorMode,
  onCycleMirror,
  showGrid,
  onToggleGrid,
  lightingEnabled,
  onToggleLighting,
  showSubfloor,
  onToggleSubfloor,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  counts,
  gridsCount,
  saveError,
  savedNotice,
  onOpenRender,
  onOpenYaml,
  clearConfirm,
  onClearMap,
  cursorCoords,
  zoomPercent,
  onOpenSettings,
  onReload,
  reloading,
  needsSetup,
}: EditorHeaderProps) {
  const isMapEmpty = counts.tiles === 0 && counts.decals === 0 && counts.entities === 0;

  return (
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
          onClick={onToggleF5}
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
          onClick={onToggleF6}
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
          onClick={onToggleF8}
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
          onClick={onToggleF9}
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
          onClick={onRotate}
          title={t.rotateTitle}
          aria-label={t.rotateAria}
          className="h-7 px-1.5 flex items-center gap-1 text-[11px] rounded-[2px] bg-[#262938] hover:bg-[#363a50] border border-[#3c4059] text-[#d8dbe8] transition-colors whitespace-nowrap active:scale-[0.97]"
        >
          <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden lg:inline font-mono-ss14 text-[10px]">{rotation * 90}°</span>
        </button>

        <button
          type="button"
          onClick={onTogglePick}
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
          onClick={onCycleMirror}
          aria-pressed={mirrorMode !== 'off'}
          title={t.mirrorTitle}
          aria-label={t.mirrorAria}
          className={`h-7 px-1.5 flex items-center justify-center gap-1 rounded-[2px] border text-[10px] font-mono-ss14 font-semibold transition-colors active:scale-[0.97] ${
            mirrorMode !== 'off'
              ? 'bg-[#4f2440] border-[#ff6eb4] text-[#ffd6eb]'
              : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
          }`}
        >
          <FlipHorizontal2 className="w-3.5 h-3.5" aria-hidden="true" />
          {mirrorMode !== 'off' && <span>{MIRROR_LABEL[mirrorMode]}</span>}
        </button>

        <button
          type="button"
          onClick={onToggleRuler}
          aria-pressed={activeTool === 'ruler'}
          title={t.rulerTitle}
          aria-label={t.rulerAria}
          className={`h-7 w-7 flex items-center justify-center rounded-[2px] border transition-colors active:scale-[0.97] ${
            activeTool === 'ruler'
              ? 'bg-[#194452] border-[#7ee2ff] text-[#e6f9ff]'
              : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#d8dbe8]'
          }`}
        >
          <Ruler className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onToggleLink}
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
          onClick={onToggleAccess}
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
          onClick={onToggleVv}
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
          onClick={onToggleGrid}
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
          onClick={onToggleLighting}
          aria-pressed={lightingEnabled}
          title={t.lightTitle}
          aria-label={t.lightAria}
          className={`h-7 w-7 flex items-center justify-center rounded-[2px] border transition-colors active:scale-[0.97] ${
            lightingEnabled
              ? 'bg-[#4f4324] border-[#e6b812] text-[#ffd966]'
              : 'bg-[#262938] hover:bg-[#363a50] border-[#3c4059] text-[#9fa4b8]'
          }`}
        >
          <Sun className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onToggleSubfloor}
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
          onClick={onUndo}
          disabled={!canUndo}
          title={t.undoTitle}
          aria-label={t.undoAria}
          className="h-7 w-7 flex items-center justify-center rounded-[2px] bg-[#262938] hover:bg-[#363a50] disabled:opacity-35 disabled:pointer-events-none border border-[#3c4059] text-[#d8dbe8] transition-colors"
        >
          <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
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
          onClick={onOpenRender}
          disabled={isMapEmpty && gridsCount === 0}
          title={t.renderTitle}
          aria-label={t.renderAria}
          className="h-7 px-1.5 flex items-center gap-1 rounded-[2px] border border-[#4a5275] bg-[#242a3d] hover:bg-[#323a54] disabled:opacity-35 disabled:pointer-events-none text-[10px] font-mono-ss14 text-[#b8d0ff] transition-colors shrink-0"
        >
          <Camera className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden lg:inline">{t.renderButton}</span>
        </button>
        <button
          type="button"
          onClick={onOpenYaml}
          title={t.yamlTitle}
          aria-label={t.yamlAria}
          className="h-7 px-1.5 flex items-center gap-1 rounded-[2px] border border-[#4a5275] bg-[#242a3d] hover:bg-[#323a54] text-[10px] font-mono-ss14 text-[#b8d0ff] transition-colors shrink-0"
        >
          <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden lg:inline">YAML</span>
        </button>
        <button
          type="button"
          onClick={onClearMap}
          disabled={isMapEmpty}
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
          onClick={onOpenSettings}
          title={t.settingsTitle}
          aria-label={t.settingsTitle}
          className="h-7 w-7 flex items-center justify-center rounded-[2px] bg-[#262938] hover:bg-[#363a50] border border-[#3c4059] text-[#d8dbe8] transition-colors"
        >
          <Settings className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onReload}
          disabled={reloading || needsSetup}
          title={t.reloadTitle}
          aria-label={t.reloadTitle}
          className="h-7 w-7 flex items-center justify-center rounded-[2px] bg-[#262938] hover:bg-[#363a50] disabled:opacity-50 border border-[#3c4059] text-[#d8dbe8] transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${reloading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
