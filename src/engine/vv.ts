import { dump as yamlDump, load as yamlLoad, JSON_SCHEMA } from 'js-yaml';
import type { PlacedEntity, SerializedGridData } from '../types/ss14.ts';
import { preprocessSS14MapYaml } from './ss14Yaml.ts';

export type VvValueKind =
  | 'null'
  | 'boolean'
  | 'number'
  | 'color'
  | 'vec2'
  | 'angle'
  | 'entityUid'
  | 'string'
  | 'array'
  | 'object';

export interface VvComponentEntry {
  type: string;
  data: Record<string, any>;
  source: 'proto' | 'override' | 'both';
  protoData?: Record<string, any>;
}

export interface VvComponentCatalogItem {
  type: string;
  fields: Record<string, any>;
  count: number;
}

export const COMMON_SS14_COMPONENTS: Record<string, Record<string, any>> = {
  MetaData: { type: 'MetaData', name: '', description: '' },
  Label: { type: 'Label', currentLabel: '' },
  AccessReader: { type: 'AccessReader', access: [[]] },
  PointLight: { type: 'PointLight', color: '#FFFFFF', radius: 3, energy: 1.5, softness: 1, enabled: true },
  AtmosPipeColor: { type: 'AtmosPipeColor', color: '#0055CC' },
  Tag: { type: 'Tag', tags: [] },
  DeviceLinkSource: { type: 'DeviceLinkSource', ports: [], linkedPorts: {} },
  DeviceLinkSink: { type: 'DeviceLinkSink', ports: [] },
  Battery: { type: 'Battery', maxCharge: 1000, startingCharge: 1000 },
  Apc: { type: 'Apc', voltage: 'High' },
  Lock: { type: 'Lock', locked: true },
  Door: { type: 'Door', state: 'Closed' },
  Airlock: { type: 'Airlock', boltsDown: false },
  BecomesStation: { type: 'BecomesStation', id: 'Alpha' },
  StationNameSetup: { type: 'StationNameSetup', mapNameTemplate: '{0} Station' },
  StationJobs: { type: 'StationJobs', availableJobs: {} },
  Shuttle: { type: 'Shuttle', dampingModifier: 0.25 },
  GasCanister: { type: 'GasCanister', gasMixture: { volume: 1000, moles: [], temperature: 293.15 } },
  Transform: { type: 'Transform', pos: '0.5,0.5', rot: '0 rad' },
  Physics: { type: 'Physics', bodyType: 'Static', fixedRotation: true },
  Sprite: { type: 'Sprite', visible: true, color: '#FFFFFF' },
};

export function deepClone<T>(val: T): T {
  if (val === null || typeof val !== 'object') return val;
  if (val instanceof Map) return new Map(Array.from(val.entries()).map(([k, v]) => [k, deepClone(v)])) as unknown as T;
  if (Array.isArray(val)) return val.map((item) => deepClone(item)) as unknown as T;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(val)) {
    out[k] = deepClone(v);
  }
  return out as T;
}

export function isPlainObject(v: unknown): v is Record<string, any> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const ENTITY_UID_KEY_RE = /^(parent|bodyA|bodyB|ent|entity|uid|target|sourceUid|sinkUid|owner)$/i;
const COLOR_HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const VEC2_RE = /^\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*,\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*$/i;
const ANGLE_RE = /^\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*(rad|deg)\s*$/i;

export function inferVvValueKind(key: string, value: unknown): VvValueKind {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') {
    if (ENTITY_UID_KEY_RE.test(key) && Number.isInteger(value) && value > 0) return 'entityUid';
    return 'number';
  }
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'object') return 'object';
  if (typeof value === 'string') {
    if (COLOR_HEX_RE.test(value) || (/color/i.test(key) && value.startsWith('#'))) return 'color';
    if (VEC2_RE.test(value)) return 'vec2';
    if (ANGLE_RE.test(value)) return 'angle';
    return 'string';
  }
  return 'string';
}

