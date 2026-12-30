import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Link2,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { EntityProto, PlacedEntity, SerializedGridData } from '../types/ss14.ts';
import {
  buildDefaultComponent,
  deleteEntityComponentField,
  getContainedEntityUids,
  getGridExtraComponentList,
  inferVvValueKind,
  isPlainObject,
  mergeEntityComponents,
  parseAngle,
  parseVec2,
  parseVvComponentsYaml,
  removeEntityComponent,
  resetEntityComponentOverride,
  restoreMissingComponent,
  serializeVvComponentsYaml,
  setEntityComponentField,
  upsertEntityComponent,
  type VvComponentCatalogItem,
  type VvComponentEntry,
  COMMON_SS14_COMPONENTS,
} from '../engine/vv.ts';
import { collectAllLinksForGrid, formatDeviceAddress } from '../engine/deviceLink.ts';
import { FloatingWindow } from './FloatingWindow.tsx';
import { EntityIcon } from './SpritePreview.tsx';
import { YamlHighlight } from './YamlHighlight.tsx';
import type { UiLang } from '../i18n.ts';

export type VvTarget =
  | { kind: 'entity'; uid: number }
  | { kind: 'grid'; uid: number };

interface ViewVariablesWindowProps {
  uiLang: UiLang;
  target: VvTarget;
  grid: SerializedGridData | null;
  entity: PlacedEntity | null;
  entityProto: EntityProto | null;
  allEntities: PlacedEntity[];
  entityProtoMap: Map<string, EntityProto>;
  componentCatalog: VvComponentCatalogItem[];
  onEnsureCatalog: () => void;
  onUpdateEntity: (prev: PlacedEntity, next: PlacedEntity) => void;
  onDeleteEntity: (uid: number) => void;
  onUpdateGrid: (uid: number, patch: Partial<SerializedGridData>) => void;
  onOpenEntityVv: (uid: number) => void;
  onOpenLinkTool?: (sourceUid: number) => void;
  onOpenAccessConfigurator?: (uid: number) => void;
  initialX: number;
  initialY: number;
  zIndex: number;
  onFocus: () => void;
  onClose: () => void;
}

type VvTab = 'vars' | 'comps' | 'relations' | 'yaml';

interface PropEditorProps {
  label: string;
  value: unknown;
  path: Array<string | number>;
  readOnly?: boolean;
  onChange: (path: Array<string | number>, nextVal: unknown) => void;
  onDelete?: (path: Array<string | number>) => void;
  onOpenEntity?: (uid: number) => void;
  depth?: number;
}

