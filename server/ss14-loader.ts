import fs from 'node:fs';
import path from 'node:path';
import { load as yamlLoad, JSON_SCHEMA } from 'js-yaml';
import type {
  AccessGroupProto,
  AccessLevelProto,
  ColorPaletteDef,
  DecalProto,
  DevicePortProto,
  EntityProto,
  IconSmoothDef,
  ParallaxConfigLayer,
  ParallaxPointLayer,
  ParallaxProto,
  RsiMeta,
  SmoothMode,
  SpriteLayerDef,
  SS14IndexPayload,
  TileProto,
} from '../src/types/ss14.ts';

const DRAW_DEPTH_MAP: Record<string, number> = {
  LowFloors: -20,
  ThickPipe: -19,
  ThickWire: -18,
  ThinPipeAlt2: -17,
  ThinPipeAlt1: -16,
  ThinPipe: -15,
  ThinWire: -14,
  BelowFloor: -13,
  FloorTiles: -12,
  FloorObjects: -11,
  Puddles: -10,
  HighFloorObjects: -5,
  DeadMobs: -4,
  SmallMobs: -3,
  Walls: -2,
  WallTops: -1,
  Objects: 0,
  Default: 0,
  SmallObjects: 1,
  WallMountedItems: 2,
  LargeObjects: 3,
  Items: 4,
  BelowMobs: 5,
  Mobs: 6,
  OverMobs: 7,
  Doors: 8,
  BlastDoors: 9,
  Overdoors: 10,
  Gasses: 11,
  Effects: 12,
  Overlays: 13,
};

const NAMED_COLORS: Record<string, string> = {
  white: '#FFFFFF',
  black: '#000000',
  red: '#FF0000',
  green: '#008000',
  blue: '#0000FF',
  yellow: '#FFFF00',
  cyan: '#00FFFF',
  magenta: '#FF00FF',
  orange: '#FFA500',
  purple: '#800080',
  gray: '#808080',
  grey: '#808080',
  darkgray: '#A9A9A9',
  darkgrey: '#A9A9A9',
  lightgray: '#D3D3D3',
  lightgrey: '#D3D3D3',
  lime: '#00FF00',
  gold: '#FFD700',
  silver: '#C0C0C0',
  brown: '#A52A2A',
  pink: '#FFC0CB',
  teal: '#008080',
  navy: '#000080',
  maroon: '#800000',
  olive: '#808000',
  aqua: '#00FFFF',
  crimson: '#DC143C',
  coral: '#FF7F50',
  violet: '#EE82EE',
  indigo: '#4B0082',
  transparent: 'rgba(0,0,0,0)',
};

function normalizeColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('#')) {
    if (trimmed.length === 9) {
      // SS14 uses #RRGGBBAA which CSS supports directly!
      return trimmed;
    }
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (NAMED_COLORS[lower]) return NAMED_COLORS[lower];
  return trimmed;
}

function parseVec2(raw: unknown): [number, number] | undefined {
  if (Array.isArray(raw) && raw.length >= 2) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) return [x, y];
  }
  if (typeof raw === 'string') {
    const parts = raw.split(',').map((s) => Number(s.trim()));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      return [parts[0], parts[1]];
    }
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return [raw, raw];
  }
  return undefined;
}

function normalizeTexPath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let p = raw.trim().replace(/\\/g, '/');
  if (!p) return undefined;
  if (p.startsWith('/Textures/')) p = p.slice('/Textures/'.length);
  else if (p.startsWith('Textures/')) p = p.slice('Textures/'.length);
  else if (p.startsWith('/')) p = p.slice(1);
  return p;
}

function fixFlowSequenceIndentation(text: string): string {
  const lines = text.split(/\r?\n/);
  const stack: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const trimmed = line.trimStart();
    if (stack.length > 0 && trimmed.length > 0 && !trimmed.startsWith('#')) {
      const lead = line.length - trimmed.length;
      const minIndent = stack[stack.length - 1] + 2;
      if (lead < minIndent) {
        line = ' '.repeat(minIndent) + trimmed;
        lines[i] = line;
      }
    }

    // Track unclosed [ ... ] flow sequences outside strings and comments
    let inSingle = false;
    let inDouble = false;
    let escaped = false;
    const keyLead = line.length - line.trimStart().length;
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (inDouble && ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
        continue;
      }
      if (ch === '"' && !inSingle) {
        inDouble = !inDouble;
        continue;
      }
      if (inSingle || inDouble) continue;
      if (ch === '#') break;
      if (ch === '[') {
        stack.push(keyLead);
      } else if (ch === ']' && stack.length > 0) {
        stack.pop();
      }
    }
  }

  return lines.join('\n');
}

function preprocessSS14Yaml(text: string): string {
  // Strip BOM
  let out = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  // Preserve newer upstream SS14 / Corvax IconSmooth.states smoothing type tags before stripping !type:
  out = out.replace(
    /^(\s*-\s*)!type:((?:Corner|CardinalCorner|Diagonal|Edge|Direction)SpriteSmoothing)\s*(?:#.*)?$/gm,
    '$1__smoothType: $2'
  );
  // Remove SS14 custom YAML tags like !type:PhysShapeAabb, !type:DamageTrigger, including after list `- `, `key: `, and `&anchor `
  out = out.replace(/(^|\s)!type:[\w.+-]+(?=\s|$|\{|\}|\[|\])/gm, '$1');
  // Fix multi-line flow sequences like `altMask: [\n  a,\n]` where js-yaml rejects `]` aligned with the key
  if (out.includes('[\n') || out.includes('[\r\n')) {
    out = fixFlowSequenceIndentation(out);
  }
  return out;
}

function safeLoadYaml(text: string): unknown[] {
  const cleaned = preprocessSS14Yaml(text);
  const parsed = yamlLoad(cleaned, { schema: JSON_SCHEMA });
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') return [parsed];
  return [];
}

function walkFiles(dir: string, ext: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, ext, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(ext)) {
      out.push(full);
    }
  }
  return out;
}

function parseFtlFile(
  content: string,
  map: Map<string, { val?: string; desc?: string; suffix?: string }>
) {
  const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const lines = text.split(/\r?\n/);
  let currentKey: string | null = null;
  for (const rawLine of lines) {
    if (!rawLine || rawLine.startsWith('#')) continue;
    const attrMatch = rawLine.match(/^\s+\.(desc|suffix)\s*=\s*(.*)$/);
    if (attrMatch && currentKey) {
      const entry = map.get(currentKey) ?? {};
      const val = attrMatch[2].trim();
      if (attrMatch[1] === 'desc') entry.desc = val;
      if (attrMatch[1] === 'suffix') entry.suffix = val;
      map.set(currentKey, entry);
      continue;
    }
    const keyMatch = rawLine.match(/^([A-Za-z0-9_-]+)\s*=\s*(.*)$/);
    if (keyMatch) {
      currentKey = keyMatch[1];
      const entry = map.get(currentKey) ?? {};
      entry.val = keyMatch[2].trim();
      map.set(currentKey, entry);
    }
  }
}