export function parseVec2(raw: unknown): [number, number] | null {
  if (typeof raw !== 'string') return null;
  const m = raw.match(VEC2_RE);
  if (!m) return null;
  const x = Number(m[1]);
  const y = Number(m[2]);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

export function parseAngle(raw: unknown): { value: number; unit: 'rad' | 'deg' } | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return { value: raw, unit: 'rad' };
  if (typeof raw !== 'string') return null;
  const m = raw.match(ANGLE_RE);
  if (!m) return null;
  const value = Number(m[1]);
  const unit = m[2].toLowerCase() === 'deg' ? 'deg' : 'rad';
  return Number.isFinite(value) ? { value, unit } : null;
}

export function angleToRad(raw: unknown): number {
  const parsed = parseAngle(raw);
  if (!parsed) return 0;
  return parsed.unit === 'deg' ? (parsed.value * Math.PI) / 180 : parsed.value;
}

/**
 * Build the live Transform view object reflecting the entity's actual editor coordinates/rotation.
 */
export function buildLiveTransformComp(ent: PlacedEntity, gridUid: number): Record<string, any> {
  const posX = Math.round((ent.x + 0.5) * 1e6) / 1e6;
  const posY = Math.round((ent.y + 0.5) * 1e6) / 1e6;
  const rotRad =
    ent.rawRotRad !== undefined
      ? ent.rawRotRad
      : ent.rotation % 4 !== 0
        ? -((ent.rotation % 4) * Math.PI) / 2
        : 0;
  return {
    type: 'Transform',
    pos: `${posX},${posY}`,
    rot: `${Math.round(rotRad * 1e6) / 1e6} rad`,
    parent: gridUid,
  };
}

/**
 * Merge inherited prototype default components with the entity's map-level `rawComponents` overrides.
 * Mirrors RobustToolbox's ViewVariablesInstanceEntity component inspector.
 */
export function mergeEntityComponents(
  ent: PlacedEntity,
  protoDefaults: Record<string, any>[] | null,
  gridUid: number
): VvComponentEntry[] {
  const protoMap = new Map<string, Record<string, any>>();
  if (protoDefaults) {
    for (const c of protoDefaults) {
      if (c && typeof c.type === 'string') protoMap.set(c.type, c);
    }
  }

  const overrideMap = new Map<string, Record<string, any>>();
  if (ent.rawComponents) {
    for (const c of ent.rawComponents) {
      if (c && typeof c.type === 'string') overrideMap.set(c.type, c);
    }
  }
  // Synthesize live Transform and AtmosPipeColor views from entity core fields
  overrideMap.set('Transform', buildLiveTransformComp(ent, gridUid));
  if (ent.color && ent.color.toUpperCase() !== '#FFFFFF' && !overrideMap.has('AtmosPipeColor')) {
    overrideMap.set('AtmosPipeColor', { type: 'AtmosPipeColor', color: ent.color.toUpperCase() });
  }

  const missingSet = new Set<string>(ent.missingComponents ?? []);
  const allTypes = new Set<string>([...protoMap.keys(), ...overrideMap.keys()]);
  const out: VvComponentEntry[] = [];
  for (const type of allTypes) {
    if (missingSet.has(type)) continue;
    const p = protoMap.get(type);
    const o = overrideMap.get(type);
    if (p && o) {
      out.push({ type, data: deepClone({ ...p, ...o }), source: 'both', protoData: p });
    } else if (o) {
      out.push({ type, data: deepClone(o), source: 'override' });
    } else if (p) {
      out.push({ type, data: deepClone(p), source: 'proto', protoData: p });
    }
  }

  const priority = (t: string) => (t === 'MetaData' ? 0 : t === 'Transform' ? 1 : t === 'Label' ? 2 : t === 'AccessReader' ? 3 : 4);
  out.sort((a, b) => {
    const pa = priority(a.type);
    const pb = priority(b.type);
    if (pa !== pb) return pa - pb;
    const ao = a.source === 'proto' ? 1 : 0;
    const bo = b.source === 'proto' ? 1 : 0;
    if (ao !== bo) return ao - bo;
    return a.type.localeCompare(b.type);
  });
  return out;
}

