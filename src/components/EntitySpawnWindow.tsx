import { useMemo, useRef, useState } from 'react';
import { Eraser, Replace, Search, Star, Tag, X } from 'lucide-react';
import type { EntityProto, PlacementModeOption } from '../types/ss14.ts';
import { SS14_PIPE_COLORS } from '../engine/pipes.ts';
import { FloatingWindow } from './FloatingWindow.tsx';
import { EntityIcon } from './SpritePreview.tsx';
import { getMessages, type UiLang } from '../i18n.ts';

const ENTITY_CATEGORY_KEYS = [
  'fav',
  'all',
  'walls',
  'windows',
  'doors',
  'furniture',
  'power',
  'pipes',
  'floors',
  'machinery',
  'objects',
  'mobs',
  'markers',
] as const;

const PLACEMENT_MODE_KEYS: PlacementModeOption[] = [
  'Default',
  'SnapgridCenter',
  'SnapgridBorder',
  'AlignTileAny',
  'Free',
];

const ROW_HEIGHT = 48;
const OVERSCAN = 6;

interface EntitySpawnWindowProps {
  uiLang: UiLang;
  entities: EntityProto[];
  selectedId: string | null;
  eraseMode: boolean;
  replaceMode: boolean;
  placementMode: PlacementModeOption;
  pipeColor: string;
  pipeLayer: 0 | 1 | 2;
  pipeAutoShape: boolean;
  selectedIsPipe: boolean;
  favorites: Set<string>;
  onToggleFavorite: (id: string) => void;
  zIndex: number;
  onFocus: () => void;
  onClose: () => void;
  onSelect: (proto: EntityProto) => void;
  onToggleErase: () => void;
  onToggleReplace: () => void;
  onPlacementModeChange: (mode: PlacementModeOption) => void;
  onPipeColorChange: (hex: string) => void;
  onPipeLayerChange: (layer: 0 | 1 | 2) => void;
  onTogglePipeAutoShape: () => void;
}

