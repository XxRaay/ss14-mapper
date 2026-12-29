import { useMemo, useState } from 'react';
import { Eraser, Search, Star, X } from 'lucide-react';
import type { TileProto } from '../types/ss14.ts';
import { FloatingWindow } from './FloatingWindow.tsx';
import { TileIcon } from './SpritePreview.tsx';
import { getMessages, type UiLang } from '../i18n.ts';

const TILE_CATEGORY_KEYS = ['fav', 'all', 'space', 'plating', 'floors', 'planet', 'other'] as const;

interface TileSpawnWindowProps {
  uiLang: UiLang;
  tiles: TileProto[];
  selectedId: string | null;
  eraseMode: boolean;
  brushSize: number;
  favorites: Set<string>;
  onToggleFavorite: (id: string) => void;
  zIndex: number;
  onFocus: () => void;
  onClose: () => void;
  onSelect: (tile: TileProto) => void;
  onToggleErase: () => void;
  onBrushSizeChange: (size: number) => void;
}

export function TileSpawnWindow({
  uiLang,
  tiles,
  selectedId,
  eraseMode,
  brushSize,
  favorites,
  onToggleFavorite,
  zIndex,
  onFocus,
  onClose,
  onSelect,
  onToggleErase,
  onBrushSizeChange,
}: TileSpawnWindowProps) {
  const t = getMessages(uiLang);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tiles.filter((t) => {
      if (!q && category === 'fav') {
        if (!favorites.has(t.id)) return false;
      } else if (!q && category !== 'all' && t.category !== category) {
        return false;
      }
      if (q) {
        return (
          t.name.toLowerCase().includes(q) ||
          t.id.toLowerCase().includes(q) ||
          t.rawName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tiles, query, category, favorites]);

  return (
    <FloatingWindow
      title={t.winTiles}
      hotkeyLabel="F6"
      closeLabel={t.closeWindowAria}
      initialX={Math.max(8, Math.min(window.innerWidth - 328, window.innerWidth - 336))}
      initialY={54}
      initialWidth={Math.min(320, Math.max(260, window.innerWidth - 16))}
      initialHeight={Math.min(540, Math.max(360, window.innerHeight - 96))}
      minWidth={260}
      minHeight={260}
      zIndex={zIndex}
      onFocus={onFocus}
      onClose={onClose}
    >
      {/* Search */}
      <div className="p-2 border-b border-[#2e3144] flex gap-1.5 shrink-0">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[#8a90a8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchTiles}
            spellCheck={false}
            autoComplete="off"
            aria-label={t.searchTilesAria}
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
      </div>

      {/* Brush + Erase */}
      <div className="px-2 py-1.5 border-b border-[#2e3144] flex items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1">
          <span className="text-[11px] text-[#9fa4b8] mr-1">{t.brush}</span>
          {[1, 3].map((sz) => (
            <button
              key={sz}
              type="button"
              onClick={() => onBrushSizeChange(sz)}
              aria-pressed={brushSize === sz}
              className={`h-7 px-2 font-mono-ss14 text-[11px] rounded-[2px] border transition-colors ${
                brushSize === sz
                  ? 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                  : 'bg-[#2a2d3d] hover:bg-[#383c52] border-[#3d4159] text-[#b4bad1]'
              }`}
            >
              {sz}×{sz}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onToggleErase}
          aria-pressed={eraseMode}
          className={`h-7 px-2.5 flex items-center gap-1.5 text-[11px] font-medium rounded-[2px] border transition-colors active:scale-[0.97] ${
            eraseMode
              ? 'bg-[#ab3232] border-[#e05252] text-[#fff5ee]'
              : 'bg-[#32354a] hover:bg-[#434761] border-[#464966] text-[#d9dced]'
          }`}
        >
          <Eraser className="w-3 h-3" aria-hidden="true" />
          {t.toSpace}
        </button>
      </div>

      {/* Categories */}
      <div className="px-2 py-1.5 border-b border-[#2e3144] flex flex-wrap gap-1 shrink-0 bg-[#17181f]">
        {TILE_CATEGORY_KEYS.map((key) => {
          const active = category === key && !query.trim();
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
              {key === 'fav' ? `★ ${favorites.size}` : t.tileCats[key]}
            </button>
          );
        })}
      </div>

      {/* Tile List */}
      <div className="flex-1 min-h-0 overflow-y-auto ss14-scroll bg-[#14151a]">
        {filtered.length === 0 ? (
          <div className="h-full flex items-center justify-center p-6 text-center text-[#8a90a8] text-[12px]">
            {t.tilesEmpty}
          </div>
        ) : (
          <div className="flex flex-col">
            {filtered.map((tile) => {
              const selected = !eraseMode && selectedId === tile.id;
              const isFav = favorites.has(tile.id);
              return (
                <div
                  key={tile.id}
                  className={`w-full px-2 py-1.5 flex items-center gap-2 border-b border-[#21232e] transition-colors ${
                    selected
                      ? 'bg-[#3e6c45]/90 hover:bg-[#3e6c45] border-l-2 border-l-[#e6b812]'
                      : 'bg-[#1c1d25] hover:bg-[#2a2d3d]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(tile)}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#a88b5e]"
                  >
                    <TileIcon tile={tile} size={34} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-medium text-[#fff5ee] truncate">{tile.name}</div>
                      <div className={`font-mono-ss14 text-[10px] truncate ${selected ? 'text-[#d9f0dd]' : 'text-[#848aa3]'}`}>
                        {tile.id}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(tile.id)}
                    aria-label={isFav ? t.favRemoveAria(tile.name) : t.favAddAria(tile.name)}
                    title={isFav ? t.favRemove : t.favAdd}
                    className={`w-6 h-6 shrink-0 flex items-center justify-center rounded-[2px] transition-colors ${
                      isFav ? 'text-[#e6b812]' : 'text-[#5c627a] hover:text-[#d0c09a]'
                    }`}
                  >
                    <Star className="w-3.5 h-3.5" fill={isFav ? 'currentColor' : 'none'} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer count */}
      <div className="h-6 px-2.5 border-t border-[#2e3144] bg-[#181920] flex items-center justify-between text-[10px] text-[#8a90a8] tabular-nums shrink-0">
        <span>{t.tilesCount(filtered.length)}</span>
        <span>{t.total}: {tiles.length}</span>
      </div>
    </FloatingWindow>
  );
}