function VvValueEditor({
  label,
  value,
  path,
  readOnly,
  onChange,
  onDelete,
  onOpenEntity,
  depth = 0,
}: PropEditorProps) {
  const kind = inferVvValueKind(label, value);
  const [expanded, setExpanded] = useState(depth < 1);
  const [newKey, setNewKey] = useState('');
  const [newType, setNewType] = useState<'string' | 'number' | 'boolean' | 'array' | 'object'>('string');

  const handleAddEntry = () => {
    const defaultVal =
      newType === 'number'
        ? 0
        : newType === 'boolean'
          ? false
          : newType === 'array'
            ? []
            : newType === 'object'
              ? {}
              : '';
    if (Array.isArray(value)) {
      onChange(path, [...value, defaultVal]);
      setExpanded(true);
      return;
    }
    if (isPlainObject(value) && newKey.trim()) {
      onChange([...path, newKey.trim()], defaultVal);
      setNewKey('');
      setExpanded(true);
    }
  };

  const rowBg = depth % 2 === 0 ? 'bg-[#1a1c26]' : 'bg-[#161821]';

  if (kind === 'object' || kind === 'array') {
    const entries = Array.isArray(value)
      ? value.map((v, i) => [String(i), v] as const)
      : Object.entries(value as Record<string, any>).filter(([k]) => k !== '__ss14Type');
    const tag = !Array.isArray(value) && typeof (value as any).__ss14Type === 'string' ? (value as any).__ss14Type : '';

    return (
      <div className="border-b border-[#252836]/80">
        <div className={`flex items-center gap-1.5 px-2 py-1 text-[11px] ${rowBg} hover:bg-[#232635]`}>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="flex items-center gap-1 min-w-0 flex-1 text-left"
          >
            {expanded ? (
              <ChevronDown className="w-3 h-3 text-[#8e95b0] shrink-0" />
            ) : (
              <ChevronRight className="w-3 h-3 text-[#8e95b0] shrink-0" />
            )}
            <span className="font-mono-ss14 text-[#9cc2ff] truncate">{label}</span>
            <span className="text-[10px] text-[#7c839e] shrink-0">
              {Array.isArray(value) ? `List[${entries.length}]` : `Dict{${entries.length}}`}
              {tag ? ` ${tag}` : ''}
            </span>
          </button>
          {!readOnly && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(path)}
              className="p-0.5 text-[#757c96] hover:text-[#ff7878]"
              title="Delete field"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
        {expanded && (
          <div className="pl-3 border-l border-[#2d3145] ml-2">
            {entries.map(([k, v]) => (
              <VvValueEditor
                key={k}
                label={k}
                value={v}
                path={[...path, Array.isArray(value) ? Number(k) : k]}
                readOnly={readOnly}
                onChange={onChange}
                onDelete={onDelete}
                onOpenEntity={onOpenEntity}
                depth={depth + 1}
              />
            ))}
            {!readOnly && (
              <div className="flex items-center gap-1 px-2 py-1 bg-[#14161e]">
                {!Array.isArray(value) && (
                  <input
                    type="text"
                    value={newKey}
                    onChange={(e) => setNewKey(e.target.value)}
                    placeholder="key..."
                    className="h-5 px-1.5 w-24 text-[10px] font-mono-ss14 rounded-[2px] bg-[#0f1017] border border-[#32364a] text-[#fff5ee] focus:outline-none focus:border-[#a88b5e]"
                  />
                )}
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as any)}
                  className="h-5 px-1 text-[10px] rounded-[2px] bg-[#0f1017] border border-[#32364a] text-[#c8cee6]"
                >
                  <option value="string">str</option>
                  <option value="number">num</option>
                  <option value="boolean">bool</option>
                  <option value="array">list</option>
                  <option value="object">dict</option>
                </select>
                <button
                  type="button"
                  onClick={handleAddEntry}
                  className="h-5 px-1.5 flex items-center gap-0.5 text-[10px] rounded-[2px] bg-[#2a3147] hover:bg-[#384260] border border-[#454f70] text-[#dce4ff]"
                >
                  <Plus className="w-2.5 h-2.5" />
                  add
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`flex items-center gap-2 px-2 py-1 text-[11px] border-b border-[#252836]/80 ${rowBg} hover:bg-[#222533]`}>
      <span className="font-mono-ss14 text-[#b8c4e0] w-[36%] min-w-[96px] truncate shrink-0" title={label}>
        {label}
      </span>
      <div className="flex-1 min-w-0 flex items-center gap-1.5">
        {kind === 'boolean' && (
          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              disabled={readOnly}
              checked={Boolean(value)}
              onChange={(e) => onChange(path, e.target.checked)}
              className="accent-[#3e6c45]"
            />
            <span className={`font-mono-ss14 text-[10px] ${value ? 'text-[#7ee08f]' : 'text-[#ff9c9c]'}`}>
              {value ? 'True' : 'False'}
            </span>
          </label>
        )}

        {kind === 'number' && (
          <input
            type="number"
            step="any"
            disabled={readOnly}
            value={Number.isFinite(Number(value)) ? String(value) : '0'}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) onChange(path, n);
            }}
            className="w-full h-6 px-1.5 font-mono-ss14 text-[11px] rounded-[2px] bg-[#10121a] border border-[#34384e] text-[#ffd97a] focus:outline-none focus:border-[#a88b5e]"
          />
        )}

        {kind === 'entityUid' && (
          <div className="flex items-center gap-1.5 w-full">
            <input
              type="number"
              disabled={readOnly}
              value={String(value)}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isInteger(n)) onChange(path, n);
              }}
              className="w-24 h-6 px-1.5 font-mono-ss14 text-[11px] rounded-[2px] bg-[#10121a] border border-[#34384e] text-[#52e6ff] focus:outline-none focus:border-[#a88b5e]"
            />
            {onOpenEntity && (
              <button
                type="button"
                onClick={() => onOpenEntity(Number(value))}
                className="h-6 px-1.5 flex items-center gap-1 text-[10px] rounded-[2px] bg-[#1d3340] hover:bg-[#27485a] border border-[#366a82] text-[#7be7ff]"
                title="Open VV"
              >
                <ExternalLink className="w-2.5 h-2.5" />
                VV
              </button>
            )}
          </div>
        )}

        {kind === 'color' && (() => {
          const str = String(value);
          const hex6 = str.length >= 7 ? str.slice(0, 7) : '#FFFFFF';
          const alphaTail = str.length === 9 ? str.slice(7, 9) : '';
          return (
            <div className="flex items-center gap-1.5 w-full">
              <input
                type="color"
                disabled={readOnly}
                value={/^#[0-9a-fA-F]{6}$/.test(hex6) ? hex6 : '#FFFFFF'}
                onChange={(e) => onChange(path, `${e.target.value.toUpperCase()}${alphaTail}`)}
                className="h-6 w-7 rounded-[2px] bg-transparent border border-[#34384e] cursor-pointer shrink-0"
              />
              <input
                type="text"
                disabled={readOnly}
                value={str}
                onChange={(e) => onChange(path, e.target.value)}
                className="flex-1 min-w-0 h-6 px-1.5 font-mono-ss14 text-[11px] rounded-[2px] bg-[#10121a] border border-[#34384e] text-[#e6c4ff] focus:outline-none focus:border-[#a88b5e]"
              />
            </div>
          );
        })()}

        {kind === 'vec2' && (() => {
          const vec = parseVec2(value) ?? [0, 0];
          return (
            <div className="flex items-center gap-1 w-full">
              <span className="text-[9px] text-[#8d94b0]">X</span>
              <input
                type="number"
                step="any"
                disabled={readOnly}
                value={String(vec[0])}
                onChange={(e) => {
                  const nx = Number(e.target.value);
                  if (Number.isFinite(nx)) onChange(path, `${nx},${vec[1]}`);
                }}
                className="flex-1 min-w-0 h-6 px-1 font-mono-ss14 text-[11px] rounded-[2px] bg-[#10121a] border border-[#34384e] text-[#98e8b0] focus:outline-none focus:border-[#a88b5e]"
              />
              <span className="text-[9px] text-[#8d94b0]">Y</span>
              <input
                type="number"
                step="any"
                disabled={readOnly}
                value={String(vec[1])}
                onChange={(e) => {
                  const ny = Number(e.target.value);
                  if (Number.isFinite(ny)) onChange(path, `${vec[0]},${ny}`);
                }}
                className="flex-1 min-w-0 h-6 px-1 font-mono-ss14 text-[11px] rounded-[2px] bg-[#10121a] border border-[#34384e] text-[#98e8b0] focus:outline-none focus:border-[#a88b5e]"
              />
            </div>
          );
        })()}

        {kind === 'angle' && (() => {
          const parsed = parseAngle(value) ?? { value: 0, unit: 'rad' as const };
          return (
            <div className="flex items-center gap-1 w-full">
              <input
                type="number"
                step="any"
                disabled={readOnly}
                value={String(Math.round(parsed.value * 1e5) / 1e5)}
                onChange={(e) => {
                  const nv = Number(e.target.value);
                  if (Number.isFinite(nv)) onChange(path, `${nv} ${parsed.unit}`);
                }}
                className="flex-1 min-w-0 h-6 px-1.5 font-mono-ss14 text-[11px] rounded-[2px] bg-[#10121a] border border-[#34384e] text-[#ffd97a] focus:outline-none focus:border-[#a88b5e]"
              />
              <button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  if (parsed.unit === 'rad') {
                    onChange(path, `${Math.round(((parsed.value * 180) / Math.PI) * 100) / 100} deg`);
                  } else {
                    onChange(path, `${Math.round(((parsed.value * Math.PI) / 180) * 1e5) / 1e5} rad`);
                  }
                }}
                className="h-6 px-1.5 font-mono-ss14 text-[10px] rounded-[2px] bg-[#252838] hover:bg-[#34384e] border border-[#3d425c] text-[#d8dbe8]"
              >
                {parsed.unit}
              </button>
            </div>
          );
        })()}

        {kind === 'string' && (
          <input
            type="text"
            disabled={readOnly}
            value={String(value)}
            onChange={(e) => onChange(path, e.target.value)}
            className="w-full h-6 px-1.5 font-mono-ss14 text-[11px] rounded-[2px] bg-[#10121a] border border-[#34384e] text-[#e8ecf7] focus:outline-none focus:border-[#a88b5e]"
          />
        )}

        {kind === 'null' && (
          <div className="flex items-center gap-1.5">
            <span className="font-mono-ss14 text-[10px] text-[#7c839e]">null</span>
            {!readOnly && (
              <button
                type="button"
                onClick={() => onChange(path, '')}
                className="h-5 px-1.5 text-[9px] rounded-[2px] bg-[#252838] hover:bg-[#34384e] border border-[#3d425c] text-[#c8cee6]"
              >
                set
              </button>
            )}
          </div>
        )}
      </div>

      {!readOnly && onDelete && (
        <button
          type="button"
          onClick={() => onDelete(path)}
          className="p-0.5 text-[#69708a] hover:text-[#ff7878] shrink-0"
          title="Delete field"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}

export function ViewVariablesWindow({
  uiLang,
  target,
  grid,
  entity,
  entityProto,
  allEntities,
  entityProtoMap,
  componentCatalog,
  onEnsureCatalog,
  onUpdateEntity,
  onDeleteEntity,
  onUpdateGrid,
  onOpenEntityVv,
  onOpenLinkTool,
  onOpenAccessConfigurator,
  initialX,
  initialY,
  zIndex,
  onFocus,
  onClose,
}: ViewVariablesWindowProps) {
  const isRu = uiLang === 'ru';
  const [tab, setTab] = useState<VvTab>('comps');
  const [protoDefaults, setProtoDefaults] = useState<Record<string, any>[] | null>(null);
  const [loadingProto, setLoadingProto] = useState(false);
  const [compSearch, setCompSearch] = useState('');
  const [selectedCompType, setSelectedCompType] = useState<string | null>(null);
  const [showAddComp, setShowAddComp] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const [newFieldKey, setNewFieldKey] = useState('');
  const [newFieldType, setNewFieldType] = useState<'string' | 'number' | 'boolean' | 'array' | 'object'>('string');
  const [copiedUid, setCopiedUid] = useState(false);
  const [editingYaml, setEditingYaml] = useState(false);
  const [yamlDraft, setYamlDraft] = useState('');
  const [yamlError, setYamlError] = useState<string | null>(null);

  const isEntity = target.kind === 'entity';
  const protoId = isEntity ? entity?.protoId ?? '' : '';

  useEffect(() => {
    if (!isEntity || !protoId) {
      setProtoDefaults(null);
      return;
    }
    let cancelled = false;
    setLoadingProto(true);
    fetch(`/api/entity-components?proto=${encodeURIComponent(protoId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled) setProtoDefaults(Array.isArray(data?.components) ? data.components : null);
      })
      .catch(() => {
        if (!cancelled) setProtoDefaults(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingProto(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isEntity, protoId]);

  const components: VvComponentEntry[] = useMemo(() => {
    if (isEntity && entity) {
      return mergeEntityComponents(entity, protoDefaults, grid?.uid ?? 0);
    }
    if (!isEntity && grid) {
      return getGridExtraComponentList(grid);
    }
    return [];
  }, [isEntity, entity, protoDefaults, grid]);

  const filteredComponents = useMemo(() => {
    const q = compSearch.trim().toLowerCase();
    if (!q) return components;
    return components.filter((c) => c.type.toLowerCase().includes(q));
  }, [components, compSearch]);

  const selectedComp = useMemo(
    () => (selectedCompType ? components.find((c) => c.type === selectedCompType) ?? null : null),
    [components, selectedCompType]
  );

  const catalogOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ type: string; count: number }> = [];
    for (const key of Object.keys(COMMON_SS14_COMPONENTS)) {
      seen.add(key);
      const hit = componentCatalog.find((c) => c.type === key);
      list.push({ type: key, count: hit?.count ?? 0 });
    }
    for (const c of componentCatalog) {
      if (!seen.has(c.type)) {
        seen.add(c.type);
        list.push({ type: c.type, count: c.count });
      }
    }
    const q = addSearch.trim().toLowerCase();
    return (q ? list.filter((x) => x.type.toLowerCase().includes(q)) : list).slice(0, 120);
  }, [componentCatalog, addSearch]);

  const containedItems = useMemo(() => (entity ? getContainedEntityUids(entity) : []), [entity]);

  const relatedLinks = useMemo(() => {
    if (!entity) return { outgoing: [] as Array<{ sink: PlacedEntity; pairs: [string, string][] }>, incoming: [] as Array<{ source: PlacedEntity; pairs: [string, string][] }> };
    const all = collectAllLinksForGrid(allEntities);
    return {
      outgoing: all.filter((l) => l.source.uid === entity.uid).map((l) => ({ sink: l.sink, pairs: l.pairs })),
      incoming: all.filter((l) => l.sink.uid === entity.uid).map((l) => ({ source: l.source, pairs: l.pairs })),
    };
  }, [entity, allEntities]);

  const overridesYaml = useMemo(() => {
    if (isEntity && entity) {
      let out = serializeVvComponentsYaml(entity.rawComponents ?? []);
      if (entity.missingComponents && entity.missingComponents.length > 0) {
        out += `\nmissingComponents:\n${entity.missingComponents.map((m) => `- ${m}`).join('\n')}\n`;
      }
      return out;
    }
    if (!isEntity && grid) {
      return serializeVvComponentsYaml(grid.extraComponents ?? []);
    }
    return '[]\n';
  }, [isEntity, entity, grid]);

  const metaName = useMemo(() => {
    if (!isEntity) return grid?.name ?? `Grid #${target.uid}`;
    const mc = entity?.rawComponents?.find((c) => c?.type === 'MetaData');
    return typeof mc?.name === 'string' && mc.name ? mc.name : entityProto?.name ?? entity?.protoId ?? `#${target.uid}`;
  }, [isEntity, grid, entity, entityProto, target.uid]);

  const windowTitle = isEntity
    ? `VV — ${metaName} (#${target.uid})`
    : `VV — Grid #${target.uid} (${grid?.name ?? 'grid'})`;

  const handleFieldChange = (comp: VvComponentEntry, path: Array<string | number>, nextVal: unknown) => {
    if (isEntity && entity) {
      const nextEnt = setEntityComponentField(entity, comp.type, path, nextVal, comp.protoData);
      onUpdateEntity(entity, nextEnt);
    } else if (!isEntity && grid) {
      if (comp.type === 'MetaData' && path[0] === 'name') {
        onUpdateGrid(grid.uid, { name: String(nextVal) });
      } else if (comp.type === 'Transform' && path[0] === 'pos') {
        const v = parseVec2(nextVal);
        if (v) onUpdateGrid(grid.uid, { offsetX: v[0], offsetY: v[1] });
      } else {
        const extras = (grid.extraComponents ?? []).map((c) => ({ ...c }));
        const idx = extras.findIndex((c) => c?.type === comp.type);
        if (idx >= 0) {
          const fakeEnt: PlacedEntity = { uid: 0, protoId: '', x: 0, y: 0, rotation: 0, rawComponents: extras };
          const updated = setEntityComponentField(fakeEnt, comp.type, path, nextVal);
          onUpdateGrid(grid.uid, { extraComponents: updated.rawComponents });
        }
      }
    }
  };

  const handleFieldDelete = (comp: VvComponentEntry, path: Array<string | number>) => {
    if (isEntity && entity) {
      const nextEnt = deleteEntityComponentField(entity, comp.type, path, comp.protoData);
      onUpdateEntity(entity, nextEnt);
    } else if (!isEntity && grid && grid.extraComponents) {
      const fakeEnt: PlacedEntity = { uid: 0, protoId: '', x: 0, y: 0, rotation: 0, rawComponents: grid.extraComponents };
      const updated = deleteEntityComponentField(fakeEnt, comp.type, path);
      onUpdateGrid(grid.uid, { extraComponents: updated.rawComponents });
    }
  };

  const handleAddComponent = (type: string) => {
    const def = buildDefaultComponent(type, componentCatalog);
    if (isEntity && entity) {
      onUpdateEntity(entity, upsertEntityComponent(entity, def));
    } else if (!isEntity && grid) {
      if (type === 'Shuttle') {
        onUpdateGrid(grid.uid, { isShuttle: true });
      } else {
        const rest = (grid.extraComponents ?? []).filter((c) => c?.type !== type);
        onUpdateGrid(grid.uid, { extraComponents: [...rest, def] });
      }
    }
    setShowAddComp(false);
    setAddSearch('');
    setSelectedCompType(type);
    setTab('comps');
  };

  const handleRemoveComponent = (compType: string) => {
    if (isEntity && entity) {
      onUpdateEntity(entity, removeEntityComponent(entity, compType, protoDefaults));
    } else if (!isEntity && grid) {
      if (compType === 'Shuttle') {
        onUpdateGrid(grid.uid, { isShuttle: false });
      } else {
        const next = (grid.extraComponents ?? []).filter((c) => c?.type !== compType);
        onUpdateGrid(grid.uid, { extraComponents: next.length > 0 ? next : undefined });
      }
    }
    if (selectedCompType === compType) setSelectedCompType(null);
  };

  const handleResetComponentOverride = (compType: string) => {
    if (isEntity && entity) {
      onUpdateEntity(entity, resetEntityComponentOverride(entity, compType));
    }
  };

  const handleRestoreMissingComponent = (compType: string) => {
    if (isEntity && entity) {
      onUpdateEntity(entity, restoreMissingComponent(entity, compType));
    }
  };

  const handleAddFieldToSelectedComp = () => {
    if (!selectedComp || !newFieldKey.trim()) return;
    const defaultVal =
      newFieldType === 'number'
        ? 0
        : newFieldType === 'boolean'
          ? false
          : newFieldType === 'array'
            ? []
            : newFieldType === 'object'
              ? {}
              : '';
    handleFieldChange(selectedComp, [newFieldKey.trim()], defaultVal);
    setNewFieldKey('');
  };

  const handleApplyYaml = () => {
    setYamlError(null);
    try {
      const parsed = parseVvComponentsYaml(yamlDraft);
      if (isEntity && entity) {
        onUpdateEntity(entity, { ...entity, rawComponents: parsed.length > 0 ? parsed : undefined });
      } else if (!isEntity && grid) {
        onUpdateGrid(grid.uid, { extraComponents: parsed.length > 0 ? parsed : undefined });
      }
      setEditingYaml(false);
    } catch (err: any) {
      setYamlError(String(err?.message ?? err));
    }
  };

  if (isEntity && !entity) {
    return (
      <FloatingWindow
        title={`VV — #${target.uid}`}
        initialX={initialX}
        initialY={initialY}
        initialWidth={360}
        initialHeight={160}
        zIndex={zIndex}
        onFocus={onFocus}
        onClose={onClose}
      >
        <div className="p-4 text-[12px] text-[#9fa4b8]">
          {isRu ? 'Сущность не найдена или удалена.' : 'Entity not found or deleted.'}
        </div>
      </FloatingWindow>
    );
  }

  return (
    <FloatingWindow
      title={windowTitle}
      hotkeyLabel="V"
      closeLabel={isRu ? 'Закрыть VV' : 'Close VV'}
      initialX={initialX}
      initialY={initialY}
      initialWidth={430}
      initialHeight={520}
      minWidth={330}
      minHeight={300}
      zIndex={zIndex}
      onFocus={onFocus}
      onClose={onClose}
    >
      <div className="flex flex-col h-full bg-[#1a1b22] text-[#e8ecf7] overflow-hidden">
        {/* RobustToolbox-style Entity Top Bar */}
        <div className="px-2.5 py-2 border-b border-[#2e3144] bg-[#14161e] flex items-center gap-2.5 shrink-0">
          {isEntity && entityProto && (
            <div className="w-11 h-11 rounded-[3px] bg-[#0e1017] border border-[#2f3347] flex items-center justify-center shrink-0">
              <EntityIcon proto={entityProto} size={34} />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <div className="text-[12px] font-semibold text-[#fff5ee] truncate">{metaName}</div>
            <div className="text-[10px] font-mono-ss14 text-[#8c94b0] truncate">
              {isEntity && entity
                ? `${entity.protoId} · uid ${entity.uid}${entity.origUid ? ` (orig ${entity.origUid})` : ''}`
                : `MapGrid · uid ${target.uid} · ${grid?.tiles.size ?? 0} tiles`}
            </div>
            {isEntity && entity && (
              <div className="text-[9px] font-mono-ss14 text-[#6d748f] truncate">
                addr {formatDeviceAddress(entity)} · ({Math.round((entity.x + 0.5) * 100) / 100}, {Math.round((entity.y + 0.5) * 100) / 100})
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(String(target.uid));
                  setCopiedUid(true);
                  setTimeout(() => setCopiedUid(false), 1200);
                } catch {
                  // ignore
                }
              }}
              title={isRu ? 'Копировать UID' : 'Copy UID'}
              className="h-6 w-6 flex items-center justify-center rounded-[2px] bg-[#232635] hover:bg-[#32364a] border border-[#3a3e54] text-[#c8cee6]"
            >
              {copiedUid ? <Check className="w-3 h-3 text-[#7ee08f]" /> : <Copy className="w-3 h-3" />}
            </button>
            {isEntity && entity && (
              <>
                {onOpenAccessConfigurator && (
                  <button
                    type="button"
                    onClick={() => onOpenAccessConfigurator(entity.uid)}
                    title={isRu ? 'Конфигуратор доступов (U)' : 'Access Configurator (U)'}
                    className="h-6 w-6 flex items-center justify-center rounded-[2px] bg-[#362c16] hover:bg-[#4d3e1c] border border-[#8f7428] text-[#ffd966]"
                  >
                    <ShieldCheck className="w-3 h-3" />
                  </button>
                )}
                {onOpenLinkTool && (entityProto?.sourcePorts?.length || entityProto?.sinkPorts?.length) && (
                  <button
                    type="button"
                    onClick={() => onOpenLinkTool(entity.uid)}
                    title="Net#Link ™ (J)"
                    className="h-6 w-6 flex items-center justify-center rounded-[2px] bg-[#1d3340] hover:bg-[#27485a] border border-[#366a82] text-[#52e6ff]"
                  >
                    <Link2 className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onDeleteEntity(entity.uid);
                    onClose();
                  }}
                  title={isRu ? 'Удалить сущность' : 'Delete entity'}
                  className="h-6 w-6 flex items-center justify-center rounded-[2px] bg-[#3a1f1f] hover:bg-[#592b2b] border border-[#753535] text-[#ff9999]"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* VV Tab Bar (RobustToolbox style) */}
        <div className="px-2 py-1.5 border-b border-[#2e3144] bg-[#171922] flex items-center gap-1 shrink-0">
          {(
            [
              ['vars', isRu ? 'Переменные' : 'Variables'],
              ['comps', isRu ? `Компоненты (${components.length})` : `Components (${components.length})`],
              ...(isEntity
                ? [['relations', isRu ? `Связи / Конт.` : `Links / Cont.`] as const]
                : []),
              ['yaml', 'YAML'],
            ] as Array<[VvTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`h-6 px-2 text-[11px] font-medium rounded-[2px] border transition-colors ${
                tab === id
                  ? 'bg-[#3d4661] border-[#a88b5e] text-[#fff5ee]'
                  : 'bg-[#20222e] hover:bg-[#2a2d3d] border-[#32364a] text-[#9fa6c2]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto ss14-scroll">
          {/* === VARIABLES TAB === */}
          {tab === 'vars' && isEntity && entity && (
            <div className="divide-y divide-[#252836]/70">
              <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-[#7f87a6] bg-[#13151d]">
                Entity
              </div>
              <VvValueEditor label="EntityUid" value={entity.uid} path={['uid']} readOnly onChange={() => {}} />
              <VvValueEditor label="Prototype" value={entity.protoId} path={['protoId']} readOnly onChange={() => {}} />
              <VvValueEditor
                label="MetaData.name"
                value={metaName}
                path={['name']}
                onChange={(_, v) => {
                  const mc = components.find((c) => c.type === 'MetaData');
                  onUpdateEntity(entity, setEntityComponentField(entity, 'MetaData', ['name'], String(v), mc?.protoData));
                }}
              />
              <VvValueEditor
                label="Transform.pos"
                value={`${Math.round((entity.x + 0.5) * 1e6) / 1e6},${Math.round((entity.y + 0.5) * 1e6) / 1e6}`}
                path={['pos']}
                onChange={(_, v) => onUpdateEntity(entity, setEntityComponentField(entity, 'Transform', ['pos'], v))}
              />
              <VvValueEditor
                label="Transform.rot"
                value={`${Math.round((entity.rawRotRad ?? (entity.rotation % 4 !== 0 ? -((entity.rotation % 4) * Math.PI) / 2 : 0)) * 1e6) / 1e6} rad`}
                path={['rot']}
                onChange={(_, v) => onUpdateEntity(entity, setEntityComponentField(entity, 'Transform', ['rot'], v))}
              />
              <VvValueEditor
                label="AtmosPipeColor"
                value={entity.color ?? '#FFFFFF'}
                path={['color']}
                onChange={(_, v) => onUpdateEntity(entity, setEntityComponentField(entity, 'AtmosPipeColor', ['color'], v))}
              />
              <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-[#7f87a6] bg-[#13151d]">
                Prototype Info
              </div>
              <VvValueEditor label="Category" value={entityProto?.category ?? ''} path={['cat']} readOnly onChange={() => {}} />
              <VvValueEditor label="Folder" value={entityProto?.folder ?? ''} path={['folder']} readOnly onChange={() => {}} />
              <VvValueEditor label="DrawDepth" value={entityProto?.drawDepth ?? 0} path={['dd']} readOnly onChange={() => {}} />
              <VvValueEditor label="Airtight" value={Boolean(entityProto?.airtight)} path={['air']} readOnly onChange={() => {}} />
              <VvValueEditor label="PlacementMode" value={entityProto?.placementMode ?? ''} path={['pm']} readOnly onChange={() => {}} />
              {entityProto?.tags && entityProto.tags.length > 0 && (
                <VvValueEditor label="Tags" value={entityProto.tags} path={['tags']} readOnly onChange={() => {}} />
              )}
            </div>
          )}

          {tab === 'vars' && !isEntity && grid && (
            <div className="divide-y divide-[#252836]/70">
              <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-[#7f87a6] bg-[#13151d]">
                MapGrid
              </div>
              <VvValueEditor label="GridUid" value={grid.uid} path={['uid']} readOnly onChange={() => {}} />
              <VvValueEditor
                label="MetaData.name"
                value={grid.name}
                path={['name']}
                onChange={(_, v) => onUpdateGrid(grid.uid, { name: String(v) })}
              />
              <VvValueEditor
                label="Transform.pos"
                value={`${grid.offsetX},${grid.offsetY}`}
                path={['pos']}
                onChange={(_, v) => {
                  const vec = parseVec2(v);
                  if (vec) onUpdateGrid(grid.uid, { offsetX: vec[0], offsetY: vec[1] });
                }}
              />
              <VvValueEditor
                label="Shuttle"
                value={grid.isShuttle}
                path={['shuttle']}
                onChange={(_, v) => onUpdateGrid(grid.uid, { isShuttle: Boolean(v) })}
              />
              <VvValueEditor
                label="HasAtmos"
                value={grid.hasAtmos}
                path={['atmos']}
                onChange={(_, v) => onUpdateGrid(grid.uid, { hasAtmos: Boolean(v) })}
              />
              <VvValueEditor
                label="Visible"
                value={grid.visible}
                path={['vis']}
                onChange={(_, v) => onUpdateGrid(grid.uid, { visible: Boolean(v) })}
              />
            </div>
          )}

          {/* === COMPONENTS TAB === */}
          {tab === 'comps' && !selectedComp && (
            <div className="p-2 flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3 h-3 text-[#7a829e] absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={compSearch}
                    onChange={(e) => setCompSearch(e.target.value)}
                    placeholder={isRu ? 'Поиск компонента...' : 'Search components...'}
                    className="w-full h-7 pl-6 pr-2 text-[11px] rounded-[2px] bg-[#10121a] border border-[#32364a] text-[#fff5ee] focus:outline-none focus:border-[#a88b5e]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onEnsureCatalog();
                    setShowAddComp((v) => !v);
                  }}
                  className="h-7 px-2.5 flex items-center gap-1 text-[11px] font-medium rounded-[2px] bg-[#3e6c45] hover:bg-[#498052] border border-[#5a9c64] text-[#fff5ee] shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {isRu ? 'Добавить' : 'Add'}
                </button>
              </div>

              {/* RobustToolbox ViewVariablesAddWindow inline picker */}
              {showAddComp && (
                <div className="p-2 rounded-[3px] bg-[#12141c] border border-[#495070] flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[10px] font-semibold text-[#c8cee6]">
                    <span>{isRu ? 'Добавить компонент (ViewVariablesAddWindow)' : 'Add Component (ViewVariablesAddWindow)'}</span>
                    <button type="button" onClick={() => setShowAddComp(false)} className="text-[#8a90a8] hover:text-[#fff5ee]">
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={addSearch}
                    onChange={(e) => setAddSearch(e.target.value)}
                    placeholder={isRu ? 'Например: Label, AccessReader, PointLight...' : 'e.g. Label, AccessReader, PointLight...'}
                    autoFocus
                    className="h-6 px-2 text-[11px] font-mono-ss14 rounded-[2px] bg-[#0c0d13] border border-[#32364a] text-[#fff5ee] focus:outline-none focus:border-[#a88b5e]"
                  />
                  <div className="max-h-36 overflow-y-auto ss14-scroll flex flex-col gap-0.5">
                    {catalogOptions.map((item) => (
                      <button
                        key={item.type}
                        type="button"
                        onClick={() => handleAddComponent(item.type)}
                        className="px-2 py-1 text-left text-[11px] font-mono-ss14 rounded-[2px] bg-[#1a1d28] hover:bg-[#2c344d] text-[#dce4ff] flex items-center justify-between"
                      >
                        <span className="truncate">{item.type}</span>
                        {item.count > 0 && <span className="text-[9px] text-[#7c84a0] tabular-nums">{item.count}</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {loadingProto && (
                <div className="text-[10px] text-[#8a90a8] flex items-center gap-1.5 px-1">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  {isRu ? 'Загрузка компонентов прототипа...' : 'Loading prototype components...'}
                </div>
              )}

              <div className="flex flex-col gap-0.5">
                {filteredComponents.map((c) => {
                  const isOverride = c.source === 'override' || c.source === 'both';
                  const isBuiltIn = c.type === 'Transform' || c.type === 'MetaData';
                  return (
                    <div
                      key={c.type}
                      className="flex items-center gap-1 rounded-[2px] bg-[#212432] hover:bg-[#2c3145] border border-[#32374c]"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedCompType(c.type)}
                        className="flex-1 min-w-0 px-2 py-1.5 text-left flex items-center gap-2"
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            c.source === 'override'
                              ? 'bg-[#e6b812]'
                              : c.source === 'both'
                                ? 'bg-[#52e6ff]'
                                : 'bg-[#636b87]'
                          }`}
                        />
                        <span className={`font-mono-ss14 text-[11px] truncate ${isOverride ? 'text-[#fff5ee]' : 'text-[#a6aec9]'}`}>
                          {c.type}
                        </span>
                        <span className="ml-auto text-[9px] uppercase tracking-wider text-[#78809e] shrink-0">
                          {c.source === 'override' ? 'map' : c.source === 'both' ? 'mod' : 'proto'}
                        </span>
                      </button>
                      {c.source === 'both' && c.type !== 'Transform' && (
                        <button
                          type="button"
                          onClick={() => handleResetComponentOverride(c.type)}
                          title={isRu ? 'Сбросить override к прототипу' : 'Reset override to prototype'}
                          className="h-7 w-6 flex items-center justify-center text-[#8a90a8] hover:text-[#7be7ff] hover:bg-[#1d3340] shrink-0"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      )}
                      {!isBuiltIn && (
                        <button
                          type="button"
                          onClick={() => handleRemoveComponent(c.type)}
                          title={isRu ? 'Удалить компонент' : 'Remove component'}
                          className="h-7 w-7 flex items-center justify-center text-[#8a90a8] hover:text-[#ff8080] hover:bg-[#4a2222] rounded-r-[2px] shrink-0"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {isEntity && entity?.missingComponents && entity.missingComponents.length > 0 && (
                <div className="mt-2 pt-2 border-t border-[#2e3144] flex flex-col gap-1">
                  <div className="text-[10px] uppercase tracking-wider text-[#ff9c9c] font-semibold px-0.5">
                    {isRu
                      ? `Удалённые (missingComponents: ${entity.missingComponents.length})`
                      : `Removed (missingComponents: ${entity.missingComponents.length})`}
                  </div>
                  {entity.missingComponents.map((mc) => (
                    <div
                      key={mc}
                      className="flex items-center justify-between gap-2 px-2 py-1 rounded-[2px] bg-[#2a1b1b] border border-[#5c2c2c] text-[11px] font-mono-ss14 text-[#ffb3b3]"
                    >
                      <span className="truncate line-through">{mc}</span>
                      <button
                        type="button"
                        onClick={() => handleRestoreMissingComponent(mc)}
                        title={isRu ? 'Восстановить компонент' : 'Restore component'}
                        className="h-5 px-1.5 flex items-center gap-1 text-[10px] font-sans rounded-[2px] bg-[#3a2a2a] hover:bg-[#4f3838] border border-[#754848] text-[#ffdcdc] shrink-0"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        {isRu ? 'Вернуть' : 'Restore'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* === COMPONENT DRILL-DOWN (VV Members view) === */}
          {tab === 'comps' && selectedComp && (
            <div className="flex flex-col">
              <div className="px-2 py-1.5 bg-[#14161e] border-b border-[#2e3144] flex items-center gap-1.5 sticky top-0 z-10">
                <button
                  type="button"
                  onClick={() => setSelectedCompType(null)}
                  className="h-6 px-1.5 flex items-center gap-1 text-[10px] rounded-[2px] bg-[#252838] hover:bg-[#34394f] border border-[#3a3f57] text-[#d8dbe8]"
                >
                  <ArrowLeft className="w-3 h-3" />
                  {isRu ? 'Назад' : 'Back'}
                </button>
                <span className="font-mono-ss14 text-[11px] font-semibold text-[#ffd966] truncate flex-1">
                  {selectedComp.type}
                </span>
                {selectedComp.source === 'both' && selectedComp.type !== 'Transform' && (
                  <button
                    type="button"
                    onClick={() => handleResetComponentOverride(selectedComp.type)}
                    className="h-6 px-1.5 flex items-center gap-1 text-[10px] rounded-[2px] bg-[#1d3340] hover:bg-[#27485a] border border-[#366a82] text-[#7be7ff]"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {isRu ? 'Сброс' : 'Reset'}
                  </button>
                )}
                {selectedComp.type !== 'Transform' && selectedComp.type !== 'MetaData' && (
                  <button
                    type="button"
                    onClick={() => handleRemoveComponent(selectedComp.type)}
                    className="h-6 px-1.5 flex items-center gap-1 text-[10px] rounded-[2px] bg-[#3a1f1f] hover:bg-[#592b2b] border border-[#753535] text-[#ff9c9c]"
                  >
                    <Trash2 className="w-3 h-3" />
                    {isRu ? 'Удалить' : 'Remove'}
                  </button>
                )}
              </div>

              <div className="divide-y divide-[#252836]/70">
                {Object.entries(selectedComp.data)
                  .filter(([k]) => k !== 'type' && k !== '__ss14Type')
                  .map(([key, val]) => (
                    <VvValueEditor
                      key={key}
                      label={key}
                      value={val}
                      path={[key]}
                      onChange={(p, v) => handleFieldChange(selectedComp, p, v)}
                      onDelete={selectedComp.type === 'Transform' ? undefined : (p) => handleFieldDelete(selectedComp, p)}
                      onOpenEntity={onOpenEntityVv}
                    />
                  ))}
              </div>

              {selectedComp.type !== 'Transform' && (
                <div className="p-2 bg-[#13151d] border-t border-[#2e3144] flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newFieldKey}
                    onChange={(e) => setNewFieldKey(e.target.value)}
                    placeholder={isRu ? 'новое поле...' : 'new field...'}
                    className="flex-1 min-w-0 h-6 px-1.5 font-mono-ss14 text-[10px] rounded-[2px] bg-[#0e1017] border border-[#32364a] text-[#fff5ee] focus:outline-none focus:border-[#a88b5e]"
                  />
                  <select
                    value={newFieldType}
                    onChange={(e) => setNewFieldType(e.target.value as any)}
                    className="h-6 px-1 text-[10px] rounded-[2px] bg-[#0e1017] border border-[#32364a] text-[#c8cee6]"
                  >
                    <option value="string">str</option>
                    <option value="number">num</option>
                    <option value="boolean">bool</option>
                    <option value="array">list</option>
                    <option value="object">dict</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddFieldToSelectedComp}
                    className="h-6 px-2 flex items-center gap-1 text-[10px] rounded-[2px] bg-[#3e6c45] hover:bg-[#498052] border border-[#5a9c64] text-[#fff5ee]"
                  >
                    <Plus className="w-3 h-3" />
                    {isRu ? 'Поле' : 'Field'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* === LINKS / CONTAINERS TAB === */}
          {tab === 'relations' && isEntity && entity && (
            <div className="p-2 flex flex-col gap-3">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#52e6ff] font-semibold mb-1">
                  {isRu ? `Исходящие связи (${relatedLinks.outgoing.length})` : `Outgoing links (${relatedLinks.outgoing.length})`}
                </div>
                {relatedLinks.outgoing.length === 0 ? (
                  <div className="text-[11px] text-[#78809e] px-2 py-1 bg-[#14161e] rounded-[2px]">—</div>
                ) : (
                  <div className="flex flex-col gap-1">
                    {relatedLinks.outgoing.map(({ sink, pairs }) => (
                      <button
                        key={sink.uid}
                        type="button"
                        onClick={() => onOpenEntityVv(sink.uid)}
                        className="px-2 py-1 text-left rounded-[2px] bg-[#19232c] hover:bg-[#223442] border border-[#2f5266] text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-ss14 text-[#7be7ff] truncate">
                            → {entityProtoMap.get(sink.protoId)?.name ?? sink.protoId} (#{sink.uid})
                          </span>
                          <ExternalLink className="w-3 h-3 text-[#52e6ff] shrink-0" />
                        </div>
                        <div className="text-[9px] font-mono-ss14 text-[#9cb4c4]">
                          {pairs.map(([s, k]) => `${s} → ${k}`).join(', ')}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#9ee8aa] font-semibold mb-1">
                  {isRu ? `Входящие связи (${relatedLinks.incoming.length})` : `Incoming links (${relatedLinks.incoming.length})`}
                </div>
                {relatedLinks.incoming.length === 0 ? (
                  <div className="text-[11px] text-[#78809e] px-2 py-1 bg-[#14161e] rounded-[2px]">—</div>
                ) : (
                  <div className="flex flex-col gap-1">
                    {relatedLinks.incoming.map(({ source, pairs }) => (
                      <button
                        key={source.uid}
                        type="button"
                        onClick={() => onOpenEntityVv(source.uid)}
                        className="px-2 py-1 text-left rounded-[2px] bg-[#19261e] hover:bg-[#22382b] border border-[#2f5a3e] text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-ss14 text-[#9ee8aa] truncate">
                            ← {entityProtoMap.get(source.protoId)?.name ?? source.protoId} (#{source.uid})
                          </span>
                          <ExternalLink className="w-3 h-3 text-[#9ee8aa] shrink-0" />
                        </div>
                        <div className="text-[9px] font-mono-ss14 text-[#9ec4aa]">
                          {pairs.map(([s, k]) => `${s} → ${k}`).join(', ')}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#e6b812] font-semibold mb-1 flex items-center gap-1">
                  <Package className="w-3 h-3" />
                  {isRu ? `Контейнеры (${containedItems.length})` : `Containers (${containedItems.length})`}
                </div>
                {containedItems.length === 0 ? (
                  <div className="text-[11px] text-[#78809e] px-2 py-1 bg-[#14161e] rounded-[2px]">—</div>
                ) : (
                  <div className="flex flex-col gap-1">
                    {containedItems.map((it, i) => (
                      <div
                        key={`${it.containerId}-${it.uid}-${i}`}
                        className="px-2 py-1 rounded-[2px] bg-[#211e14] border border-[#4a4122] flex items-center justify-between text-[10px] font-mono-ss14"
                      >
                        <span className="text-[#ffd97a]">{it.containerId}</span>
                        <span className="text-[#d8dbe8]">uid {it.uid}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* === RAW YAML TAB === */}
          {tab === 'yaml' && (
            <div className="p-2 flex flex-col gap-2 h-full">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <span className="text-[10px] text-[#8d94b0]">
                  {isRu ? 'Overrides (пишутся в карту .yml)' : 'Overrides (saved to map .yml)'}
                </span>
                <div className="flex items-center gap-1">
                  {!editingYaml ? (
                    <button
                      type="button"
                      onClick={() => {
                        setYamlDraft(overridesYaml);
                        setYamlError(null);
                        setEditingYaml(true);
                      }}
                      className="h-6 px-2 text-[10px] rounded-[2px] bg-[#2a2f42] hover:bg-[#38405a] border border-[#444d6b] text-[#fff5ee]"
                    >
                      {isRu ? 'Редактировать' : 'Edit YAML'}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setEditingYaml(false)}
                        className="h-6 px-2 text-[10px] rounded-[2px] bg-[#262938] border border-[#3a3e54] text-[#b4bad1]"
                      >
                        {isRu ? 'Отмена' : 'Cancel'}
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyYaml}
                        className="h-6 px-2 text-[10px] font-medium rounded-[2px] bg-[#3e6c45] hover:bg-[#498052] border border-[#5a9c64] text-[#fff5ee]"
                      >
                        {isRu ? 'Применить' : 'Apply'}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {yamlError && (
                <div className="px-2 py-1 rounded-[2px] bg-[#3d1e1e] border border-[#8f3838] text-[10px] text-[#ffaaaa]">
                  {yamlError}
                </div>
              )}

              {editingYaml ? (
                <textarea
                  value={yamlDraft}
                  onChange={(e) => setYamlDraft(e.target.value)}
                  spellCheck={false}
                  className="flex-1 min-h-[240px] p-2 font-mono-ss14 text-[11px] rounded-[2px] bg-[#101219] border border-[#383d54] text-[#dce4f7] focus:outline-none focus:border-[#a88b5e] resize-none ss14-scroll"
                />
              ) : (
                <div className="flex-1 min-h-0 flex flex-col">
                  <YamlHighlight yaml={overridesYaml} maxLines={300} />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </FloatingWindow>
  );
}
