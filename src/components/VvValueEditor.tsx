import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  inferVvValueKind,
  isPlainObject,
  parseAngle,
  parseVec2,
} from '../engine/vv.ts';

export interface PropEditorProps {
  label: string;
  value: unknown;
  path: Array<string | number>;
  readOnly?: boolean;
  onChange: (path: Array<string | number>, nextVal: unknown) => void;
  onDelete?: (path: Array<string | number>) => void;
  onOpenEntity?: (uid: number) => void;
  depth?: number;
}

export function VvValueEditor({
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