/**
 * Set a nested value at `path` inside an object/array immutably.
 */
export function setAtPath(root: any, path: Array<string | number>, value: unknown): any {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  if (Array.isArray(root)) {
    const copy = root.slice();
    const idx = Number(head);
    copy[idx] = setAtPath(copy[idx], rest, value);
    return copy;
  }
  const copy = isPlainObject(root) ? { ...root } : {};
  copy[String(head)] = setAtPath(copy[String(head)], rest, value);
  return copy;
}

/**
 * Delete a nested key or array index at `path` immutably.
 */
export function deleteAtPath(root: any, path: Array<string | number>): any {
  if (path.length === 0) return root;
  const [head, ...rest] = path;
  if (Array.isArray(root)) {
    const idx = Number(head);
    if (rest.length === 0) {
      return root.filter((_, i) => i !== idx);
    }
    const copy = root.slice();
    copy[idx] = deleteAtPath(copy[idx], rest);
    return copy;
  }
  if (!isPlainObject(root)) return root;
  const copy = { ...root };
  if (rest.length === 0) {
    delete copy[String(head)];
    return copy;
  }
  copy[String(head)] = deleteAtPath(copy[String(head)], rest);
  return copy;
}

/**
 * Apply a field edit on an entity component, syncing live fields (`Transform`, `AtmosPipeColor`)
 * and promoting inherited prototype components into `rawComponents` overrides on edit.
 */
export function setEntityComponentField(
  ent: PlacedEntity,
  compType: string,
  path: Array<string | number>,
  value: unknown,
  protoDefault?: Record<string, any>
): PlacedEntity {
  if (compType === 'Transform' && path.length === 1) {
    const key = String(path[0]);
    if (key === 'pos') {
      const vec = parseVec2(value);
      if (vec) {
        return {
          ...ent,
          x: Math.round((vec[0] - 0.5) * 1e6) / 1e6,
          y: Math.round((vec[1] - 0.5) * 1e6) / 1e6,
        };
      }
      return ent;
    }
    if (key === 'rot') {
      const rad = angleToRad(value);
      const cwDeg = ((-rad * 180) / Math.PI) % 360;
      const rotIdx = ((Math.round(cwDeg / 90) % 4) + 4) % 4;
      return {
        ...ent,
        rotation: rotIdx,
        rawRotRad: Math.abs(rad) > 1e-6 ? rad : undefined,
      };
    }
  }

  if (compType === 'AtmosPipeColor' && path.length === 1 && String(path[0]) === 'color' && typeof value === 'string') {
    const col = value.toUpperCase();
    const comps = ent.rawComponents ? ent.rawComponents.filter((c) => c?.type !== 'AtmosPipeColor') : [];
    return {
      ...ent,
      color: col,
      rawComponents: comps.length > 0 ? comps : undefined,
    };
  }

  const comps = ent.rawComponents ? ent.rawComponents.map((c) => deepClone(c)) : [];
  const idx = comps.findIndex((c) => c?.type === compType);
  const base = idx >= 0 ? comps[idx] : protoDefault ? deepClone(protoDefault) : { type: compType };
  const updated = setAtPath(base, path, value);
  updated.type = compType;

  if (idx >= 0) comps[idx] = updated;
  else comps.push(updated);

  return { ...ent, rawComponents: comps };
}

export function deleteEntityComponentField(
  ent: PlacedEntity,
  compType: string,
  path: Array<string | number>,
  protoDefault?: Record<string, any>
): PlacedEntity {
  const comps = ent.rawComponents ? ent.rawComponents.map((c) => deepClone(c)) : [];
  const idx = comps.findIndex((c) => c?.type === compType);
  const base = idx >= 0 ? comps[idx] : protoDefault ? deepClone(protoDefault) : { type: compType };
  const updated = deleteAtPath(base, path);
  updated.type = compType;

  if (idx >= 0) comps[idx] = updated;
  else comps.push(updated);

  return { ...ent, rawComponents: comps };
}

