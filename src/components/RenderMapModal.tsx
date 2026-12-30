import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  ClipboardCopy,
  Download,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import type {
  DecalProto,
  EntityProto,
  LayerVisibility,
  SerializedGridData,
  TileProto,
} from '../types/ss14.ts';
import type { SS14ParallaxRenderer } from '../engine/parallax.ts';
import {
  buildRenderFilename,
  canvasToBlob,
  computeMapRenderBounds,
  computeRenderDimensions,
  MAX_RENDER_CANVAS_DIM,
  MAX_RENDER_PREVIEW_DIM,
  renderMapToCanvas,
  type MapRenderBackground,
  type MapRenderFormat,
  type MapRenderScope,
  type MapRenderSettings,
} from '../engine/mapRender.ts';
import { getMessages, type UiLang } from '../i18n.ts';

interface RenderMapModalProps {
  uiLang: UiLang;
  grids: SerializedGridData[];
  activeGridUid: number;
  initialLayers: LayerVisibility;
  initialShowGrid: boolean;
  initialShowSubfloor: boolean;
  parallax: SS14ParallaxRenderer;
  tileProtos: Map<string, TileProto>;
  decalProtos: Map<string, DecalProto>;
  entityProtos: Map<string, EntityProto>;
  worldVersion: number;
  onClose: () => void;
}

const SCALE_PRESETS = [8, 16, 32, 64] as const;

