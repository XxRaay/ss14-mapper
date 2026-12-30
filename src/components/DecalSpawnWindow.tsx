import { useMemo, useState } from 'react';
import { Eraser, Palette, RotateCw, Search, Star, X } from 'lucide-react';
import type { ColorPaletteDef, DecalProto } from '../types/ss14.ts';
import { FloatingWindow } from './FloatingWindow.tsx';
import { DecalIcon } from './SpritePreview.tsx';
import { getMessages, type UiLang } from '../i18n.ts';

const DECAL_CATEGORY_KEYS = [
  'fav',
  'all',
  'markings',
  'overlay',
  'tiles',
  'stairs',
  'lettering',
  'dirty',
  'flora',
  'crayons',
  'other',
] as const;

function splitColor(hex: string): { rgb: string; alpha: number } {
  if (hex.startsWith('#') && hex.length === 9) {
    return {
      rgb: hex.slice(0, 7).toLowerCase(),
      alpha: Math.max(0, Math.min(255, parseInt(hex.slice(7, 9), 16) || 255)),
    };
  }
  if (hex.startsWith('#') && hex.length === 7) {
    return { rgb: hex.toLowerCase(), alpha: 255 };
  }
  return { rgb: '#efb341', alpha: 200 };
}

function combineColor(rgb: string, alpha: number): string {
  const cleanRgb = rgb.startsWith('#') && rgb.length >= 7 ? rgb.slice(0, 7).toUpperCase() : '#FFFFFF';
  const a = Math.max(0, Math.min(255, Math.round(alpha))).toString(16).padStart(2, '0').toUpperCase();
  return `${cleanRgb}${a}`;
}

interface DecalSpawnWindowProps {
  uiLang: UiLang;
  decals: DecalProto[];
  palettes: ColorPaletteDef[];
  selectedId: string | null;
  eraseMode: boolean;
  decalColor: string;
  decalUseColor: boolean;
  decalSnap: boolean;
  decalAngle: number;
  decalZIndex: number;
  decalCleanable: boolean;
  favorites: Set<string>;
  onToggleFavorite: (id: string) => void;
  zIndex: number;
  onFocus: () => void;
  onClose: () => void;
  onSelect: (decal: DecalProto) => void;
  onToggleErase: () => void;
  onColorChange: (hex: string) => void;
  onToggleUseColor: () => void;
  onToggleSnap: () => void;
  onAngleChange: (deg: number) => void;
  onZIndexChange: (z: number) => void;
  onToggleCleanable: () => void;
}