export function upsertEntityComponent(ent: PlacedEntity, comp: Record<string, any>): PlacedEntity {
  if (!comp || typeof comp.type !== 'string') return ent;
  const nextMissing = (ent.missingComponents ?? []).filter((m) => m !== comp.type);
  const missingProp = nextMissing.length > 0 ? nextMissing : undefined;
  if (comp.type === 'AtmosPipeColor' && typeof comp.color === 'string') {
    return { ...ent, color: comp.color.toUpperCase(), missingComponents: missingProp };
  }
  const comps = ent.rawComponents ? ent.rawComponents.map((c) => deepClone(c)) : [];
  const idx = comps.findIndex((c) => c?.type === comp.type);
  const next = deepClone(comp);
  if (idx >= 0) comps[idx] = next;
  else comps.push(next);
  return { ...ent, rawComponents: comps, missingComponents: missingProp };
}

/**
 * Remove a component from an entity just like RobustToolbox VV:
 * - If it only existed as a map override (`rawComponents`), delete the override.
 * - If it is inherited from the entity's prototype, also record it in SS14 `missingComponents`
 *   so the removal persists accurately when saved to `.yml`!
 */
export function removeEntityComponent(
  ent: PlacedEntity,
  compType: string,
  protoDefaults?: Record<string, any>[] | null
): PlacedEntity {
  const isFromProto = Boolean(protoDefaults?.some((c) => c?.type === compType));
  const nextMissing = isFromProto
    ? Array.from(new Set([...(ent.missingComponents ?? []), compType]))
    : ent.missingComponents;
  const missingProp = nextMissing && nextMissing.length > 0 ? nextMissing : undefined;

  if (compType === 'AtmosPipeColor') {
    const rest = (ent.rawComponents ?? []).filter((c) => c?.type !== 'AtmosPipeColor');
    return {
      ...ent,
      color: undefined,
      rawComponents: rest.length > 0 ? deepClone(rest) : undefined,
      missingComponents: missingProp,
    };
  }
  const next = (ent.rawComponents ?? []).filter((c) => c?.type !== compType).map((c) => deepClone(c));
  return {
    ...ent,
    rawComponents: next.length > 0 ? next : undefined,
    missingComponents: missingProp,
  };
}

/**
 * Reset a modified prototype component override back to prototype defaults (removes from `rawComponents` only).
 */
export function resetEntityComponentOverride(ent: PlacedEntity, compType: string): PlacedEntity {
  if (compType === 'AtmosPipeColor') {
    const rest = (ent.rawComponents ?? []).filter((c) => c?.type !== 'AtmosPipeColor');
    return { ...ent, color: undefined, rawComponents: rest.length > 0 ? deepClone(rest) : undefined };
  }
  if (!ent.rawComponents) return ent;
  const next = ent.rawComponents.filter((c) => c?.type !== compType).map((c) => deepClone(c));
  return { ...ent, rawComponents: next.length > 0 ? next : undefined };
}

/**
 * Restore a previously removed prototype component (removes from `missingComponents`).
 */
export function restoreMissingComponent(ent: PlacedEntity, compType: string): PlacedEntity {
  if (!ent.missingComponents || !ent.missingComponents.includes(compType)) return ent;
  const next = ent.missingComponents.filter((m) => m !== compType);
  return { ...ent, missingComponents: next.length > 0 ? next : undefined };
}

export function buildDefaultComponent(type: string, catalog?: VvComponentCatalogItem[]): Record<string, any> {
  if (COMMON_SS14_COMPONENTS[type]) return deepClone(COMMON_SS14_COMPONENTS[type]);
  const hit = catalog?.find((c) => c.type === type);
  if (hit) {
    const cloned = deepClone(hit.fields);
    cloned.type = type;
    return cloned;
  }
  return { type };
}

/**
 * Collect all entity UIDs referenced inside `ContainerContainer` (`ent` and `ents` arrays).
 */