export function RenderMapModal({
  uiLang,
  grids,
  activeGridUid,
  initialLayers,
  initialShowGrid,
  initialShowSubfloor,
  parallax,
  tileProtos,
  decalProtos,
  entityProtos,
  worldVersion,
  onClose,
}: RenderMapModalProps) {
  const t = getMessages(uiLang);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const renderSeqRef = useRef(0);

  const defaultName = useMemo(() => {
    const active = grids.find((g) => g.uid === activeGridUid) ?? grids[0];
    return active?.name ? `${active.name}_render` : 'ss14_map_render';
  }, [grids, activeGridUid]);

  const [fileName, setFileName] = useState(defaultName);
  const [scope, setScope] = useState<MapRenderScope>('all');
  const [pxPerTile, setPxPerTile] = useState<number>(32);
  const [paddingTiles, setPaddingTiles] = useState<number>(2);
  const [backgroundMode, setBackgroundMode] = useState<MapRenderBackground>('parallax');
  const [backgroundColor, setBackgroundColor] = useState('#0b0d14');
  const [format, setFormat] = useState<MapRenderFormat>('image/png');
  const [quality, setQuality] = useState(0.92);
  const [showGrid, setShowGrid] = useState(initialShowGrid);
  const [showSubfloor, setShowSubfloor] = useState(initialShowSubfloor);
  const [showDeviceLinks, setShowDeviceLinks] = useState(false);
  const [layers, setLayers] = useState<LayerVisibility>(() => ({ ...initialLayers }));

  const [previewBusy, setPreviewBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewNonce, setPreviewNonce] = useState(0);

  const settings = useMemo<MapRenderSettings>(
    () => ({
      scope,
      pxPerTile,
      paddingTiles,
      backgroundMode,
      backgroundColor,
      format,
      quality,
      showGrid,
      showSubfloor,
      showDeviceLinks,
      layers,
    }),
    [scope, pxPerTile, paddingTiles, backgroundMode, backgroundColor, format, quality, showGrid, showSubfloor, showDeviceLinks, layers]
  );

  const bounds = useMemo(
    () => computeMapRenderBounds(grids, activeGridUid, scope, paddingTiles, tileProtos),
    [grids, activeGridUid, scope, paddingTiles, tileProtos]
  );

  const outDims = useMemo(
    () => (bounds ? computeRenderDimensions(bounds, pxPerTile, MAX_RENDER_CANVAS_DIM) : null),
    [bounds, pxPerTile]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !bounds) return;
    const seq = ++renderSeqRef.current;
    setPreviewBusy(true);
    setError(null);

    const previewPpt = Math.max(
      2,
      Math.min(
        32,
        Math.floor(MAX_RENDER_PREVIEW_DIM / Math.max(bounds.widthTiles, bounds.heightTiles))
      )
    );
    const previewSettings: MapRenderSettings = {
      ...settings,
      pxPerTile: previewPpt,
    };

    const timer = window.setTimeout(() => {
      void renderMapToCanvas({
        canvas,
        grids,
        activeGridUid,
        settings: previewSettings,
        parallax,
        tileProtos,
        decalProtos,
        entityProtos,
        worldVersion,
        maxDim: MAX_RENDER_PREVIEW_DIM,
        waitForAssets: true,
      })
        .catch((err: any) => {
          if (renderSeqRef.current === seq) setError(String(err?.message ?? err));
        })
        .finally(() => {
          if (renderSeqRef.current === seq) setPreviewBusy(false);
        });
    }, 80);

    return () => window.clearTimeout(timer);
  }, [bounds, settings, grids, activeGridUid, parallax, tileProtos, decalProtos, entityProtos, worldVersion, previewNonce]);

  const toggleLayer = useCallback((key: keyof LayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const renderFullBlob = useCallback(async (overrideFormat?: MapRenderFormat): Promise<{ blob: Blob; targetFormat: MapRenderFormat } | null> => {
    if (!bounds) return null;
    const targetFormat = overrideFormat ?? format;
    const offscreen = document.createElement('canvas');
    const res = await renderMapToCanvas({
      canvas: offscreen,
      grids,
      activeGridUid,
      settings: { ...settings, format: targetFormat },
      parallax,
      tileProtos,
      decalProtos,
      entityProtos,
      worldVersion,
      maxDim: MAX_RENDER_CANVAS_DIM,
      waitForAssets: true,
    });
    if (!res) return null;
    const blob = await canvasToBlob(offscreen, targetFormat, quality);
    if (!blob) throw new Error(t.renderFailed);
    return { blob, targetFormat };
  }, [bounds, format, grids, activeGridUid, settings, parallax, tileProtos, decalProtos, entityProtos, worldVersion, quality, t.renderFailed]);

  const handleDownload = useCallback(async () => {
    if (exportBusy || !bounds) return;
    setExportBusy(true);
    setError(null);
    try {
      const out = await renderFullBlob();
      if (!out) return;
      const url = URL.createObjectURL(out.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildRenderFilename(fileName, out.targetFormat);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(String(err?.message ?? err));
    } finally {
      setExportBusy(false);
    }
  }, [exportBusy, bounds, renderFullBlob, fileName]);

  const handleCopyPng = useCallback(async () => {
    if (exportBusy || !bounds) return;
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      setError(t.renderClipboardUnsupported);
      return;
    }
    setExportBusy(true);
    setError(null);
    try {
      const out = await renderFullBlob('image/png');
      if (!out) return;
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': out.blob })]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (err: any) {
      setError(String(err?.message ?? err));
    } finally {
      setExportBusy(false);
    }
  }, [exportBusy, bounds, renderFullBlob, t.renderClipboardUnsupported]);

  const layerToggles: Array<{ key: keyof LayerVisibility; label: string }> = [
    { key: 'tiles', label: t.layerTiles },
    { key: 'decals', label: t.layerDecals },
    { key: 'walls', label: t.layerWalls },
    { key: 'windows', label: t.layerWindows },
    { key: 'doors', label: t.layerDoors },
    { key: 'power', label: t.layerPower },
    { key: 'pipes', label: t.layerPipes },
    { key: 'furniture', label: t.layerFurniture },
    { key: 'other', label: t.layerOther },
  ];

  const canTransparent = format !== 'image/jpeg';

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.renderTitle}
        className="w-full max-w-[1040px] max-h-[90vh] bg-[#1e1f24] border border-[#4a4e66] rounded-[3px] shadow-2xl flex flex-col overflow-hidden text-[#e6e9f2]"
      >
        {/* Header */}
        <div className="h-10 px-3 bg-[#262835] border-b border-[#3a3e54] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[#8eb8ff]" aria-hidden="true" />
            <span className="text-[13px] font-semibold tracking-wide">{t.renderTitle}</span>
            {outDims && bounds && (
              <span className="ml-2 px-1.5 py-0.5 rounded-[2px] bg-[#15161e] border border-[#32364a] text-[10px] font-mono-ss14 text-[#9fa4b8]">
                {bounds.widthTiles}×{bounds.heightTiles} {t.renderTilesUnit} · {outDims.width}×{outDims.height} px
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeWindowAria}
            className="w-6 h-6 flex items-center justify-center rounded-[2px] hover:bg-[#ab3232] text-[#b6bcda] hover:text-white transition-colors"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Live Preview */}
          <div className="flex-1 min-w-0 min-h-[260px] p-3 bg-[#121319] flex flex-col items-center justify-center relative overflow-hidden">
            {bounds ? (
              <div
                className="max-w-full max-h-full flex items-center justify-center rounded-[2px] border border-[#33384d] overflow-hidden shadow-lg"
                style={{
                  backgroundImage:
                    'linear-gradient(45deg, #1b1d26 25%, transparent 25%), linear-gradient(-45deg, #1b1d26 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b1d26 75%), linear-gradient(-45deg, transparent 75%, #1b1d26 75%)',
                  backgroundSize: '16px 16px',
                  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                  backgroundColor: '#14151d',
                }}
              >
                <canvas
                  ref={previewCanvasRef}
                  className="block max-w-full max-h-[65vh] object-contain"
                  style={{ imageRendering: pxPerTile >= 16 ? 'pixelated' : 'auto' }}
                />
              </div>
            ) : (
              <div className="text-[12px] text-[#8d93b0] text-center px-6">{t.renderEmpty}</div>
            )}

            {previewBusy && (
              <div className="absolute top-3 left-3 px-2 py-1 rounded-[2px] bg-[#1b1d28]/90 border border-[#3c425c] flex items-center gap-1.5 text-[11px] text-[#c7d4ff]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>{t.renderPreviewLoading}</span>
              </div>
            )}

            {outDims?.clamped && (
              <div className="mt-2 px-2.5 py-1 rounded-[2px] bg-[#3b2c12] border border-[#8f6a20] text-[#ffd77a] text-[11px] flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t.renderClamped(outDims.width, outDims.height)}</span>
              </div>
            )}

            {error && (
              <div className="mt-2 px-2.5 py-1 rounded-[2px] bg-[#3e1a1a] border border-[#8f3232] text-[#ffb4b4] text-[11px]">
                {error}
              </div>
            )}
          </div>

          {/* Settings Sidebar */}
          <div className="w-full md:w-[300px] shrink-0 bg-[#1b1c24] border-t md:border-t-0 md:border-l border-[#34384c] p-3 overflow-y-auto space-y-3 text-[11px]">
            {/* File name */}
            <div className="space-y-1">
              <label className="block text-[10px] uppercase tracking-wider text-[#9fa4b8]">{t.renderFileName}</label>
              <input
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                className="w-full h-7 px-2 rounded-[2px] bg-[#101117] border border-[#353a50] text-[#fff5ee] font-mono-ss14 focus:outline-none focus:border-[#52b4e9]"
              />
            </div>

            {/* Scope */}
            <div className="space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-[#9fa4b8]">{t.renderScope}</div>
              <div className="grid grid-cols-2 gap-1">
                {(['all', 'active'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setScope(s)}
                    className={`h-7 rounded-[2px] border transition-colors ${
                      scope === s
                        ? 'bg-[#2e4835] border-[#52a666] text-[#e8ffe8]'
                        : 'bg-[#222430] border-[#353a50] text-[#b6bcda] hover:bg-[#2a2d3d]'
                    }`}
                  >
                    {s === 'all' ? t.renderScopeAll : t.renderScopeActive}
                  </button>
                ))}
              </div>
            </div>

            {/* Resolution */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#9fa4b8]">
                <span>{t.renderScale}</span>
                <span className="font-mono-ss14 text-[#d8dbe8] normal-case">{pxPerTile} px/tile</span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {SCALE_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPxPerTile(p)}
                    className={`h-7 rounded-[2px] border font-mono-ss14 transition-colors ${
                      pxPerTile === p
                        ? 'bg-[#2e4835] border-[#52a666] text-[#e8ffe8]'
                        : 'bg-[#222430] border-[#353a50] text-[#b6bcda] hover:bg-[#2a2d3d]'
                    }`}
                  >
                    {p}px
                  </button>
                ))}
              </div>
            </div>

            {/* Padding */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#9fa4b8]">
                <span>{t.renderPadding}</span>
                <span className="font-mono-ss14 text-[#d8dbe8] normal-case">{paddingTiles}</span>
              </div>
              <input
                type="range"
                min={0}
                max={12}
                step={1}
                value={paddingTiles}
                onChange={(e) => setPaddingTiles(Number(e.target.value))}
                className="w-full accent-[#52b4e9]"
              />
            </div>

            {/* Background */}
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider text-[#9fa4b8]">{t.renderBackground}</div>
              <div className="grid grid-cols-3 gap-1">
                {(['parallax', 'transparent', 'color'] as const).map((m) => {
                  const disabled = m === 'transparent' && !canTransparent;
                  return (
                    <button
                      key={m}
                      type="button"
                      disabled={disabled}
                      onClick={() => setBackgroundMode(m)}
                      className={`h-7 rounded-[2px] border transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                        backgroundMode === m
                          ? 'bg-[#2e4835] border-[#52a666] text-[#e8ffe8]'
                          : 'bg-[#222430] border-[#353a50] text-[#b6bcda] hover:bg-[#2a2d3d]'
                      }`}
                    >
                      {m === 'parallax' ? t.renderBgParallax : m === 'transparent' ? t.renderBgTransparent : t.renderBgColor}
                    </button>
                  );
                })}
              </div>
              {backgroundMode === 'color' && (
                <div className="flex items-center gap-2 pt-0.5">
                  <input
                    type="color"
                    value={backgroundColor}
                    onChange={(e) => setBackgroundColor(e.target.value)}
                    className="w-8 h-6 bg-transparent border border-[#3c4059] rounded-[2px] cursor-pointer"
                  />
                  <span className="font-mono-ss14 text-[#b6bcda]">{backgroundColor.toUpperCase()}</span>
                </div>
              )}
            </div>

            {/* Format */}
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider text-[#9fa4b8]">{t.renderFormat}</div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['image/png', 'PNG'],
                    ['image/webp', 'WebP'],
                    ['image/jpeg', 'JPEG'],
                  ] as const
                ).map(([fmt, label]) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => {
                      setFormat(fmt);
                      if (fmt === 'image/jpeg' && backgroundMode === 'transparent') {
                        setBackgroundMode('color');
                      }
                    }}
                    className={`h-7 rounded-[2px] border font-mono-ss14 transition-colors ${
                      format === fmt
                        ? 'bg-[#2e4835] border-[#52a666] text-[#e8ffe8]'
                        : 'bg-[#222430] border-[#353a50] text-[#b6bcda] hover:bg-[#2a2d3d]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {format !== 'image/png' && (
                <div className="space-y-0.5 pt-0.5">
                  <div className="flex items-center justify-between text-[10px] text-[#9fa4b8]">
                    <span>{t.renderQuality}</span>
                    <span className="font-mono-ss14 text-[#d8dbe8]">{Math.round(quality * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1}
                    step={0.02}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                    className="w-full accent-[#52b4e9]"
                  />
                </div>
              )}
            </div>

            {/* Overlays & Lighting */}
            <div className="space-y-1.5 pt-1 border-t border-[#2d3144]">
              <div className="text-[10px] uppercase tracking-wider text-[#9fa4b8]">{t.renderOverlays}</div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showGrid} onChange={() => setShowGrid((v) => !v)} className="accent-[#3e6c45]" />
                  <span>{t.renderShowGrid}</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showSubfloor} onChange={() => setShowSubfloor((v) => !v)} className="accent-[#3e6c45]" />
                  <span>{t.subfloor}</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={layers.airtightOverlay} onChange={() => toggleLayer('airtightOverlay')} className="accent-[#3e6c45]" />
                  <span>Airtight</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={layers.atmosOverlay} onChange={() => toggleLayer('atmosOverlay')} className="accent-[#3e6c45]" />
                  <span>Atmos</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={showDeviceLinks} onChange={() => setShowDeviceLinks((v) => !v)} className="accent-[#3e6c45]" />
                  <span>{t.renderLinks}</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={layers.lightingEnabled} onChange={() => toggleLayer('lightingEnabled')} className="accent-[#3e6c45]" />
                  <span>{t.renderLighting}</span>
                </label>
              </div>
              {layers.lightingEnabled && (
                <div className="space-y-0.5 pt-0.5">
                  <div className="flex items-center justify-between text-[10px] text-[#9fa4b8]">
                    <span>{t.renderDarkness}</span>
                    <span className="font-mono-ss14 text-[#d8dbe8]">{Math.round(layers.ambientDarkness * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.95}
                    step={0.05}
                    value={layers.ambientDarkness}
                    onChange={(e) => setLayers((prev) => ({ ...prev, ambientDarkness: Number(e.target.value) }))}
                    className="w-full accent-[#e6b812]"
                  />
                </div>
              )}
            </div>

            {/* Layers */}
            <div className="space-y-1.5 pt-1 border-t border-[#2d3144]">
              <div className="text-[10px] uppercase tracking-wider text-[#9fa4b8]">{t.renderLayers}</div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                {layerToggles.map(({ key, label }) => (
                  <label key={key} className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(layers[key])}
                      onChange={() => toggleLayer(key)}
                      className="accent-[#3e6c45]"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="h-12 px-3 bg-[#262835] border-t border-[#3a3e54] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setPreviewNonce((n) => n + 1)}
            disabled={!bounds || previewBusy}
            className="h-8 px-2.5 rounded-[2px] bg-[#2a2d3d] hover:bg-[#363a4f] border border-[#40455e] text-[11px] flex items-center gap-1.5 disabled:opacity-40"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${previewBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{t.renderRefresh}</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyPng()}
              disabled={!bounds || exportBusy}
              className="h-8 px-3 rounded-[2px] bg-[#2a2d3d] hover:bg-[#363a4f] border border-[#40455e] text-[11px] flex items-center gap-1.5 disabled:opacity-40"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#7ee08f]" aria-hidden="true" /> : <ClipboardCopy className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{copied ? t.copied : t.renderCopyPng}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={!bounds || exportBusy}
              className="h-8 px-3.5 rounded-[2px] bg-[#3e6c45] hover:bg-[#4b8053] border border-[#5ba366] text-[11px] font-semibold text-[#f0fff0] flex items-center gap-1.5 disabled:opacity-40"
            >
              {exportBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Download className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{exportBusy ? t.renderWorking : t.renderDownload}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
