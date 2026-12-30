import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardCopy,
  Download,
  FileCode2,
  Upload,
  Wind,
  X,
} from 'lucide-react';
import type { DecalStorageFormat, EntityProto, LinkedPortsFormat, SerializedGridData, TileProto } from '../types/ss14.ts';
import { exportSS14MapYaml, importSS14MapYaml, type ImportResult } from '../engine/ss14MapIO.ts';
import { YamlHighlight } from './YamlHighlight.tsx';
import { getMessages, type UiLang } from '../i18n.ts';

interface MapIOModalProps {
  uiLang: UiLang;
  mode: 'export' | 'import';
  onModeChange: (m: 'export' | 'import') => void;
  grids: SerializedGridData[];
  activeGridUid: number;
  activeParallaxId?: string;
  mapExtraComponents?: Record<string, any>[];
  linkedPortsFormat?: LinkedPortsFormat;
  decalFormat?: DecalStorageFormat;
  entityProtos: Map<string, EntityProto>;
  tileProtos: Map<string, TileProto>;
  onImportComplete: (result: ImportResult) => void;
  onClose: () => void;
}

export function MapIOModal({
  uiLang,
  mode,
  onModeChange,
  grids,
  activeGridUid,
  activeParallaxId,
  mapExtraComponents,
  linkedPortsFormat,
  decalFormat,
  entityProtos,
  tileProtos,
  onImportComplete,
  onClose,
}: MapIOModalProps) {
  const t = getMessages(uiLang);
  const [fileName, setFileName] = useState('ss14_map.yml');
  const [category, setCategory] = useState<'Map' | 'Grid'>('Map');
  const [fixAtmosExport, setFixAtmosExport] = useState(true);
  const [copied, setCopied] = useState(false);

  const [importText, setImportText] = useState('');
  const [fixAtmosImport, setFixAtmosImport] = useState(true);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const exported = useMemo(() => {
    if (mode !== 'export') return null;
    return exportSS14MapYaml(grids, {
      category,
      activeGridUid,
      fixGridAtmos: fixAtmosExport,
      includeMapEntity: category === 'Map',
      parallaxId: activeParallaxId,
      mapExtraComponents: category === 'Map' ? mapExtraComponents : undefined,
      linkedPortsFormat,
      decalFormat,
      entityProtos,
      tileProtos,
    });
  }, [mode, grids, activeGridUid, category, fixAtmosExport, activeParallaxId, mapExtraComponents, linkedPortsFormat, decalFormat, entityProtos, tileProtos]);

  const importPreview = useMemo(() => {
    if (mode !== 'import' || !importText.trim()) return { result: null as ImportResult | null, error: null as string | null };
    try {
      const result = importSS14MapYaml(importText, {
        entityProtos,
        tileProtos,
        fixGridAtmos: fixAtmosImport,
      });
      return { result, error: null };
    } catch (err: any) {
      return { result: null, error: String(err?.message ?? err) };
    }
  }, [mode, importText, fixAtmosImport, entityProtos, tileProtos]);

  const handleCopy = async () => {
    if (!exported) return;
    try {
      await navigator.clipboard.writeText(exported.yaml);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    if (!exported) return;
    const name = fileName.trim().endsWith('.yml') ? fileName.trim() : `${fileName.trim() || 'map'}.yml`;
    const blob = new Blob([exported.yaml], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      setImportText(String(reader.result ?? ''));
    };
    reader.onerror = () => setImportError(t.fileReadError);
    reader.readAsText(file, 'utf-8');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.mapIoAria}
        className="ss14-window w-full max-w-3xl max-h-[86vh] rounded-[4px] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="ss14-window-header h-10 px-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-[#a88b5e]" aria-hidden="true" />
            <h2 className="text-[13px] font-semibold text-[#fff5ee]">{t.mapIoTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeWindowAria}
            className="h-6 w-6 flex items-center justify-center rounded-[2px] text-[#9fa4b8] hover:text-[#fff5ee] hover:bg-[#ab3232] transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-3 py-2 border-b border-[#2e3144] bg-[#17181f] flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onModeChange('export')}
            className={`h-7 px-3 flex items-center gap-1.5 text-[12px] font-medium rounded-[2px] border transition-colors ${
              mode === 'export'
                ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                : 'bg-[#252836] hover:bg-[#33374a] border-[#3a3e54] text-[#b4bad1]'
            }`}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            {t.exportTab}
          </button>
          <button
            type="button"
            onClick={() => onModeChange('import')}
            className={`h-7 px-3 flex items-center gap-1.5 text-[12px] font-medium rounded-[2px] border transition-colors ${
              mode === 'import'
                ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
                : 'bg-[#252836] hover:bg-[#33374a] border-[#3a3e54] text-[#b4bad1]'
            }`}
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            {t.importTab}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col p-3 gap-2.5 overflow-hidden bg-[#1a1b22]">
          {mode === 'export' && exported && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <input
                  type="text"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  spellCheck={false}
                  aria-label={t.fileNameAria}
                  className="h-7 px-2 font-mono-ss14 text-[11px] rounded-[2px] bg-[#13141a] border border-[#3a3d54] text-[#fff5ee] w-44 focus:outline-none focus:border-[#a88b5e]"
                />
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as 'Map' | 'Grid')}
                  aria-label={t.fileTypeAria}
                  className="h-7 px-2 text-[11px] rounded-[2px] bg-[#13141a] border border-[#3a3d54] text-[#fff5ee]"
                >
                  <option value="Map">{t.catMapOption}</option>
                  <option value="Grid">{t.catGridOption(activeGridUid)}</option>
                </select>
                <label className="flex items-center gap-1.5 text-[11px] text-[#d4d8e8] cursor-pointer" title={t.fixAtmosExportTitle}>
                  <input
                    type="checkbox"
                    checked={fixAtmosExport}
                    onChange={(e) => setFixAtmosExport(e.target.checked)}
                    className="accent-[#3e6c45]"
                  />
                  <Wind className="w-3.5 h-3.5 text-[#52b4e9]" aria-hidden="true" />
                  <span>fixgridatmos</span>
                </label>
              </div>

              <div className="px-2.5 py-1.5 rounded-[2px] bg-[#13151e] border border-[#2f3347] text-[11px] font-mono-ss14 text-[#b8c0dd] flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                <span>{t.statGrids} <b className="text-[#ffd966]">{exported.stats.grids}</b></span>
                <span>{t.statTiles} <b className="text-[#fff5ee]">{exported.stats.tiles}</b></span>
                <span>{t.statDecals} <b className="text-[#fff5ee]">{exported.stats.decals}</b></span>
                <span>{t.statEntities} <b className="text-[#fff5ee]">{exported.stats.entities}</b></span>
                <span>{t.statAtmos} <b className="text-[#52b4e9]">{exported.stats.atmosTiles}</b> ({exported.stats.atmosChunks} {t.statChunks})</span>
                {category === 'Map' && activeParallaxId && (
                  <span>{t.statParallax} <b className="text-[#c59eff]">{activeParallaxId}</b></span>
                )}
              </div>

              <div className="flex-1 min-h-0 flex flex-col">
                <YamlHighlight yaml={exported.yaml} maxLines={260} />
              </div>

              <div className="flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="h-8 px-3 flex items-center gap-1.5 text-[12px] rounded-[2px] bg-[#2f3347] hover:bg-[#3f445e] border border-[#464966] text-[#fff5ee]"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#7ee08f]" aria-hidden="true" /> : <ClipboardCopy className="w-3.5 h-3.5" aria-hidden="true" />}
                  <span>{copied ? t.copied : t.copyYaml}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="h-8 px-4 flex items-center gap-1.5 text-[12px] font-medium rounded-[2px] bg-[#3e6c45] hover:bg-[#498052] border border-[#5a9c64] text-[#fff5ee]"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.downloadYml}</span>
                </button>
              </div>
            </>
          )}

          {mode === 'import' && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".yml,.yaml,.txt"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-3 flex items-center gap-1.5 text-[12px] rounded-[2px] bg-[#2f3347] hover:bg-[#3f445e] border border-[#464966] text-[#fff5ee]"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  {t.pickYmlFile}
                </button>
                <label className="flex items-center gap-1.5 text-[11px] text-[#d4d8e8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fixAtmosImport}
                    onChange={(e) => setFixAtmosImport(e.target.checked)}
                    className="accent-[#3e6c45]"
                  />
                  <Wind className="w-3.5 h-3.5 text-[#52b4e9]" aria-hidden="true" />
                  <span>{t.fixAtmosImport}</span>
                </label>
              </div>

              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={t.importPlaceholder}
                spellCheck={false}
                className="flex-1 min-h-[160px] p-2.5 font-mono-ss14 text-[11px] rounded-[2px] bg-[#101117] border border-[#32364a] text-[#dce2f5] placeholder:text-[#656b85] focus:outline-none focus:border-[#a88b5e] resize-none ss14-scroll"
              />

              {(importError || importPreview.error) && (
                <div className="px-2.5 py-1.5 rounded-[2px] bg-[#3d1e1e] border border-[#8f3838] text-[11px] text-[#ffaaaa] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{importError || importPreview.error}</span>
                </div>
              )}

              {importPreview.result && (
                <div className="px-2.5 py-2 rounded-[2px] bg-[#131a16] border border-[#3e6c45]/70 text-[11px] font-mono-ss14 text-[#b7efc0] flex flex-wrap gap-x-4 gap-y-1">
                  <span>{t.statFormat} <b>v{importPreview.result.format}</b> ({importPreview.result.category})</span>
                  <span>{t.statGrids} <b>{importPreview.result.stats.grids}</b></span>
                  <span>{t.statTiles} <b>{importPreview.result.stats.tiles}</b></span>
                  <span>{t.statDecals} <b>{importPreview.result.stats.decals}</b></span>
                  <span>{t.statEntities} <b>{importPreview.result.stats.entities}</b></span>
                  <span className="text-[#8dd4ff]">
                    Atmos: {importPreview.result.atmosFixed ? t.atmosFixed(importPreview.result.stats.atmosTiles) : importPreview.result.stats.hadAtmos ? t.atmosOk(importPreview.result.stats.atmosTiles) : t.atmosMissing}
                  </span>
                  {importPreview.result.parallaxId && (
                    <span>{t.statParallax} <b className="text-[#c59eff]">{importPreview.result.parallaxId}</b></span>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={!importPreview.result || importPreview.result.grids.length === 0}
                  onClick={() => {
                    if (importPreview.result) {
                      onImportComplete(importPreview.result);
                      onClose();
                    }
                  }}
                  className="h-8 px-4 flex items-center gap-1.5 text-[12px] font-medium rounded-[2px] bg-[#3e6c45] hover:bg-[#498052] disabled:opacity-40 border border-[#5a9c64] text-[#fff5ee]"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  {t.loadToMap}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