export function getContainedEntityUids(ent: PlacedEntity): Array<{ containerId: string; uid: number }> {
  const cc = ent.rawComponents?.find((c) => c?.type === 'ContainerContainer');
  if (!cc || !isPlainObject(cc.containers)) return [];
  const out: Array<{ containerId: string; uid: number }> = [];
  for (const [cid, c] of Object.entries(cc.containers)) {
    if (!isPlainObject(c)) continue;
    if (c.ent !== undefined && c.ent !== null && Number.isFinite(Number(c.ent))) {
      out.push({ containerId: cid, uid: Number(c.ent) });
    }
    if (Array.isArray(c.ents)) {
      for (const u of c.ents) {
        if (Number.isFinite(Number(u))) out.push({ containerId: cid, uid: Number(u) });
      }
    }
  }
  return out;
}

export function getGridExtraComponentList(grid: SerializedGridData): VvComponentEntry[] {
  const out: VvComponentEntry[] = [
    { type: 'MetaData', data: { type: 'MetaData', name: grid.name }, source: 'override' },
    {
      type: 'Transform',
      data: { type: 'Transform', pos: `${grid.offsetX},${grid.offsetY}` },
      source: 'override',
    },
  ];
  if (grid.isShuttle) {
    out.push({ type: 'Shuttle', data: { type: 'Shuttle', dampingModifier: 0.25 }, source: 'override' });
  }
  if (grid.extraComponents) {
    for (const c of grid.extraComponents) {
      if (c && typeof c.type === 'string') {
        out.push({ type: c.type, data: deepClone(c), source: 'override' });
      }
    }
  }
  return out;
}

export function serializeVvComponentsYaml(components: Record<string, any>[]): string {
  if (!components || components.length === 0) return '[]\n';
  return yamlDump(components, { noRefs: true, lineWidth: 120 });
}

export function serializeVvEntityYaml(
  components: Record<string, any>[],
  missingComponents?: string[]
): string {
  if (missingComponents && missingComponents.length > 0) {
    return yamlDump(
      {
        components: components ?? [],
        missingComponents,
      },
      { noRefs: true, lineWidth: 120 }
    );
  }
  return serializeVvComponentsYaml(components);
}

function validateComponentArray(arr: unknown): Record<string, any>[] {
  if (!Array.isArray(arr)) {
    throw new Error('Expected a YAML list of components (- type: ...)');
  }
  for (const item of arr) {
    if (!isPlainObject(item) || typeof item.type !== 'string') {
      throw new Error('Each component entry must be a mapping with a string "type" field');
    }
  }
  return arr as Record<string, any>[];
}

export function parseVvComponentsYaml(rawYaml: string): Record<string, any>[] {
  const trimmed = rawYaml.trim();
  if (!trimmed) return [];
  const parsed = yamlLoad(preprocessSS14MapYaml(trimmed), { schema: JSON_SCHEMA });
  return validateComponentArray(parsed);
}

export function parseVvEntityYaml(
  rawYaml: string,
  prevMissingComponents?: string[]
): { components: Record<string, any>[]; missingComponents: string[] | undefined } {
  const trimmed = rawYaml.trim();
  if (!trimmed) {
    return { components: [], missingComponents: prevMissingComponents };
  }
  const parsed = yamlLoad(preprocessSS14MapYaml(trimmed), { schema: JSON_SCHEMA });
  if (Array.isArray(parsed)) {
    return {
      components: validateComponentArray(parsed),
      missingComponents: prevMissingComponents,
    };
  }
  if (isPlainObject(parsed) && ('components' in parsed || 'missingComponents' in parsed)) {
    const comps = parsed.components === undefined ? [] : validateComponentArray(parsed.components);
    let missing: string[] | undefined;
    if (parsed.missingComponents !== undefined) {
      if (!Array.isArray(parsed.missingComponents)) {
        throw new Error('"missingComponents" must be a YAML list of component names');
      }
      const cleaned = Array.from(
        new Set(
          parsed.missingComponents
            .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
            .map((m) => m.trim())
        )
      );
      missing = cleaned.length > 0 ? cleaned : undefined;
    } else {
      missing = prevMissingComponents;
    }
    return { components: comps, missingComponents: missing };
  }
  throw new Error('Expected a YAML list of components (- type: ...) or { components, missingComponents }');
}