function resolveFtlValue(
  raw: string | undefined,
  ftlMap: Map<string, { val?: string; desc?: string; suffix?: string }>,
  depth = 0
): string | undefined {
  if (!raw || depth > 4) return undefined;
  let val = raw.trim();
  if (val === '{ "" }' || val === '{""}' || val === '""') return '';
  // Simple { ent-Foo.desc } or { ent-Foo }
  const refMatch = val.match(/^\{\s*([A-Za-z0-9_-]+)(?:\.(desc|suffix))?\s*\}$/);
  if (refMatch) {
    const target = ftlMap.get(refMatch[1]);
    if (!target) return undefined;
    const picked = refMatch[2] === 'desc' ? target.desc : refMatch[2] === 'suffix' ? target.suffix : target.val;
    return resolveFtlValue(picked, ftlMap, depth + 1);
  }
  // Remove trivial surrounding quotes in fluent literal like { "DEBUG" }
  const litMatch = val.match(/^\{\s*"([^"]*)"\s*\}$/);
  if (litMatch) return litMatch[1];
  if (val.includes('{')) return undefined;
  return val;
}

function classifyEntity(folder: string, id: string, tags: string[]): string {
  const f = folder.toLowerCase();
  const idLow = id.toLowerCase();
  if (f.includes('/walls') || f.startsWith('walls') || f.includes('structures/walls') || (tags.includes('Wall') && !f.includes('window'))) {
    return 'walls';
  }
  if (f.includes('/windows') || f.includes('structures/windows') || idLow.includes('window')) return 'windows';
  if (f.includes('/doors') || f.includes('airlock') || idLow.startsWith('airlock') || idLow.includes('door')) return 'doors';
  if (f.includes('/furniture') || f.includes('/tables') || f.includes('/chairs') || idLow.startsWith('table') || idLow.startsWith('chair')) return 'furniture';
  if (f.includes('/power') || idLow.startsWith('cable') || f.includes('cable')) return 'power';
  if (f.includes('/piping') || f.includes('atmos') || idLow.startsWith('gaspipe') || idLow.startsWith('gasvent') || idLow.startsWith('gaspressure') || idLow.startsWith('gasmixer') || idLow.startsWith('gasfilter')) return 'pipes';
  if (f.includes('/tiles') || f.includes('catwalk') || idLow.includes('catwalk') || idLow.includes('carpet')) return 'floors';
  if (
    f.includes('/machines') ||
    f.includes('/storage') ||
    f.includes('/wallmounts') ||
    f.includes('/decoration') ||
    f.includes('/posters') ||
    f.includes('structures/')
  ) {
    return 'machinery';
  }
  if (f.includes('/mobs') || f.startsWith('mobs') || f.includes('terrorspider') || f.includes('spider_queen')) return 'mobs';
  if (f.includes('/markers') || f.startsWith('markers') || f.includes('spawnrole')) return 'markers';
  if (
    f.includes('/objects') ||
    f.startsWith('objects') ||
    f.includes('/weapons') ||
    f.includes('/ammo') ||
    f.includes('/clothing') ||
    f.includes('/documents') ||
    f.includes('/plushie') ||
    f.includes('spaceguns') ||
    f.includes('deadsector') ||
    f.includes('catalog/')
  ) {
    return 'objects';
  }
  return 'other';
}

function classifyDecal(folder: string, fileBase: string, id: string, tags: string[]): string {
  const f = folder.toLowerCase();
  const fb = fileBase.toLowerCase();
  const lowId = id.toLowerCase();
  const tagSet = new Set(tags.map((t) => t.toLowerCase()));
  if (tagSet.has('overlay') || f.includes('overlays') || fb.includes('grayscale') || fb.includes('markup')) return 'overlay';
  if (fb.includes('crayon')) return 'crayons';
  if (fb.includes('flora') || tagSet.has('flora') || fb.includes('rock') || fb.includes('planet')) return 'flora';
  if (fb.includes('dirty') || fb.includes('burnt') || tagSet.has('dirty')) return 'dirty';
  if (fb.includes('stair')) return 'stairs';
  if (fb.includes('letter') || fb.includes('sign') || fb.includes('logo')) return 'lettering';
  if (fb.includes('bricktile') || fb.includes('minitile') || fb.includes('slat') || fb.includes('trim') || fb.includes('concrete')) return 'tiles';
  if (tagSet.has('markings') || fb.includes('marking') || lowId.includes('stripe') || lowId.includes('arrow')) return 'markings';
  return 'other';
}

function classifyTile(id: string, fileBase: string, isSpace: boolean, isSubfloor: boolean): string {
  if (isSpace || id === 'Space') return 'space';
  if (fileBase.includes('plating') || isSubfloor) return 'plating';
  if (fileBase.includes('planet') || fileBase.includes('ironsand')) return 'planet';
  if (fileBase.includes('floor')) return 'floors';
  return 'other';
}

