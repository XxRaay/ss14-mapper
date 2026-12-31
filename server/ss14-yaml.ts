import { load as yamlLoad, JSON_SCHEMA } from 'js-yaml';

export const DRAW_DEPTH_MAP: Record<string, number> = {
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

export const NAMED_COLORS: Record<string, string> = {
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

export function normalizeColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('#')) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (NAMED_COLORS[lower]) return NAMED_COLORS[lower];
  return trimmed;
}

export function parseVec2(raw: unknown): [number, number] | undefined {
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

export function normalizeTexPath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let p = raw.trim().replace(/\\/g, '/');
  if (!p || p.includes('\0')) return undefined;
  if (p.startsWith('/Textures/')) p = p.slice('/Textures/'.length);
  else if (p.startsWith('Textures/')) p = p.slice('Textures/'.length);
  else if (p.startsWith('/')) p = p.slice(1);
  // Reject explicit parent traversal segments in prototype texture paths
  if (p.split('/').some((seg) => seg === '..')) return undefined;
  return p;
}

export function parseDrawDepth(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    if (raw in DRAW_DEPTH_MAP) return DRAW_DEPTH_MAP[raw];
    const num = Number(raw);
    if (Number.isFinite(num)) return num;
  }
  return 0;
}

export function fixFlowSequenceIndentation(text: string): string {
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

export function preprocessSS14Yaml(text: string): string {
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

export function safeLoadYaml(text: string): unknown[] {
  const cleaned = preprocessSS14Yaml(text);
  const parsed = yamlLoad(cleaned, { schema: JSON_SCHEMA });
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') return [parsed];
  return [];
}