export function EntitySpawnWindow({
  uiLang,
  entities,
  selectedId,
  eraseMode,
  replaceMode,
  placementMode,
  pipeColor,
  pipeLayer,
  pipeAutoShape,
  selectedIsPipe,
  favorites,
  onToggleFavorite,
  zIndex,
  onFocus,
  onClose,
  onSelect,
  onToggleErase,
  onToggleReplace,
  onPlacementModeChange,
  onPipeColorChange,
  onPipeLayerChange,
  onTogglePipeAutoShape,
}: EntitySpawnWindowProps) {
  const t = getMessages(uiLang);
  const [query, setQuery] = useState('');
  const [suffixQuery, setSuffixQuery] = useState('');
  const [suffixMenuOpen, setSuffixMenuOpen] = useState(false);
  const [category, setCategory] = useState<string>('walls');
  const [scrollTop, setScrollTop] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const resetScroll = () => {
    if (listRef.current) listRef.current.scrollTop = 0;
    setScrollTop(0);
  };

  // All unique suffixes sorted by frequency for quick autocomplete suggestions
  const suffixOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of entities) {
      const s = e.suffix?.trim();
      if (!s) continue;
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'))
      .map(([value, count]) => ({ value, count }));
  }, [entities]);

  const matchingSuffixOptions = useMemo(() => {
    const sq = suffixQuery.trim().toLowerCase();
    if (!sq) return suffixOptions.slice(0, 40);
    return suffixOptions.filter((o) => o.value.toLowerCase().includes(sq)).slice(0, 40);
  }, [suffixOptions, suffixQuery]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sq = suffixQuery.trim().toLowerCase();
    const hasSearch = Boolean(q || sq);
    return entities.filter((e) => {
      if (!hasSearch && category === 'fav') {
        if (!favorites.has(e.id)) return false;
      } else if (!hasSearch && category !== 'all' && e.category !== category) {
        return false;
      }
      if (sq) {
        if (!e.suffix || !e.suffix.toLowerCase().includes(sq)) return false;
      }
      if (q) {
        return (
          e.name.toLowerCase().includes(q) ||
          e.id.toLowerCase().includes(q) ||
          e.rawName.toLowerCase().includes(q) ||
          (e.suffix && e.suffix.toLowerCase().includes(q)) ||
          e.folder.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [entities, query, suffixQuery, category, favorites]);

  const containerHeight = listRef.current?.clientHeight || 420;
  const totalHeight = filtered.length * ROW_HEIGHT;
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIdx = Math.min(filtered.length, Math.ceil((scrollTop + containerHeight) / ROW_HEIGHT) + OVERSCAN);
  const visibleItems = filtered.slice(startIdx, endIdx);

  return (
    <FloatingWindow
      title={t.winEntities}
      hotkeyLabel="F5"
      closeLabel={t.closeWindowAria}
      initialX={14}
      initialY={54}
      initialWidth={352}
      initialHeight={Math.min(620, Math.max(420, window.innerHeight - 96))}
      minWidth={280}
      minHeight={300}
      zIndex={zIndex}
      onFocus={onFocus}
      onClose={onClose}
    >
      {/* Search + Suffix filter */}
      <div className="p-2 border-b border-[#2e3144] flex flex-col gap-1.5 shrink-0">
        <div className="flex gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#8a90a8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                resetScroll();
              }}
              placeholder={t.searchEntities}
              spellCheck={false}
              autoComplete="off"
              aria-label={t.searchEntitiesAria}
              className="w-full h-8 pl-8 pr-2 text-[12px] rounded-[2px] bg-[#13141a] border border-[#3a3d54] text-[#fff5ee] placeholder:text-[#6f748d] focus:outline-none focus:border-[#a88b5e]"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              resetScroll();
            }}
            disabled={!query}
            aria-label={t.clearSearch}
            className="h-8 w-8 shrink-0 flex items-center justify-center rounded-[2px] bg-[#3a3d54] hover:bg-[#4f5373] disabled:opacity-40 disabled:pointer-events-none border border-[#4c506e] text-[#fff5ee] transition-colors active:scale-[0.97]"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Dedicated suffix filter with live autocomplete */}
        <div className="relative flex gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Tag className="w-3.5 h-3.5 text-[#a88b5e] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              value={suffixQuery}
              onFocus={() => setSuffixMenuOpen(true)}
              onBlur={() => setTimeout(() => setSuffixMenuOpen(false), 120)}
              onChange={(e) => {
                setSuffixQuery(e.target.value);
                setSuffixMenuOpen(true);
                resetScroll();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setSuffixMenuOpen(false);
                }
              }}
              placeholder={t.searchSuffix}
              spellCheck={false}
              autoComplete="off"
              aria-label={t.searchSuffixAria}
              className={`w-full h-7 pl-8 pr-2 text-[11px] rounded-[2px] bg-[#13141a] border text-[#fff5ee] placeholder:text-[#6f748d] focus:outline-none focus:border-[#a88b5e] ${
                suffixQuery ? 'border-[#a88b5e]' : 'border-[#3a3d54]'
              }`}
            />
            {suffixMenuOpen && matchingSuffixOptions.length > 0 && (
              <div
                role="listbox"
                aria-label={t.suffixListAria}
                className="absolute left-0 right-0 top-[calc(100%+2px)] z-50 max-h-44 overflow-y-auto ss14-scroll rounded-[2px] bg-[#181922] border border-[#4c506e] shadow-xl"
              >
                {matchingSuffixOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={suffixQuery === opt.value}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setSuffixQuery(opt.value);
                      setSuffixMenuOpen(false);
                      resetScroll();
                    }}
                    className={`w-full px-2.5 py-1 flex items-center justify-between gap-2 text-left text-[11px] transition-colors ${
                      suffixQuery === opt.value
                        ? 'bg-[#3e6c45] text-[#fff5ee]'
                        : 'hover:bg-[#2a2d3d] text-[#d9dced]'
                    }`}
                  >
                    <span className="truncate">{opt.value}</span>
                    <span className="font-mono-ss14 text-[10px] text-[#8d93b0] shrink-0 tabular-nums">
                      {opt.count}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setSuffixQuery('');
              setSuffixMenuOpen(false);
              resetScroll();
            }}
            disabled={!suffixQuery}
            aria-label={t.clearSuffixAria}
            className="h-7 w-8 shrink-0 flex items-center justify-center rounded-[2px] bg-[#3a3d54] hover:bg-[#4f5373] disabled:opacity-40 disabled:pointer-events-none border border-[#4c506e] text-[#fff5ee] transition-colors active:scale-[0.97]"
          >
            <X className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* SS14 Erase / Replace / Placement Mode */}
      <div className="px-2 py-1.5 border-b border-[#2e3144] flex items-center gap-1.5 shrink-0">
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
          {t.erase}
        </button>
        <button
          type="button"
          onClick={onToggleReplace}
          aria-pressed={replaceMode}
          title={t.replaceTitle}
          className={`h-7 px-2.5 flex items-center gap-1.5 text-[11px] font-medium rounded-[2px] border transition-colors active:scale-[0.97] ${
            replaceMode
              ? 'bg-[#3e6c45] border-[#5a9c64] text-[#fff5ee]'
              : 'bg-[#32354a] hover:bg-[#434761] border-[#464966] text-[#d9dced]'
          }`}
        >
          <Replace className="w-3 h-3" aria-hidden="true" />
          {t.replace}
        </button>
        <select
          value={placementMode}
          onChange={(e) => onPlacementModeChange(e.target.value as PlacementModeOption)}
          aria-label={t.placementModeAria}
          className="flex-1 min-w-0 h-7 px-1.5 text-[11px] rounded-[2px] bg-[#13141a] border border-[#3a3d54] text-[#e8eaf5] focus:outline-none focus:border-[#a88b5e]"
        >
          {PLACEMENT_MODE_KEYS.map((m) => (
            <option key={m} value={m}>
              {t.placementModes[m]}
            </option>
          ))}
        </select>
      </div>

      {/* Category tabs */}
      <div className="px-2 py-1.5 border-b border-[#2e3144] flex flex-wrap gap-1 shrink-0 bg-[#17181f]">
        {ENTITY_CATEGORY_KEYS.map((key) => {
          const active = category === key && !query.trim() && !suffixQuery.trim();
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setCategory(key);
                setQuery('');
                setSuffixQuery('');
                resetScroll();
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
              {key === 'fav' ? `★ ${favorites.size}` : t.entityCats[key]}
            </button>
          );
        })}
      </div>

      {/* Contextual SS14 Atmos Pipe controls (shown in Pipes category or when a pipe is selected) */}
      {(category === 'pipes' || selectedIsPipe) && (
        <div className="px-2 py-1.5 border-b border-[#2e3144] bg-[#181b26] flex flex-col gap-1.5 shrink-0 text-[11px]">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <span className="text-[#9fa4b8]">{t.layer}</span>
              {([0, 1, 2] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => onPipeLayerChange(l)}
                  aria-pressed={pipeLayer === l}
                  title={t.pipeLayerTitles[l]}
                  className={`h-6 px-2 font-mono-ss14 text-[10px] rounded-[2px] border transition-colors ${
                    pipeLayer === l
                      ? 'bg-[#464966] border-[#a88b5e] text-[#fff5ee]'
                      : 'bg-[#232635] hover:bg-[#32364a] border-[#363a52] text-[#a6acc4]'
                  }`}
                >
                  {l + 1}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 cursor-pointer text-[#d4d8e8]" title={t.autoShapeTitle}>
              <input
                type="checkbox"
                checked={pipeAutoShape}
                onChange={onTogglePipeAutoShape}
                className="accent-[#3e6c45]"
              />
              <span>{t.autoShape}</span>
            </label>
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            <input
              type="color"
              value={pipeColor.slice(0, 7)}
              onChange={(e) => onPipeColorChange(e.target.value.toUpperCase())}
              aria-label={t.pipeColorAria}
              className="w-6 h-5 p-0 rounded-[2px] bg-[#13141a] border border-[#464966] cursor-pointer shrink-0"
            />
            {SS14_PIPE_COLORS.map((c) => {
              const label = uiLang === 'ru' ? c.name : c.nameEn;
              const active = pipeColor.slice(0, 7).toUpperCase() === c.hex.toUpperCase();
              return (
                <button
                  key={c.key}
                  type="button"
                  title={`${label} (${c.hex})`}
                  aria-label={`${label} (${c.hex})`}
                  onClick={() => onPipeColorChange(c.hex)}
                  className={`w-5 h-5 rounded-[2px] border transition-transform hover:scale-110 ${
                    active ? 'border-[#fff5ee] ring-1 ring-[#e6b812]' : 'border-[#3a3d54]'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Virtualized Prototype List */}
      <div
        ref={listRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 min-h-0 overflow-y-auto ss14-scroll relative bg-[#14151a]"
      >
        {filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center text-[#8a90a8] text-[12px]">
            {t.nothingFound}
            {(query || suffixQuery) && (
              <span className="mt-1 text-[11px] text-[#6f748d]">
                {query && <>«{query}»</>}
                {query && suffixQuery && ' + '}
                {suffixQuery && <>{t.suffixPrefix} «{suffixQuery}»</>}
              </span>
            )}
          </div>
        ) : (
          <div style={{ height: totalHeight, position: 'relative' }}>
            {visibleItems.map((proto, i) => {
              const idx = startIdx + i;
              const selected = !eraseMode && selectedId === proto.id;
              const hasAutoConnect = Boolean(proto.iconSmooth || proto.cableVis);
              const isFav = favorites.has(proto.id);
              return (
                <div
                  key={proto.id}
                  style={{
                    position: 'absolute',
                    top: idx * ROW_HEIGHT,
                    left: 0,
                    right: 0,
                    height: ROW_HEIGHT,
                  }}
                  className={`w-full px-2 flex items-center gap-2 border-b border-[#21232e] transition-colors ${
                    selected
                      ? 'bg-[#3e6c45]/90 hover:bg-[#3e6c45] border-l-2 border-l-[#e6b812]'
                      : 'bg-[#1c1d25] hover:bg-[#2a2d3d]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(proto)}
                    className="flex-1 min-w-0 h-full flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#a88b5e]"
                  >
                    <div className="w-10 h-10 shrink-0 rounded-[2px] bg-[#0f1016] border border-[#303447] flex items-center justify-center">
                      <EntityIcon proto={proto} size={34} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[12px] font-medium text-[#fff5ee] truncate">{proto.name}</span>
                        {proto.suffix && (
                          <span
                            role="button"
                            tabIndex={0}
                            title={t.filterBySuffix(proto.suffix)}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setSuffixQuery(proto.suffix ?? '');
                              resetScroll();
                            }}
                            onKeyDown={(ev) => {
                              if (ev.key === 'Enter' || ev.key === ' ') {
                                ev.preventDefault();
                                ev.stopPropagation();
                                setSuffixQuery(proto.suffix ?? '');
                                resetScroll();
                              }
                            }}
                            className={`text-[10px] px-1 py-0 rounded-[2px] border shrink-0 max-w-[100px] truncate transition-colors cursor-pointer ${
                              suffixQuery && proto.suffix.toLowerCase().includes(suffixQuery.trim().toLowerCase())
                                ? 'bg-[#a88b5e]/30 border-[#e6b812]/80 text-[#fff5ee]'
                                : 'bg-[#2f3245] border-transparent hover:border-[#a88b5e] text-[#d0c09a]'
                            }`}
                          >
                            {proto.suffix}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`font-mono-ss14 text-[10px] truncate ${selected ? 'text-[#d9f0dd]' : 'text-[#848aa3]'}`}>
                          {proto.id}
                        </span>
                        {hasAutoConnect && (
                          <span
                            title={t.autoBadgeTitle}
                            className="text-[9px] uppercase tracking-wider px-1 rounded-[2px] bg-[#262a3d] border border-[#4a5275] text-[#a8c2ff] shrink-0"
                          >
                            {t.autoBadge}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(proto.id)}
                    aria-label={isFav ? t.favRemoveAria(proto.name) : t.favAddAria(proto.name)}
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
        <span>{t.shown}: {filtered.length.toLocaleString(uiLang === 'ru' ? 'ru-RU' : 'en-US')}</span>
        <span>{t.total}: {entities.length.toLocaleString(uiLang === 'ru' ? 'ru-RU' : 'en-US')}</span>
      </div>
    </FloatingWindow>
  );
}