function parseSimpleTomlParallax(text: string): {
  clearColor?: string;
  toAlpha: boolean;
  pointLayers: ParallaxPointLayer[];
} {
  let clearColor: string | undefined;
  let toAlpha = false;
  const pointLayers: ParallaxPointLayer[] = [];

  const blocks = text.split(/^\[\[layers\]\]\s*$/m).slice(1);
  for (const block of blocks) {
    const kv: Record<string, string> = {};
    for (const line of block.split(/\r?\n/)) {
      const clean = line.replace(/#.*$/, '').trim();
      if (!clean) continue;
      const m = clean.match(/^([A-Za-z0-9_]+)\s*=\s*(.+)$/);
      if (!m) continue;
      kv[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
    }
    if (kv.type === 'clear') {
      clearColor = kv.color || '#000000';
    } else if (kv.type === 'toalpha') {
      toAlpha = true;
    } else if (kv.type === 'points') {
      pointLayers.push({
        type: 'points',
        color: kv.closecolor || kv.color || '#FFFFFF',
        count: Number(kv.count ?? 500),
        seed: Number(kv.seed ?? 1),
        pointSize: Number(kv.pointsize ?? 1),
        mask: kv.mask === 'true',
        maskOctaves: Number(kv.maskoctaves ?? 4),
        maskPersistence: Number(kv.maskpersistence ?? 0.5),
        maskPower: Number(kv.maskpower ?? 0.35),
        maskLacunarity: Number(kv.masklacunarity ?? 1.5),
        maskFrequency: Number(kv.maskfrequency ?? 3),
        maskThreshold: Number(kv.maskthreshold ?? 0.37),
        maskSeed: Number(kv.maskseed ?? 1),
      });
    }
  }
  return { clearColor, toAlpha, pointLayers };
}

function parseParallaxLayers(
  ss14Root: string,
  rawLayers: unknown,
  tomlCache: Map<string, { clearColor?: string; toAlpha: boolean; pointLayers: ParallaxPointLayer[] }>
): ParallaxConfigLayer[] {
  if (!Array.isArray(rawLayers)) return [];
  const result: ParallaxConfigLayer[] = [];
  for (const layer of rawLayers) {
    if (!layer || typeof layer !== 'object') continue;
    const slowness = Number(layer.slowness ?? 1);
    const scale = parseVec2(layer.scale) ?? [1, 1];
    const tiled = layer.tiled === false ? false : undefined;
    const controlHomePosition = parseVec2(layer.controlHomePosition) ?? undefined;
    const worldHomePosition = parseVec2(layer.worldHomePosition) ?? undefined;
    const scrolling = parseVec2(layer.scrolling) ?? undefined;
    const tex = layer.texture;
    if (!tex || typeof tex !== 'object') continue;
    if (tex.path) {
      const normalized = normalizeTexPath(tex.path);
      if (!normalized) continue;
      result.push({
        kind: 'image',
        path: normalized,
        slowness,
        scale,
        ...(tiled === false ? { tiled: false } : {}),
        ...(controlHomePosition ? { controlHomePosition } : {}),
        ...(worldHomePosition ? { worldHomePosition } : {}),
        ...(scrolling ? { scrolling } : {}),
      });
    } else if (tex.configPath) {
      const cfgRel = String(tex.configPath).replace(/^\//, '').replace(/\//g, path.sep);
      const cfgFull = path.join(ss14Root, 'Resources', cfgRel);
      let parsed = tomlCache.get(cfgFull);
      if (!parsed && fs.existsSync(cfgFull)) {
        parsed = parseSimpleTomlParallax(fs.readFileSync(cfgFull, 'utf-8'));
        tomlCache.set(cfgFull, parsed);
      }
      if (parsed) {
        result.push({
          kind: 'generated',
          id: tex.id,
          slowness,
          scale,
          ...(tiled === false ? { tiled: false } : {}),
          ...(controlHomePosition ? { controlHomePosition } : {}),
          ...(worldHomePosition ? { worldHomePosition } : {}),
          ...(scrolling ? { scrolling } : {}),
          clearColor: parsed.clearColor,
          toAlpha: parsed.toAlpha,
          pointLayers: parsed.pointLayers,
        });
      }
    }
  }
  return result;
}

interface RawProto {
  id: string;
  parents: string[];
  abstract: boolean;
  data: Record<string, any>;
  folder: string;
  fileBase: string;
}

function toParentList(raw: unknown): string[] {
  if (typeof raw === 'string') return [raw];
  if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === 'string');
  return [];
}

function buildComponentMap(comps: unknown): Map<string, Record<string, any>> {
  const map = new Map<string, Record<string, any>>();
  if (!Array.isArray(comps)) return map;
  for (const c of comps) {
    if (c && typeof c === 'object' && typeof c.type === 'string') {
      const existing = map.get(c.type);
      map.set(c.type, existing ? { ...existing, ...c } : { ...c });
    }
  }
  return map;
}

function resolveEntityInheritance(
  id: string,
  rawMap: Map<string, RawProto>,
  cache: Map<string, { data: Record<string, any>; comps: Map<string, Record<string, any>> }>,
  visiting = new Set<string>()
): { data: Record<string, any>; comps: Map<string, Record<string, any>> } | null {
  const hit = cache.get(id);
  if (hit) return hit;
  if (visiting.has(id)) return null;
  const raw = rawMap.get(id);
  if (!raw) return null;

  visiting.add(id);
  const mergedData: Record<string, any> = {};
  const mergedComps = new Map<string, Record<string, any>>();

  for (const pid of raw.parents) {
    const parentResolved = resolveEntityInheritance(pid, rawMap, cache, visiting);
    if (!parentResolved) continue;
    for (const [k, v] of Object.entries(parentResolved.data)) {
      if (k === 'id' || k === 'parent' || k === 'abstract' || k === 'components') continue;
      if (k === 'placement' && v && typeof v === 'object') {
        mergedData.placement = { ...(mergedData.placement ?? {}), ...v };
      } else if (k === 'categories' && Array.isArray(v)) {
        const prev = Array.isArray(mergedData.categories) ? mergedData.categories : [];
        mergedData.categories = Array.from(new Set([...prev, ...v]));
      } else if (v !== undefined) {
        mergedData[k] = v;
      }
    }
    for (const [ctype, cobj] of parentResolved.comps.entries()) {
      const prev = mergedComps.get(ctype);
      if (!prev) {
        mergedComps.set(ctype, { ...cobj });
      } else {
        const next = { ...prev, ...cobj };
        // Special merge for NodeContainer nodes & Tag tags
        if (ctype === 'Tag' && Array.isArray(prev.tags) && Array.isArray(cobj.tags)) {
          next.tags = Array.from(new Set([...prev.tags, ...cobj.tags]));
        }
        if (ctype === 'Sprite' && prev.sprite && !cobj.sprite) {
          next.sprite = prev.sprite;
        }
        if (ctype === 'Sprite' && prev.drawdepth && !cobj.drawdepth) {
          next.drawdepth = prev.drawdepth;
        }
        if (ctype === 'Icon' && prev.sprite && !cobj.sprite) {
          next.sprite = prev.sprite;
        }
        mergedComps.set(ctype, next);
      }
    }
  }

  for (const [k, v] of Object.entries(raw.data)) {
    if (k === 'id' || k === 'parent' || k === 'abstract' || k === 'components') continue;
    if (k === 'placement' && v && typeof v === 'object') {
      mergedData.placement = { ...(mergedData.placement ?? {}), ...v };
    } else if (k === 'categories' && Array.isArray(v)) {
      const prev = Array.isArray(mergedData.categories) ? mergedData.categories : [];
      mergedData.categories = Array.from(new Set([...prev, ...v]));
    } else if (v !== undefined) {
      mergedData[k] = v;
    }
  }
  const ownComps = buildComponentMap(raw.data.components);
  for (const [ctype, cobj] of ownComps.entries()) {
    const prev = mergedComps.get(ctype);
    if (!prev) {
      mergedComps.set(ctype, { ...cobj });
    } else {
      const next = { ...prev, ...cobj };
      if (ctype === 'Tag' && Array.isArray(prev.tags) && Array.isArray(cobj.tags)) {
        next.tags = Array.from(new Set([...prev.tags, ...cobj.tags]));
      }
      mergedComps.set(ctype, next);
    }
  }

  visiting.delete(id);
  const res = { data: mergedData, comps: mergedComps };
  cache.set(id, res);
  return res;
}

function resolveTileInheritance(
  id: string,
  rawMap: Map<string, RawProto>,
  cache: Map<string, Record<string, any>>,
  visiting = new Set<string>()
): Record<string, any> | null {
  const hit = cache.get(id);
  if (hit) return hit;
  if (visiting.has(id)) return null;
  const raw = rawMap.get(id);
  if (!raw) return null;

  visiting.add(id);
  let merged: Record<string, any> = {};
  for (const pid of raw.parents) {
    const p = resolveTileInheritance(pid, rawMap, cache, visiting);
    if (p) merged = { ...merged, ...p };
  }
  merged = { ...merged, ...raw.data };
  visiting.delete(id);
  cache.set(id, merged);
  return merged;
}

// PipeDirection bitmask (N=1, S=2, E=4, W=8)
const PIPE_DIR_MASK: Record<string, number> = {
  None: 0,
  North: 1,
  South: 2,
  East: 4,
  West: 8,
  Longitudinal: 1 | 2,
  Lateral: 4 | 8,
  SEBend: 2 | 4,
  SWBend: 2 | 8,
  NEBend: 1 | 4,
  NWBend: 1 | 8,
  TNorth: 1 | 4 | 8,
  TSouth: 2 | 4 | 8,
  TEast: 1 | 2 | 4,
  TWest: 1 | 2 | 8,
  Fourway: 1 | 2 | 4 | 8,
  All: 1 | 2 | 4 | 8,
};

function parsePipeDirsFromNodeContainer(nc: Record<string, any> | undefined): number {
  if (!nc?.nodes || typeof nc.nodes !== 'object') return 0;
  let mask = 0;
  for (const node of Object.values(nc.nodes) as any[]) {
    if (!node || typeof node !== 'object') continue;
    const pd = node.pipeDirection;
    if (typeof pd === 'string' && pd in PIPE_DIR_MASK) {
      mask |= PIPE_DIR_MASK[pd];
    }
  }
  return mask;
}

function inferPipeColor(id: string, comps: Map<string, Record<string, any>>): string | undefined {
  const colorComp = comps.get('AtmosPipeColor');
  if (colorComp?.color) {
    const norm = normalizeColor(colorComp.color);
    if (norm) return norm;
  }
  const low = id.toLowerCase();
  if (low.includes('distribution')) return '#4479CC';
  if (low.includes('waste')) return '#CC3B3B';
  if (low.includes('mixedair')) return '#3BB559';
  if (low.includes('teghot')) return '#E07B28';
  if (low.includes('tegcold')) return '#52B4E9';
  return undefined;
}

function inferPipeLayer(id: string, drawDepth: number): 0 | 1 | 2 {
  if (id.endsWith('Alt2') || drawDepth === -17) return 2;
  if (id.endsWith('Alt1') || drawDepth === -16) return 1;
  return 0;
}

function parseDrawDepth(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    if (raw in DRAW_DEPTH_MAP) return DRAW_DEPTH_MAP[raw];
    const num = Number(raw);
    if (Number.isFinite(num)) return num;
  }
  return 0;
}

export class SS14Repository {
  readonly ss14Root: string;
  readonly locale: string;
  readonly texturesDir: string;
  readonly cachePath: string;
  private index: SS14IndexPayload | null = null;
  private rsiMetaCache = new Map<string, RsiMeta | null>();
  private entityCompsMap: Map<string, Record<string, any>[]> | null = null;
  private componentCatalog: Array<{ type: string; fields: Record<string, any>; count: number }> | null = null;

  constructor(ss14Root: string, locale = 'ru-RU', cacheDir = process.cwd()) {
    this.ss14Root = ss14Root;
    this.locale = locale;
    this.texturesDir = path.join(ss14Root, 'Resources', 'Textures');
    this.cachePath = path.join(cacheDir, `.ss14-cache-${locale.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
  }

  getIndex(forceReload = false): SS14IndexPayload {
    if (this.index && !forceReload) return this.index;

    if (!forceReload && fs.existsSync(this.cachePath)) {
      try {
        const cached = JSON.parse(fs.readFileSync(this.cachePath, 'utf-8')) as SS14IndexPayload;
        if (
          cached.cacheVersion === 16 &&
          cached.ss14Root === this.ss14Root &&
          cached.locale === this.locale &&
          cached.entities?.length > 100 &&
          cached.tiles?.length > 20 &&
          Array.isArray(cached.decals)
        ) {
          this.index = cached;
          return cached;
        }
      } catch {
        // rebuild
      }
    }

    const t0 = Date.now();
    let errors = 0;

    // 1. Load Fluent localizations (selected locale + en-US tiles fallback)
    const ftlMap = new Map<string, { val?: string; desc?: string; suffix?: string }>();
    const ftlDirs = [
      path.join(this.ss14Root, 'Resources', 'Locale', 'en-US', 'tiles'),
      path.join(this.ss14Root, 'Resources', 'Locale', this.locale),
    ];
    for (const dir of ftlDirs) {
      for (const file of walkFiles(dir, '.ftl')) {
        try {
          parseFtlFile(fs.readFileSync(file, 'utf-8'), ftlMap);
        } catch {
          errors++;
        }
      }
    }

    // 2. Scan ALL YAML files in Resources/Prototypes/**/*.yml (just like real SS14 PrototypeManager!)
    const protoRoot = path.join(this.ss14Root, 'Resources', 'Prototypes');
    const allProtoFiles = walkFiles(protoRoot, '.yml');

    const hiddenCategories = new Set<string>();
    const rawTiles = new Map<string, RawProto>();
    const rawEntities = new Map<string, RawProto>();
    const decals: DecalProto[] = [];
    const palettes: ColorPaletteDef[] = [];
    const rawParallaxes = new Map<string, Record<string, any>>();
    const sourcePortsMap = new Map<string, DevicePortProto>();
    const sinkPortsMap = new Map<string, DevicePortProto>();
    const accessLevelsMap = new Map<string, AccessLevelProto>();
    const accessGroupsMap = new Map<string, AccessGroupProto>();
    let entityFileCount = 0;

    for (const file of allProtoFiles) {
      const rel = path.relative(protoRoot, file).replace(/\\/g, '/');
      const relNoEntities = rel.startsWith('Entities/') ? rel.slice('Entities/'.length) : rel;
      const folder = path.posix.dirname(relNoEntities);
      const fileBase = path.basename(file, '.yml').toLowerCase();

      let txt: string;
      try {
        txt = fs.readFileSync(file, 'utf-8');
      } catch {
        errors++;
        continue;
      }

      if (!/type:\s*(entity|tile|entityCategory|decal|palette|parallax|sourcePort|sinkPort|accessLevel|accessGroup)\b/.test(txt)) continue;

      let docs: Record<string, any>[];
      try {
        docs = safeLoadYaml(txt) as Record<string, any>[];
      } catch (err: any) {
        if (String(err?.message ?? '').includes('input is empty')) continue;
        errors++;
        continue;
      }

      let hadEntity = false;
      for (const doc of docs) {
        if (!doc || typeof doc !== 'object' || typeof doc.id !== 'string') continue;
        if (doc.type === 'entityCategory') {
          if (doc.hideSpawnMenu === true) hiddenCategories.add(doc.id);
        } else if (doc.type === 'tile') {
          rawTiles.set(doc.id, {
            id: doc.id,
            parents: toParentList(doc.parent),
            abstract: Boolean(doc.abstract),
            data: doc,
            folder: folder === '.' ? 'Tiles' : folder,
            fileBase,
          });
        } else if (doc.type === 'entity') {
          hadEntity = true;
          rawEntities.set(doc.id, {
            id: doc.id,
            parents: toParentList(doc.parent),
            abstract: Boolean(doc.abstract),
            data: doc,
            folder: folder === '.' ? 'Root' : folder,
            fileBase,
          });
        } else if (doc.type === 'decal') {
          const sp = doc.sprite && typeof doc.sprite === 'object' ? doc.sprite : {};
          const spritePath = normalizeTexPath(sp.sprite ?? sp.path);
          const spriteState = typeof sp.state === 'string' ? sp.state : undefined;
          if (!spritePath) continue;
          const tags = Array.isArray(doc.tags) ? doc.tags.map(String) : [];
          decals.push({
            id: doc.id,
            category: classifyDecal(folder, fileBase, doc.id, tags),
            folder: folder === '.' ? 'Decals' : folder,
            tags,
            spritePath,
            spriteState,
            defaultCustomColor: Boolean(doc.defaultCustomColor),
            snapCardinals: Boolean(doc.defaultSnap ?? doc.snapCardinals),
            defaultCleanable: Boolean(doc.defaultCleanable),
          });
        } else if (doc.type === 'parallax') {
          rawParallaxes.set(doc.id, doc);
        } else if (doc.type === 'sourcePort') {
          const nameKey = typeof doc.name === 'string' ? doc.name : '';
          const descKey = typeof doc.description === 'string' ? doc.description : '';
          sourcePortsMap.set(doc.id, {
            id: doc.id,
            name: resolveFtlValue(ftlMap.get(nameKey)?.val, ftlMap) ?? (nameKey || doc.id),
            description: resolveFtlValue(ftlMap.get(descKey)?.val, ftlMap) ?? (descKey || undefined),
            defaultLinks: Array.isArray(doc.defaultLinks) ? doc.defaultLinks.map(String) : undefined,
          });
        } else if (doc.type === 'sinkPort') {
          const nameKey = typeof doc.name === 'string' ? doc.name : '';
          const descKey = typeof doc.description === 'string' ? doc.description : '';
          sinkPortsMap.set(doc.id, {
            id: doc.id,
            name: resolveFtlValue(ftlMap.get(nameKey)?.val, ftlMap) ?? (nameKey || doc.id),
            description: resolveFtlValue(ftlMap.get(descKey)?.val, ftlMap) ?? (descKey || undefined),
          });
        } else if (doc.type === 'accessLevel') {
          const nameKey = typeof doc.name === 'string' ? doc.name : '';
          accessLevelsMap.set(doc.id, {
            id: doc.id,
            name: resolveFtlValue(ftlMap.get(nameKey)?.val, ftlMap) ?? (nameKey || doc.id),
            canAddToIdCard: doc.canAddToIdCard === false ? false : undefined,
          });
        } else if (doc.type === 'accessGroup') {
          const tags = Array.isArray(doc.tags) ? doc.tags.filter((x: any) => typeof x === 'string') : [];
          if (tags.length > 0) {
            accessGroupsMap.set(doc.id, { id: doc.id, tags });
          }
        } else if (doc.type === 'palette') {
          if (doc.colors && typeof doc.colors === 'object') {
            const colors: Array<{ name: string; hex: string }> = [];
            for (const [name, hexRaw] of Object.entries(doc.colors)) {
              const hex = normalizeColor(hexRaw);
              if (hex) colors.push({ name, hex });
            }
            if (colors.length > 0) {
              palettes.push({
                id: doc.id,
                name: typeof doc.name === 'string' ? doc.name : doc.id,
                colors,
              });
            }
          }
        }
      }
      if (hadEntity) entityFileCount++;
    }

    decals.sort((a, b) => a.id.localeCompare(b.id, 'en'));
    // Put Departmental palette first for instant SS14 mapping convenience
    const palOrder = new Map<string, number>([
      ['Departmental', 0],
      ['Sixteen', 1],
      ['Advanced', 2],
      ['Text', 3],
    ]);
    palettes.sort((a, b) => (palOrder.get(a.id) ?? 99) - (palOrder.get(b.id) ?? 99) || a.name.localeCompare(b.name, 'en'));

    const tileCache = new Map<string, Record<string, any>>();
    const tiles: TileProto[] = [];
    for (const [id, raw] of rawTiles.entries()) {
      if (raw.abstract) continue;
      const resolved = resolveTileInheritance(id, rawTiles, tileCache);
      if (!resolved) continue;
      const rawName = typeof resolved.name === 'string' ? resolved.name : id;
      const localized =
        resolveFtlValue(ftlMap.get(rawName)?.val, ftlMap) ??
        rawName.replace(/^tiles-/, '').replace(/-/g, ' ');
      const isSpace = Boolean(resolved.isSpace && id === 'Space');
      const isSubfloor = Boolean(resolved.isSubfloor);
      const sprite = normalizeTexPath(resolved.sprite);
      if (!sprite && !isSpace) continue;

      tiles.push({
        id,
        name: localized.charAt(0).toUpperCase() + localized.slice(1),
        rawName,
        category: classifyTile(id, raw.fileBase, isSpace, isSubfloor),
        sprite,
        variants: Number(resolved.variants) > 0 ? Number(resolved.variants) : 1,
        isSpace,
        isSubfloor,
      });
    }

    // Put Space & Plating first, then alphabetical by Russian name
    const tileOrder = new Map<string, number>([
      ['Space', 0],
      ['Plating', 1],
      ['Lattice', 2],
      ['FloorSteel', 3],
      ['FloorWhite', 4],
      ['FloorDark', 5],
    ]);
    tiles.sort((a, b) => {
      const oa = tileOrder.get(a.id) ?? 100;
      const ob = tileOrder.get(b.id) ?? 100;
      if (oa !== ob) return oa - ob;
      return a.name.localeCompare(b.name, 'ru');
    });

    // 4. Resolve ALL Entities (already collected from Resources/Prototypes/**/*.yml)
    const entityFiles = { length: entityFileCount };

    const entCache = new Map<string, { data: Record<string, any>; comps: Map<string, Record<string, any>> }>();
    const entities: EntityProto[] = [];
    const entityCompsMap = new Map<string, Record<string, any>[]>();
    const compStats = new Map<string, { count: number; sample: Record<string, any> }>();

    for (const [id, raw] of rawEntities.entries()) {
      if (raw.abstract) continue;
      const resolved = resolveEntityInheritance(id, rawEntities, entCache);
      if (!resolved) continue;

      const { data, comps } = resolved;
      const compsArr = Array.from(comps.values());
      entityCompsMap.set(id, compsArr);
      for (const c of compsArr) {
        if (!c || typeof c.type !== 'string') continue;
        const prev = compStats.get(c.type);
        if (!prev) {
          compStats.set(c.type, { count: 1, sample: c });
        } else {
          prev.count += 1;
          if (Object.keys(c).length > Object.keys(prev.sample).length && Object.keys(prev.sample).length <= 1) {
            prev.sample = c;
          }
        }
      }
      const categories: string[] = Array.isArray(data.categories) ? data.categories : [];
      const hideInMenu =
        Boolean(data.hideSpawnMenu) ||
        categories.some((c) => hiddenCategories.has(c));

      const spriteComp = comps.get('Sprite');
      const iconComp = comps.get('Icon');
      const smoothComp = comps.get('IconSmooth');
      const cableVisComp = comps.get('CableVisualizer');
      const replComp = comps.get('PlacementReplacement');
      const subFloorHide = comps.has('SubFloorHide');
      const isPipe = comps.has('PipeAppearance') || comps.has('AtmosPipeLayers');
      const airtight = comps.has('Airtight');
      const atmosMarkerComp = comps.get('AtmosFixMarker');
      const atmosFixMode =
        atmosMarkerComp !== undefined ? Math.max(0, Math.min(8, Number(atmosMarkerComp.mode ?? 0))) : undefined;
      const plComp = comps.get('PointLight');
      const pointLight =
        plComp && plComp.enabled !== false && Number(plComp.radius ?? 3) > 0
          ? {
              color: normalizeColor(plComp.color) ?? '#FFFFFF',
              radius: Number(plComp.radius ?? 3),
              energy: Number(plComp.energy ?? 1),
              softness: Number(plComp.softness ?? 1),
              enabled: plComp.enabled !== false,
              offset: parseVec2(plComp.offset),
            }
          : undefined;
      const drawDepthVal = parseDrawDepth(spriteComp?.drawdepth);
      const pipeDirs = isPipe ? parsePipeDirsFromNodeContainer(comps.get('NodeContainer')) : undefined;
      const pipeLayer: 0 | 1 | 2 | undefined = isPipe ? inferPipeLayer(id, drawDepthVal) : undefined;
      const pipeColor = isPipe ? inferPipeColor(id, comps) : undefined;
      const atmosLayersComp = comps.get('AtmosPipeLayers');
      const pipeAltProtos: [string?, string?, string?] | undefined =
        isPipe && atmosLayersComp?.alternativePrototypes && typeof atmosLayersComp.alternativePrototypes === 'object'
          ? [
              atmosLayersComp.alternativePrototypes.Primary,
              atmosLayersComp.alternativePrototypes.Secondary,
              atmosLayersComp.alternativePrototypes.Tertiary,
            ]
          : undefined;
      const pipeRsi: string | undefined = isPipe
        ? pipeLayer === 2
          ? 'Structures/Piping/Atmospherics/pipe_alt2.rsi'
          : pipeLayer === 1
            ? 'Structures/Piping/Atmospherics/pipe_alt1.rsi'
            : 'Structures/Piping/Atmospherics/pipe.rsi'
        : undefined;
      const tagComp = comps.get('Tag');
      const xformComp = comps.get('Transform');
      const rotatable = comps.has('Rotatable') && !xformComp?.noRot;
      const anchored = Boolean(xformComp?.anchored ?? true);
      const noRot = Boolean(xformComp?.noRot);
      const tags: string[] = Array.isArray(tagComp?.tags)
        ? tagComp.tags.filter((t: unknown): t is string => typeof t === 'string')
        : [];

      const baseSpritePath = normalizeTexPath(spriteComp?.sprite);
      const baseSpriteState = typeof spriteComp?.state === 'string' ? spriteComp.state : undefined;
      const baseSpriteColor = normalizeColor(spriteComp?.color);
      const baseSpriteScale = parseVec2(spriteComp?.scale);
      const baseSpriteOffset = parseVec2(spriteComp?.offset);

      const layers: SpriteLayerDef[] = [];
      if (Array.isArray(spriteComp?.layers)) {
        for (const l of spriteComp.layers) {
          if (!l || typeof l !== 'object') continue;
          const layerDef: SpriteLayerDef = {
            sprite: normalizeTexPath(l.sprite) ?? baseSpritePath,
            state: typeof l.state === 'string' ? l.state : undefined,
            texture: normalizeTexPath(l.texture),
            color: normalizeColor(l.color) ?? baseSpriteColor,
            scale: parseVec2(l.scale),
            offset: parseVec2(l.offset),
            visible: l.visible !== false,
            shader: typeof l.shader === 'string' ? l.shader : undefined,
            map: Array.isArray(l.map) ? l.map.map(String) : undefined,
            rotation: typeof l.rotation === 'number' ? l.rotation : undefined,
          };
          layers.push(layerDef);
        }
      }

      const iconSprite = normalizeTexPath(iconComp?.sprite) ?? baseSpritePath;
      const iconState = typeof iconComp?.state === 'string' ? iconComp.state : baseSpriteState;
      const iconColor = normalizeColor(iconComp?.color) ?? baseSpriteColor;

      let iconSmooth: IconSmoothDef | undefined;
      if (smoothComp) {
        const key = typeof smoothComp.key === 'string' ? smoothComp.key : null;
        const shader = typeof smoothComp.shader === 'string' ? smoothComp.shader : undefined;
        const states = Array.isArray(smoothComp.states) ? smoothComp.states : null;
        const stateEntry = states?.find((st: unknown) => st && typeof st === 'object') as Record<string, any> | undefined;

        if (stateEntry) {
          const stType = String(stateEntry.__smoothType ?? '');
          const mode: SmoothMode =
            stType === 'DiagonalSpriteSmoothing'
              ? 'Diagonal'
              : stType === 'DirectionSpriteSmoothing'
                ? 'CardinalFlags'
                : stType === 'EdgeSpriteSmoothing'
                  ? 'NoSprite'
                  : 'Corners';
          const cornerStyle =
            stType === 'CardinalCornerSpriteSmoothing'
              ? 'cardinal'
              : stType === 'CornerSpriteSmoothing'
                ? 'cw1'
                : undefined;
          const maskKeys = Array.isArray(stateEntry.mask) ? stateEntry.mask.map(String) : [];
          const altMaskKeys = Array.isArray(stateEntry.altMask) ? stateEntry.altMask.map(String) : [];
          const additionalKeys = Array.from(new Set([...maskKeys, ...altMaskKeys])).filter((k) => k !== key);
          iconSmooth = {
            mode,
            key,
            additionalKeys,
            base: typeof stateEntry.base === 'string' ? stateEntry.base : '',
            shader,
            ...(cornerStyle ? { cornerStyle } : {}),
          };
        } else {
          const base = typeof smoothComp.base === 'string' ? smoothComp.base : '';
          const modeRaw = smoothComp.mode
            ? String(smoothComp.mode)
            : base
              ? 'Corners'
              : 'NoSprite';
          const mode: SmoothMode =
            modeRaw === 'CardinalFlags' || modeRaw === 'Diagonal' || modeRaw === 'NoSprite'
              ? modeRaw
              : 'Corners';
          const additionalKeys = Array.isArray(smoothComp.additionalKeys)
            ? smoothComp.additionalKeys.map(String)
            : [];
          iconSmooth = {
            mode,
            key,
            additionalKeys,
            base,
            shader,
          };
        }
      }

      let cableVis = undefined;
      if (cableVisComp) {
        let nodeGroup: string | undefined;
        const nc = comps.get('NodeContainer');
        if (nc?.nodes && typeof nc.nodes === 'object') {
          for (const n of Object.values(nc.nodes) as any[]) {
            if (n && typeof n === 'object' && typeof n.nodeGroupID === 'string') {
              nodeGroup = n.nodeGroupID;
              break;
            }
          }
        }
        cableVis = {
          statePrefix: typeof cableVisComp.statePrefix === 'string' ? cableVisComp.statePrefix : '',
          extraLayerPrefix:
            typeof cableVisComp.extraLayerPrefix === 'string' ? cableVisComp.extraLayerPrefix : undefined,
          nodeGroup,
        };
      }

      // Skip entities with absolutely no visual representation
      if (!baseSpritePath && !iconSprite && layers.length === 0) continue;
      if (hideInMenu) continue;

      const ftlEntry = ftlMap.get(`ent-${id}`);
      const rawName = typeof data.name === 'string' ? data.name : id;
      const locName = resolveFtlValue(ftlEntry?.val, ftlMap) ?? rawName;
      const locDesc =
        resolveFtlValue(ftlEntry?.desc, ftlMap) ??
        (typeof data.description === 'string' ? data.description : undefined);
      const locSuffix =
        resolveFtlValue(ftlEntry?.suffix, ftlMap) ??
        (typeof data.suffix === 'string' ? data.suffix : undefined);

      const placement = data.placement && typeof data.placement === 'object' ? data.placement : {};
      const placementMode = typeof placement.mode === 'string' ? placement.mode : 'SnapgridCenter';
      const placementSnap = Array.isArray(placement.snap) ? placement.snap.map(String) : [];

      const dlsComp = comps.get('DeviceLinkSource');
      const dlkComp = comps.get('DeviceLinkSink');
      const sourcePorts = Array.isArray(dlsComp?.ports) ? dlsComp.ports.map(String) : undefined;
      const sinkPorts = Array.isArray(dlkComp?.ports) ? dlkComp.ports.map(String) : undefined;
      const accessComp = comps.get('AccessReader');
      const hasAccessReader = comps.has('AccessReader');
      const accessProviderContainer =
        typeof accessComp?.containerAccessProvider === 'string' && accessComp.containerAccessProvider.trim()
          ? accessComp.containerAccessProvider.trim()
          : undefined;
      let defaultAccess: string[][] | undefined = Array.isArray(accessComp?.access)
        ? accessComp.access
            .filter((g: any) => Array.isArray(g))
            .map((g: any[]) => g.filter((t: any) => typeof t === 'string'))
            .filter((g: string[]) => g.length > 0)
        : undefined;
      // SS14 airlocks/windoors/lockable buttons delegate AccessReader to a board inside ContainerFill!
      if ((!defaultAccess || defaultAccess.length === 0) && accessProviderContainer) {
        const cfComp = comps.get('ContainerFill');
        const slotList = cfComp?.containers?.[accessProviderContainer];
        const boardId = Array.isArray(slotList) ? slotList.find((x: any) => typeof x === 'string') : undefined;
        if (boardId) {
          const boardResolved = resolveEntityInheritance(boardId, rawEntities, entCache);
          const boardAccess = boardResolved?.comps.get('AccessReader')?.access;
          if (Array.isArray(boardAccess)) {
            defaultAccess = boardAccess
              .filter((g: any) => Array.isArray(g))
              .map((g: any[]) => g.filter((t: any) => typeof t === 'string'))
              .filter((g: string[]) => g.length > 0);
          }
        }
      }

      entities.push({
        id,
        name: locName,
        rawName,
        description: locDesc,
        suffix: locSuffix || undefined,
        category: classifyEntity(raw.folder, id, tags),
        folder: raw.folder,
        drawDepth: drawDepthVal,
        spritePath: baseSpritePath,
        spriteState: baseSpriteState,
        spriteColor: baseSpriteColor,
        spriteScale: baseSpriteScale,
        spriteOffset: baseSpriteOffset,
        layers,
        iconSprite,
        iconState,
        iconColor,
        iconSmooth,
        cableVis,
        sourcePorts: sourcePorts?.length ? sourcePorts : undefined,
        sinkPorts: sinkPorts?.length ? sinkPorts : undefined,
        hasAccessReader: hasAccessReader || undefined,
        defaultAccess: defaultAccess?.length ? defaultAccess : undefined,
        accessProviderContainer,
        replacementKey: typeof replComp?.key === 'string' ? replComp.key : undefined,
        placementMode,
        placementSnap,
        subFloorHide,
        isPipe,
        pipeDirs: pipeDirs && pipeDirs > 0 ? pipeDirs : undefined,
        pipeLayer,
        pipeColor,
        pipeRsi,
        pipeAltProtos,
        noRot,
        anchored,
        rotatable,
        tags,
        airtight: airtight || undefined,
        atmosFixMode,
        pointLight,
        hideInMenu,
      });
    }

    // Prioritize clean standard entities (no suffix or short names), alphabetical
    entities.sort((a, b) => {
      const aHasDir = a.iconSmooth || a.cableVis ? 0 : 1;
      const bHasDir = b.iconSmooth || b.cableVis ? 0 : 1;
      if (a.category === b.category && aHasDir !== bHasDir) return aHasDir - bHasDir;
      return a.name.localeCompare(b.name, 'ru');
    });

    // Parse ALL parallax prototypes discovered anywhere in Resources/Prototypes/**/*.yml
    const tomlCache = new Map<string, { clearColor?: string; toAlpha: boolean; pointLayers: ParallaxPointLayer[] }>();
    const parallaxes: ParallaxProto[] = [];
    for (const [id, doc] of rawParallaxes.entries()) {
      const layerSource = Array.isArray(doc.layers) ? doc.layers : Array.isArray(doc.layersLQ) ? doc.layersLQ : [];
      parallaxes.push({
        id,
        layers: parseParallaxLayers(this.ss14Root, layerSource, tomlCache),
      });
    }
    parallaxes.sort((a, b) => {
      if (a.id === 'Default') return -1;
      if (b.id === 'Default') return 1;
      if (a.id === 'Blank') return -1;
      if (b.id === 'Blank') return 1;
      return a.id.localeCompare(b.id);
    });
    const parallax = parallaxes.find((p) => p.id === 'Default')?.layers ?? parallaxes[0]?.layers ?? [];

    const sourcePortsList = Array.from(sourcePortsMap.values()).sort((a, b) => a.id.localeCompare(b.id));
    const sinkPortsList = Array.from(sinkPortsMap.values()).sort((a, b) => a.id.localeCompare(b.id));
    const accessLevelsList = Array.from(accessLevelsMap.values()).sort((a, b) => a.id.localeCompare(b.id));
    const accessGroupsList = Array.from(accessGroupsMap.values()).sort((a, b) => a.id.localeCompare(b.id));

    // Detect target repository's DeviceLinkSource.linkedPorts serialization format:
    // - Legacy ValueTuple HashSet<(..., ...)> -> 'tuple' (`- - Source\n  - Sink`)
    // - Current upstream struct/record pair -> 'object' (`- source: ...\n  sink: ...`)
    let linkedPortsFormat: 'tuple' | 'object' = 'object';
    try {
      const compPath = path.join(this.ss14Root, 'Content.Shared', 'DeviceLinking', 'DeviceLinkSourceComponent.cs');
      if (fs.existsSync(compPath)) {
        const src = fs.readFileSync(compPath, 'utf-8');
        if (/HashSet\s*<\s*\(/.test(src)) linkedPortsFormat = 'tuple';
        else linkedPortsFormat = 'object';
      } else {
        const boxPath = path.join(this.ss14Root, 'Resources', 'Maps', 'box.yml');
        if (fs.existsSync(boxPath)) {
          const sample = fs.readFileSync(boxPath, 'utf-8');
          if (/linkedPorts:[\s\S]{0,120}-\s*-\s+/.test(sample)) linkedPortsFormat = 'tuple';
          else if (/linkedPorts:[\s\S]{0,120}-\s+source:\s+/.test(sample)) linkedPortsFormat = 'object';
        }
      }
    } catch {
      linkedPortsFormat = 'object';
    }

    // Detect target repository's decal serialization format:
    // - Current upstream (`ChunkEntity` + `DecalChunk` entities) -> 'DecalChunk'
    // - Legacy (`DecalGrid` component on grid entity) -> 'DecalGrid'
    let decalFormat: 'DecalGrid' | 'DecalChunk' = 'DecalGrid';
    try {
      const decalChunkCs = path.join(this.ss14Root, 'Content.Shared', 'Decals', 'DecalChunkComponent.cs');
      if (fs.existsSync(decalChunkCs)) {
        decalFormat = 'DecalChunk';
      } else {
        const boxPath = path.join(this.ss14Root, 'Resources', 'Maps', 'box.yml');
        if (fs.existsSync(boxPath)) {
          const sample = fs.readFileSync(boxPath, 'utf-8');
          if (/type:\s*DecalChunk\b/.test(sample)) decalFormat = 'DecalChunk';
        }
      }
    } catch {
      decalFormat = 'DecalGrid';
    }

    const payload: SS14IndexPayload = {
      cacheVersion: 16,
      ss14Root: this.ss14Root,
      locale: this.locale,
      loadedAt: new Date().toISOString(),
      loadMs: Date.now() - t0,
      stats: {
        tiles: tiles.length,
        entities: entities.length,
        decals: decals.length,
        palettes: palettes.length,
        parallaxes: parallaxes.length,
        entityFiles: entityFiles.length,
        ftlEntries: ftlMap.size,
        errors,
      },
      tiles,
      entities,
      decals,
      palettes,
      parallax,
      parallaxes,
      sourcePorts: sourcePortsList,
      sinkPorts: sinkPortsList,
      accessLevels: accessLevelsList,
      accessGroups: accessGroupsList,
      linkedPortsFormat,
      decalFormat,
    };

    this.index = payload;
    this.entityCompsMap = entityCompsMap;
    this.componentCatalog = Array.from(compStats.entries())
      .map(([type, info]) => ({ type, fields: info.sample, count: info.count }))
      .sort((a, b) => a.type.localeCompare(b.type));
    this.rsiMetaCache.clear();
    try {
      fs.writeFileSync(this.cachePath, JSON.stringify(payload), 'utf-8');
    } catch {
      // ignore cache write error
    }
    return payload;
  }

  private ensureComponentIndex(): void {
    if (this.entityCompsMap && this.componentCatalog) return;
    const protoRoot = path.join(this.ss14Root, 'Resources', 'Prototypes');
    const allProtoFiles = walkFiles(protoRoot, '.yml');
    const rawEntities = new Map<string, RawProto>();

    for (const file of allProtoFiles) {
      const rel = path.relative(protoRoot, file).replace(/\\/g, '/');
      const relNoEntities = rel.startsWith('Entities/') ? rel.slice('Entities/'.length) : rel;
      const folder = path.posix.dirname(relNoEntities);
      let txt: string;
      try {
        txt = fs.readFileSync(file, 'utf-8');
      } catch {
        continue;
      }
      if (!/type:\s*entity\b/.test(txt)) continue;
      let docs: Record<string, any>[] = [];
      try {
        docs = safeLoadYaml(txt) as Record<string, any>[];
      } catch {
        continue;
      }
      if (!Array.isArray(docs)) continue;
      for (const doc of docs) {
        if (!doc || typeof doc !== 'object' || doc.type !== 'entity' || typeof doc.id !== 'string') continue;
        rawEntities.set(doc.id, {
          id: doc.id,
          parents: toParentList(doc.parent),
          abstract: Boolean(doc.abstract),
          data: doc,
          folder: folder === '.' ? 'Root' : folder,
          fileBase: path.basename(file, '.yml').toLowerCase(),
        });
      }
    }

    const entCache = new Map<string, { data: Record<string, any>; comps: Map<string, Record<string, any>> }>();
    const entityCompsMap = new Map<string, Record<string, any>[]>();
    const compStats = new Map<string, { count: number; sample: Record<string, any> }>();

    for (const [id, raw] of rawEntities.entries()) {
      if (raw.abstract) continue;
      const resolved = resolveEntityInheritance(id, rawEntities, entCache);
      if (!resolved) continue;
      const compsArr = Array.from(resolved.comps.values());
      entityCompsMap.set(id, compsArr);
      for (const c of compsArr) {
        if (!c || typeof c.type !== 'string') continue;
        const prev = compStats.get(c.type);
        if (!prev) {
          compStats.set(c.type, { count: 1, sample: c });
        } else {
          prev.count += 1;
          if (Object.keys(c).length > Object.keys(prev.sample).length && Object.keys(prev.sample).length <= 1) {
            prev.sample = c;
          }
        }
      }
    }

    this.entityCompsMap = entityCompsMap;
    this.componentCatalog = Array.from(compStats.entries())
      .map(([type, info]) => ({ type, fields: info.sample, count: info.count }))
      .sort((a, b) => a.type.localeCompare(b.type));
  }

  getEntityDefaultComponents(protoId: string): Record<string, any>[] | null {
    this.ensureComponentIndex();
    return this.entityCompsMap?.get(protoId) ?? null;
  }

  getComponentCatalog(): Array<{ type: string; fields: Record<string, any>; count: number }> {
    this.ensureComponentIndex();
    return this.componentCatalog ?? [];
  }

  private isInsideTexturesDir(candidate: string): boolean {
    const resolvedBase = path.resolve(this.texturesDir);
    const resolvedTarget = path.resolve(candidate);
    const base = process.platform === 'win32' ? resolvedBase.toLowerCase() : resolvedBase;
    const target = process.platform === 'win32' ? resolvedTarget.toLowerCase() : resolvedTarget;
    return target === base || target.startsWith(base + path.sep);
  }

  getRsiMeta(relPath: string): RsiMeta | null {
    const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (clean.includes('\0')) return null;
    if (this.rsiMetaCache.has(clean)) return this.rsiMetaCache.get(clean) ?? null;

    const fullDir = path.resolve(this.texturesDir, clean);
    if (!this.isInsideTexturesDir(fullDir)) return null;
    const metaFile = path.join(fullDir, 'meta.json');
    if (!fs.existsSync(metaFile)) {
      this.rsiMetaCache.set(clean, null);
      return null;
    }
    try {
      const meta = JSON.parse(fs.readFileSync(metaFile, 'utf-8')) as RsiMeta;
      this.rsiMetaCache.set(clean, meta);
      return meta;
    } catch {
      this.rsiMetaCache.set(clean, null);
      return null;
    }
  }

  resolveTextureFile(relPath: string): string | null {
    let decoded: string;
    try {
      decoded = decodeURIComponent(relPath);
    } catch {
      return null;
    }
    if (decoded.includes('\0')) return null;
    const clean = decoded.replace(/\\/g, '/').replace(/^\/+/, '');
    const full = path.resolve(this.texturesDir, clean);
    if (!this.isInsideTexturesDir(full)) return null;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
    return null;
  }
}
