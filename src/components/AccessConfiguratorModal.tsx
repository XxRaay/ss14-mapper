import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardCopy,
  ClipboardPaste,
  Lock,
  LockOpen,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { AccessGroupProto, AccessLevelProto, EntityProto, PlacedEntity } from '../types/ss14.ts';
import {
  entityHasAccessOverride,
  formatAccessSummary,
  getAccessGroupColor,
  getEntityAccessGroups,
  toggleAccessInGroup,
} from '../engine/access.ts';
import { EntityIcon } from './SpritePreview.tsx';
import type { UiLang } from '../i18n.ts';

interface AccessConfiguratorModalProps {
  uiLang: UiLang;
  entity: PlacedEntity;
  proto: EntityProto | null;
  accessLevels: AccessLevelProto[];
  accessGroups: AccessGroupProto[];
  copiedAccess: string[][] | null;
  onCopyAccess: (groups: string[][]) => void;
  onChangeAccess: (nextGroups: string[][]) => void;
  onResetOverride: () => void;
  onClose: () => void;
}

export function AccessConfiguratorModal({
  uiLang,
  entity,
  proto,
  accessLevels,
  accessGroups,
  copiedAccess,
  onCopyAccess,
  onChangeAccess,
  onResetOverride,
  onClose,
}: AccessConfiguratorModalProps) {
  const isRu = uiLang === 'ru';
  const [selectedGroupTab, setSelectedGroupTab] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [activeOrIdx, setActiveOrIdx] = useState(0);

  const groups = useMemo(() => getEntityAccessGroups(entity, proto), [entity, proto]);
  const hasOverride = entityHasAccessOverride(entity);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const safeOrIdx = groups.length === 0 ? 0 : Math.min(activeOrIdx, groups.length - 1);
  const currentAndTags = useMemo(() => new Set(groups[safeOrIdx] ?? []), [groups, safeOrIdx]);

  const levelMap = useMemo(() => {
    const m = new Map<string, AccessLevelProto>();
    for (const lv of accessLevels) m.set(lv.id, lv);
    return m;
  }, [accessLevels]);

  // Reverse map tag -> primary department color
  const tagColorMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const grp of accessGroups) {
      const col = getAccessGroupColor(grp.id);
      for (const tag of grp.tags) {
        if (!m.has(tag)) m.set(tag, col);
      }
    }
    return m;
  }, [accessGroups]);

  // Ordered department tabs (popular SS14 departments first!)
  const orderedGroups = useMemo(() => {
    const order = ['Command', 'Security', 'Engineering', 'Medical', 'Research', 'Cargo', 'Service', 'Silicon', 'Syndicate'];
    return [...accessGroups].sort((a, b) => {
      const ia = order.indexOf(a.id);
      const ib = order.indexOf(b.id);
      if (ia >= 0 || ib >= 0) return (ia >= 0 ? ia : 99) - (ib >= 0 ? ib : 99);
      return a.id.localeCompare(b.id);
    });
  }, [accessGroups]);

  const visibleLevels = useMemo(() => {
    let base: AccessLevelProto[];
    if (selectedGroupTab === 'ALL') {
      base = accessLevels;
    } else {
      const grp = accessGroups.find((g) => g.id === selectedGroupTab);
      if (!grp) base = accessLevels;
      else {
        const seen = new Set<string>();
        base = [];
        for (const tag of grp.tags) {
          if (seen.has(tag)) continue;
          seen.add(tag);
          base.push(levelMap.get(tag) ?? { id: tag, name: tag });
        }
      }
    }
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((lv) => lv.id.toLowerCase().includes(q) || lv.name.toLowerCase().includes(q));
  }, [selectedGroupTab, accessLevels, accessGroups, levelMap, search]);

  const metaName = useMemo(() => {
    const mc = entity.rawComponents?.find((c) => c?.type === 'MetaData');
    return typeof mc?.name === 'string' && mc.name ? mc.name : proto?.name ?? entity.protoId;
  }, [entity, proto]);

  const isCreatingNewGroup = activeOrIdx >= groups.length && groups.length > 0;
  const displayedGroupCount = Math.max(1, groups.length + (isCreatingNewGroup ? 1 : 0));

  const handleToggleTag = (tag: string) => {
    const targetIdx = isCreatingNewGroup ? groups.length : safeOrIdx;
    const next = toggleAccessInGroup(groups, targetIdx, tag);
    onChangeAccess(next);
    if (isCreatingNewGroup) {
      setActiveOrIdx(next.length - 1);
    }
  };

  const handleAddOrGroup = () => {
    setActiveOrIdx(groups.length);
    // Group will materialize as soon as user toggles the first tag
  };

  const handleRemoveOrGroup = (idx: number) => {
    const next = groups.filter((_, i) => i !== idx);
    onChangeAccess(next);
    setActiveOrIdx((prev) => Math.max(0, Math.min(prev, next.length - 1)));
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isRu ? 'Конфигуратор доступов' : 'Access Configurator'}
        className="ss14-window w-full max-w-3xl max-h-[86vh] rounded-[4px] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="ss14-window-header h-10 px-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#e6b812]" aria-hidden="true" />
            <h2 className="text-[13px] font-semibold text-[#fff5ee]">
              {isRu ? 'Конфигуратор доступов' : 'Access Configurator'}
            </h2>
            <span className="text-[10px] font-mono-ss14 px-1.5 py-0.5 rounded-[2px] bg-[#1b1e29] border border-[#3a3f57] text-[#9fa6c2]">
              AccessReader
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isRu ? 'Закрыть' : 'Close'}
            className="h-6 w-6 flex items-center justify-center rounded-[2px] text-[#9fa4b8] hover:text-[#fff5ee] hover:bg-[#ab3232] transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Target Entity Bar */}
        <div className="px-3 py-2 border-b border-[#2e3144] bg-[#151720] flex flex-wrap items-center gap-2.5 shrink-0">
          {proto && (
            <div className="w-10 h-10 rounded-[3px] bg-[#0e1017] border border-[#2f3347] flex items-center justify-center shrink-0">
              <EntityIcon proto={proto} size={32} />
            </div>
          )}
          <div className="flex-1 min-w-[160px]">
            <div className="text-[12px] font-semibold text-[#fff5ee] truncate">{metaName}</div>
            <div className="text-[10px] font-mono-ss14 text-[#8c94b0] truncate">
              {entity.protoId} · uid {entity.uid}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className={`px-2 py-0.5 rounded-[2px] text-[10px] font-mono-ss14 font-semibold border flex items-center gap-1 ${
                groups.length === 0
                  ? 'bg-[#1a3322] border-[#3e7a52] text-[#8ef0aa]'
                  : 'bg-[#3b221a] border-[#8c4e36] text-[#ffb899]'
              }`}
            >
              {groups.length === 0 ? <LockOpen className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
              {formatAccessSummary(groups)}
            </span>
            {hasOverride && (
              <span className="px-1.5 py-0.5 rounded-[2px] text-[9px] uppercase tracking-wider bg-[#3d3414] border border-[#8f7828] text-[#ffd966]">
                override
              </span>
            )}
          </div>
        </div>

        {/* OR-of-ANDs Access Groups */}
        <div className="px-3 py-2 border-b border-[#2e3144] bg-[#191b24] flex flex-col gap-1.5 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] uppercase tracking-wider text-[#9097b5] mr-1">
              {isRu ? 'Правило (ИЛИ-группы):' : 'Rule (OR groups):'}
            </span>
            {Array.from({ length: displayedGroupCount }).map((_, idx) => {
              const tags = groups[idx] ?? [];
              const active = idx === (isCreatingNewGroup ? activeOrIdx : safeOrIdx);
              return (
                <div
                  key={idx}
                  className={`flex items-center gap-1 rounded-[2px] border text-[11px] transition-colors ${
                    active
                      ? 'bg-[#2f3954] border-[#a88b5e] text-[#fff5ee]'
                      : 'bg-[#14161f] border-[#2f3347] text-[#a6aec9]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveOrIdx(idx)}
                    className="px-2 py-0.5 flex items-center gap-1"
                  >
                    <span className="text-[10px] font-mono-ss14">
                      {idx > 0 ? (isRu ? 'ИЛИ ' : 'OR ') : ''}#{idx + 1}
                    </span>
                    <span className="text-[10px] text-[#8d94b0]">
                      ({tags.length > 0 ? tags.join('+') : isRu ? 'пусто' : 'empty'})
                    </span>
                  </button>
                  {groups.length > 1 && idx < groups.length && (
                    <button
                      type="button"
                      onClick={() => handleRemoveOrGroup(idx)}
                      className="pr-1.5 text-[#8a90a8] hover:text-[#ff8080]"
                      title={isRu ? 'Удалить группу' : 'Remove group'}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={handleAddOrGroup}
              className="h-6 px-2 flex items-center gap-1 text-[10px] rounded-[2px] bg-[#22283a] hover:bg-[#303954] border border-[#3e4866] text-[#c8d6ff]"
            >
              <Plus className="w-3 h-3" />
              {isRu ? 'ИЛИ-группа' : 'OR group'}
            </button>
          </div>

          {/* Selected AND tags inside active group */}
          <div className="flex flex-wrap items-center gap-1 min-h-[24px]">
            {(isCreatingNewGroup ? [] : groups[safeOrIdx] ?? []).length === 0 ? (
              <span className="text-[10px] text-[#7c84a0]">
                {groups.length === 0
                  ? isRu
                    ? 'Нет требований — дверь открыта для всех. Нажмите любой доступ ниже, чтобы заблокировать.'
                    : 'No access required — open to everyone. Click any access below to restrict.'
                  : isRu
                    ? 'Выберите доступы ниже для новой ИЛИ-группы.'
                    : 'Select access levels below for this new OR group.'}
              </span>
            ) : (
              (groups[safeOrIdx] ?? []).map((tag, i) => {
                const lv = levelMap.get(tag);
                const col = tagColorMap.get(tag) ?? '#7c85a6';
                return (
                  <React.Fragment key={tag}>
                    {i > 0 && <span className="text-[9px] font-mono-ss14 text-[#7c84a0]">+</span>}
                    <button
                      type="button"
                      onClick={() => handleToggleTag(tag)}
                      style={{ borderColor: col }}
                      className="h-6 px-2 flex items-center gap-1 text-[10px] font-mono-ss14 rounded-[2px] bg-[#141722] hover:bg-[#3a1f1f] border text-[#fff5ee]"
                      title={isRu ? 'Нажмите, чтобы убрать' : 'Click to remove'}
                    >
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: col }} />
                      <span>{lv ? lv.name : tag}</span>
                      <X className="w-2.5 h-2.5 text-[#9fa4b8]" />
                    </button>
                  </React.Fragment>
                );
              })
            )}
          </div>
        </div>

        {/* Department Tabs & Search */}
        <div className="px-3 py-2 border-b border-[#2e3144] bg-[#161820] flex flex-col gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedGroupTab('ALL')}
              className={`h-6 px-2 text-[10px] font-medium rounded-[2px] border ${
                selectedGroupTab === 'ALL'
                  ? 'bg-[#3d4661] border-[#a88b5e] text-[#fff5ee]'
                  : 'bg-[#20222e] hover:bg-[#2a2d3d] border-[#32364a] text-[#9fa6c2]'
              }`}
            >
              {isRu ? `Все (${accessLevels.length})` : `All (${accessLevels.length})`}
            </button>
            {orderedGroups.map((grp) => {
              const col = getAccessGroupColor(grp.id);
              const active = selectedGroupTab === grp.id;
              return (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => setSelectedGroupTab(grp.id)}
                  style={active ? { borderColor: col, backgroundColor: `${col}33` } : undefined}
                  className={`h-6 px-2 text-[10px] font-medium rounded-[2px] border flex items-center gap-1.5 ${
                    active ? 'text-[#fff5ee]' : 'bg-[#20222e] hover:bg-[#2a2d3d] border-[#32364a] text-[#a6aec9]'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: col }} />
                  {grp.id}
                </button>
              );
            })}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#7a829e] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isRu ? 'Поиск доступа по имени или ID...' : 'Search access by name or ID...'}
              className="w-full h-7 pl-8 pr-2 text-[11px] rounded-[2px] bg-[#10121a] border border-[#32364a] text-[#fff5ee] focus:outline-none focus:border-[#a88b5e]"
            />
          </div>
        </div>

        {/* Access Level Grid (5 columns, matching SS14 AccessOverriderWindow.xaml!) */}
        <div className="flex-1 min-h-[160px] overflow-y-auto ss14-scroll p-3 bg-[#1a1b22]">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-1.5">
            {visibleLevels.map((lv) => {
              const selected = !isCreatingNewGroup && currentAndTags.has(lv.id);
              const col = tagColorMap.get(lv.id) ?? '#7c85a6';
              return (
                <button
                  key={lv.id}
                  type="button"
                  onClick={() => handleToggleTag(lv.id)}
                  style={
                    selected
                      ? { borderColor: col, backgroundColor: `${col}40`, boxShadow: `inset 0 0 0 1px ${col}66` }
                      : { borderLeftColor: col, borderLeftWidth: 3 }
                  }
                  className={`min-h-[38px] px-2 py-1 text-left rounded-[2px] border transition-colors flex flex-col justify-center ${
                    selected
                      ? 'text-[#fff5ee]'
                      : 'bg-[#212432] hover:bg-[#2c3145] border-[#32374c] text-[#c8cee6]'
                  }`}
                >
                  <span className="text-[11px] font-medium leading-tight truncate">{lv.name}</span>
                  <span className="text-[9px] font-mono-ss14 text-[#8c94b0] leading-tight truncate">{lv.id}</span>
                </button>
              );
            })}
          </div>
          {visibleLevels.length === 0 && (
            <div className="py-8 text-center text-[12px] text-[#7c84a0]">
              {isRu ? 'Ничего не найдено' : 'No matching access levels'}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-3 py-2 border-t border-[#2e3144] bg-[#151720] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onChangeAccess([]);
                setActiveOrIdx(0);
              }}
              className="h-7 px-2.5 flex items-center gap-1.5 text-[11px] rounded-[2px] bg-[#3a1f1f] hover:bg-[#522a2a] border border-[#753535] text-[#ffb3b3]"
            >
              <Trash2 className="w-3 h-3" />
              {isRu ? 'Открыть (сбросить все)' : 'Open (clear all)'}
            </button>
            <button
              type="button"
              onClick={() => onCopyAccess(groups)}
              className="h-7 px-2.5 flex items-center gap-1.5 text-[11px] rounded-[2px] bg-[#252838] hover:bg-[#34384e] border border-[#3d425c] text-[#dce2f5]"
            >
              <ClipboardCopy className="w-3 h-3" />
              {isRu ? 'Копировать' : 'Copy'}
            </button>
            <button
              type="button"
              disabled={!copiedAccess}
              onClick={() => {
                if (copiedAccess) {
                  onChangeAccess(copiedAccess.map((g) => [...g]));
                  setActiveOrIdx(0);
                }
              }}
              className="h-7 px-2.5 flex items-center gap-1.5 text-[11px] rounded-[2px] bg-[#252838] hover:bg-[#34384e] disabled:opacity-40 border border-[#3d425c] text-[#dce2f5]"
            >
              <ClipboardPaste className="w-3 h-3" />
              {isRu ? 'Вставить' : 'Paste'}
            </button>
            {hasOverride && (
              <button
                type="button"
                onClick={onResetOverride}
                className="h-7 px-2.5 flex items-center gap-1.5 text-[11px] rounded-[2px] bg-[#1d3340] hover:bg-[#27485a] border border-[#366a82] text-[#7be7ff]"
              >
                <RotateCcw className="w-3 h-3" />
                {isRu ? 'Сброс к прототипу' : 'Reset to proto'}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-7 px-4 text-[11px] font-medium rounded-[2px] bg-[#3e6c45] hover:bg-[#498052] border border-[#5a9c64] text-[#fff5ee]"
          >
            {isRu ? 'Готово' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );
}