export function DecalSpawnWindow({
  uiLang,
  decals,
  palettes,
  selectedId,
  eraseMode,
  decalColor,
  decalUseColor,
  decalSnap,
  decalAngle,
  decalZIndex,
  decalCleanable,
  favorites,
  onToggleFavorite,
  zIndex,
  onFocus,
  onClose,
  onSelect,
  onToggleErase,
  onColorChange,
  onToggleUseColor,
  onToggleSnap,
  onAngleChange,
  onZIndexChange,
  onToggleCleanable,
}: DecalSpawnWindowProps) {
  const t = getMessages(uiLang);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('markings');
  const [showPalettes, setShowPalettes] = useState(false);
  const [activePaletteId, setActivePaletteId] = useState<string>(palettes[0]?.id ?? 'Departmental');

  const { rgb, alpha } = splitColor(decalColor);

  const { visibleCategories, effectiveCategory } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of decals) {
      counts.set(d.category, (counts.get(d.category) ?? 0) + 1);
    }
    const visible = DECAL_CATEGORY_KEYS.filter(
      (key) => key === 'fav' || key === 'all' || (counts.get(key) ?? 0) > 0
    );
    const active = visible.includes(category as (typeof DECAL_CATEGORY_KEYS)[number]) ? category : 'all';
    return { visibleCategories: visible, effectiveCategory: active };
  }, [decals, category]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return decals.filter((d) => {
      if (!q && effectiveCategory === 'fav') {
        if (!favorites.has(d.id)) return false;
      } else if (!q && effectiveCategory !== 'all' && d.category !== effectiveCategory) {
        return false;
      }
      if (q) {
        return (
          d.id.toLowerCase().includes(q) ||
          d.folder.toLowerCase().includes(q) ||
          d.tags.some((t) => t.toLowerCase().includes(q)) ||
          (d.spriteState && d.spriteState.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [decals, query, effectiveCategory, favorites]);

  const activePalette = useMemo(
    () => palettes.find((p) => p.id === activePaletteId) ?? palettes[0] ?? null,
    [palettes, activePaletteId]
  );

  const selectedDecal = useMemo(
    () => decals.find((d) => d.id === selectedId) ?? null,
    [decals, selectedId]
  );

  return (
    <FloatingWindow
      title={t.winDecals}
      hotkeyLabel="F8"
      closeLabel={t.closeWindowAria}
      initialX={Math.max(12, Math.min(window.innerWidth - 356, 380))}
      initialY={54}
      initialWidth={Math.min(348, Math.max(280, window.innerWidth - 20))}
      initialHeight={Math.min(620, Math.max(440, window.innerHeight - 96))}
      minWidth={280}
      minHeight={360}
      zIndex={zIndex}
      onFocus={onFocus}
      onClose={onClose}
    >
      {/* Search + Erase */}
      <div className="p-2 border-b border-[#2e3144] flex gap-1.5 shrink-0">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[#8a90a8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchDecals}
            spellCheck={false}
            autoComplete="off"
            aria-label={t.searchDecalsAria}
            className="w-full h-8 pl-8 pr-2 text-[12px] rounded-[2px] bg-[#13141a] border border-[#3a3d54] text-[#fff5ee] placeholder:text-[#6f748d] focus:outline-none focus:border-[#a88b5e]"
          />
        </div>
        <button
          type="button"
          onClick={() => setQuery('')}
          disabled={!query}
          aria-label={t.clearSearch}
          className="h-8 w-8 shrink-0 flex items-center justify-center rounded-[2px] bg-[#3a3d54] hover:bg-[#4f5373] disabled:opacity-40 disabled:pointer-events-none border border-[#4c506e] text-[#fff5ee] transition-colors active:scale-[0.97]"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onToggleErase}
          aria-pressed={eraseMode}
          title={t.decalEraseTitle}
          className={`h-8 px-2.5 shrink-0 flex items-center gap-1 text-[11px] font-medium rounded-[2px] border transition-colors active:scale-[0.97] ${
            eraseMode
              ? 'bg-[#ab3232] border-[#e05252] text-[#fff5ee]'
              : 'bg-[#32354a] hover:bg-[#434761] border-[#464966] text-[#d9dced]'
          }`}
        >
          <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Category tabs */}
      <div className="px-2 py-1.5 border-b border-[#2e3144] flex flex-wrap gap-1 shrink-0 bg-[#17181f]">
        {visibleCategories.map((key) => {
          const active = effectiveCategory === key && !query.trim();
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setCategory(key);
                setQuery('');
              }}
              className={`px-2 py-0.5 text-[11px] rounded-[2px] border transition-colors ${
                active
                  ? key === 'fav'
                    ? 'bg-[#4f4324] border-[#e6b812] text-[#ffd966]'
                    : 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                  : key === 'fav'
                    ? 'bg-[#232531] hover:bg-[#313447] border-[#34384e] text-[#d4b85e]'
                    : 'bg-[#232531] hover:bg-[#313447] border-[#34384e] text-[#a6acc4]'
              }`}
            >
              {key === 'fav' ? `★ ${favorites.size}` : t.decalCats[key]}
            </button>
          );
        })}
      </div>

      {/* 6-column Icon Grid (matching SS14 DecalPlacerWindow) */}
      <div className="flex-1 min-h-0 overflow-y-auto ss14-scroll p-2 bg-[#14151a]">
        {filtered.length === 0 ? (
          <div className="h-full flex items-center justify-center p-6 text-center text-[#8a90a8] text-[12px]">
            {t.decalsEmpty}
          </div>
        ) : (
          <div className="grid grid-cols-6 gap-1">
            {filtered.map((dec) => {
              const selected = !eraseMode && selectedId === dec.id;
              const isFav = favorites.has(dec.id);
              const previewColor = decalUseColor || dec.defaultCustomColor ? decalColor : '#FFFFFF';
              return (
                <div
                  key={dec.id}
                  className={`relative aspect-square rounded-[2px] border flex items-center justify-center p-1 transition-colors ${
                    selected
                      ? 'bg-[#3e6c45] border-[#e6b812]'
                      : 'bg-[#232530] hover:bg-[#323648] border-[#323648]'
                  }`}
                >
                  <button
                    type="button"
                    title={`${dec.id}${dec.tags.length ? ` [${dec.tags.join(', ')}]` : ''}`}
                    onClick={() => onSelect(dec)}
                    className="w-full h-full flex items-center justify-center focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#a88b5e]"
                  >
                    <DecalIcon decal={dec} color={previewColor} size={36} />
                  </button>
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onToggleFavorite(dec.id);
                    }}
                    title={isFav ? t.favRemove : t.favAdd}
                    aria-label={isFav ? t.favRemoveAria(dec.id) : t.favAddAria(dec.id)}
                    className={`absolute top-0.5 right-0.5 w-3.5 h-3.5 flex items-center justify-center rounded-[1px] transition-opacity ${
                      isFav ? 'text-[#e6b812] opacity-100' : 'text-[#8e94ad] opacity-0 hover:opacity-100 focus:opacity-100'
                    }`}
                  >
                    <Star className="w-2.5 h-2.5" fill={isFav ? 'currentColor' : 'none'} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Color, Palettes & Placement Controls (matching SS14 DecalPlacerWindow) */}
      <div className="border-t border-[#2e3144] bg-[#1a1b22] p-2 flex flex-col gap-2 shrink-0 text-[11px]">
        {/* Color picker row + Palette button */}
        <div className="flex items-center gap-1.5">
          <input
            type="color"
            value={rgb}
            onChange={(e) => onColorChange(combineColor(e.target.value, alpha))}
            aria-label={t.decalColorAria}
            className="w-8 h-7 p-0 rounded-[2px] bg-[#13141a] border border-[#464966] cursor-pointer shrink-0"
          />
          <div className="flex-1 min-w-0 flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[10px] text-[#9fa4b8] font-mono-ss14 tabular-nums">
              <span>{decalColor}</span>
              <span>α {Math.round((alpha / 255) * 100)}%</span>
            </div>
            <input
              type="range"
              min={15}
              max={255}
              value={alpha}
              onChange={(e) => onColorChange(combineColor(rgb, Number(e.target.value)))}
              aria-label={t.decalAlphaAria}
              className="w-full h-1.5 accent-[#a88b5e] cursor-pointer"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowPalettes((v) => !v)}
            aria-pressed={showPalettes}
            title={t.palettesTitle}
            className={`h-7 px-2 flex items-center gap-1 rounded-[2px] border transition-colors shrink-0 ${
              showPalettes
                ? 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                : 'bg-[#2a2d3d] hover:bg-[#3a3e54] border-[#434763] text-[#d8dbe8]'
            }`}
          >
            <Palette className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.palettes}</span>
          </button>
        </div>

        {/* Expandable SS14 Palettes Drawer */}
        {showPalettes && activePalette && (
          <div className="rounded-[2px] bg-[#121319] border border-[#3a3d54] p-1.5 flex flex-col gap-1.5">
            <div className="flex flex-wrap gap-1">
              {palettes.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActivePaletteId(p.id)}
                  className={`px-1.5 py-0.5 text-[10px] rounded-[2px] border transition-colors ${
                    p.id === activePalette.id
                      ? 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                      : 'bg-[#20222e] hover:bg-[#2d3042] border-[#32364a] text-[#a6acc4]'
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto ss14-scroll">
              {activePalette.colors.map((c) => (
                <button
                  key={`${activePalette.id}-${c.name}`}
                  type="button"
                  title={`${c.name} (${c.hex})`}
                  onClick={() => onColorChange(c.hex)}
                  className={`w-5 h-5 rounded-[2px] border transition-transform hover:scale-110 ${
                    decalColor.toUpperCase() === c.hex.toUpperCase()
                      ? 'border-[#fff5ee] ring-1 ring-[#e6b812]'
                      : 'border-[#3a3d54]'
                  }`}
                  style={{ backgroundColor: c.hex }}
                  aria-label={`Цвет ${c.name}`}
                />
              ))}
            </div>
          </div>
        )}

        {/* Checkboxes row */}
        <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-[#d4d8e8]">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={decalUseColor}
              onChange={onToggleUseColor}
              className="accent-[#3e6c45]"
            />
            <span>{t.colorLabel}</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={decalSnap}
              onChange={onToggleSnap}
              className="accent-[#3e6c45]"
            />
            <span>{t.snapLabel}</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={decalCleanable}
              onChange={onToggleCleanable}
              className="accent-[#3e6c45]"
            />
            <span>{t.cleanableLabel}</span>
          </label>
        </div>

        {/* Rotation + Z-index */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 flex-1 min-w-0">
            <RotateCw className="w-3 h-3 text-[#9fa4b8] shrink-0" aria-hidden="true" />
            <span className="text-[#9fa4b8] shrink-0">{t.angleLabel}</span>
            <input
              type="number"
              min={0}
              max={359}
              step={90}
              value={decalAngle}
              onChange={(e) => onAngleChange((((Number(e.target.value) || 0) % 360) + 360) % 360)}
              aria-label={t.angleAria}
              className="w-14 h-6 px-1.5 font-mono-ss14 text-[11px] rounded-[2px] bg-[#13141a] border border-[#3a3d54] text-[#fff5ee] focus:outline-none focus:border-[#a88b5e]"
            />
            <button
              type="button"
              onClick={() => onAngleChange((decalAngle + 90) % 360)}
              className="h-6 px-1.5 text-[10px] rounded-[2px] bg-[#2a2d3d] hover:bg-[#3a3e54] border border-[#3f435d] text-[#d8dbe8]"
              title={t.rotate90Title}
            >
              +90°
            </button>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[#9fa4b8]">Z:</span>
            <input
              type="number"
              min={-100}
              max={100}
              value={decalZIndex}
              onChange={(e) => onZIndexChange(Math.max(-100, Math.min(100, Number(e.target.value) || 0)))}
              aria-label={t.zIndexAria}
              className="w-12 h-6 px-1.5 font-mono-ss14 text-[11px] rounded-[2px] bg-[#13141a] border border-[#3a3d54] text-[#fff5ee] focus:outline-none focus:border-[#a88b5e]"
            />
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="h-6 px-2.5 border-t border-[#2e3144] bg-[#181920] flex items-center justify-between gap-2 text-[10px] text-[#8a90a8] tabular-nums shrink-0">
        <span className="font-mono-ss14 truncate">
          {selectedDecal ? selectedDecal.id : `${t.shown}: ${filtered.length}`}
        </span>
        <span className="shrink-0">
          {filtered.length} / {decals.length}
        </span>
      </div>
    </FloatingWindow>
  );
}
