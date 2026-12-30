import { load as yamlLoad, JSON_SCHEMA } from 'js-yaml';
import type {
  DecalStorageFormat,
  EntityProto,
  LinkedPortsFormat,
  PlacedDecal,
  PlacedEntity,
  PlacedTile,
  PreservedChildEntity,
  SerializedGridData,
  TileProto,
} from '../types/ss14.ts';
import { parsePortLinkPair } from './deviceLink.ts';

export const SS14_CHUNK_SIZE = 16;
export const SS14_ATMOS_CHUNK_SIZE = 4;
export const SS14_DECAL_CHUNK_SIZE = 32;

// Exact SS14 Atmospherics.cs constants
const CELL_VOLUME = 2500;
const T20C = 293.15;
const FREEZER_TEMP = 235;
const GAS_R = 8.314462618;
const ONE_ATM = 101.325;
const GM_PRESSURE = 6500;
const O2_STD = 0.21;
const N2_STD = 0.79;

const MOLES_STD = (ONE_ATM * CELL_VOLUME) / (T20C * GAS_R); // 103.928...
const MOLES_FREEZER = (ONE_ATM * CELL_VOLUME) / (FREEZER_TEMP * GAS_R); // 129.591...
const MOLES_GM = (GM_PRESSURE * CELL_VOLUME) / (T20C * GAS_R); // 6666.7...

export interface GasMixDef {
  mode: number;
  label: string;
  color: string; // overlay preview color
  volume: number;
  temperature: number;
  moles: Record<string, number>;
}

// Exact 1:1 port of AtmosphereSystem.Commands.cs RebuildGridAtmosphere (fixgridatmos)
export const FIX_GRID_ATMOS_MIXES: GasMixDef[] = [
  {
    mode: 0,
    label: 'Воздух (стандарт)',
    color: 'rgba(82, 180, 233, 0.22)',
    volume: CELL_VOLUME,
    temperature: T20C,
    moles: { Oxygen: Number((MOLES_STD * O2_STD).toFixed(6)), Nitrogen: Number((MOLES_STD * N2_STD).toFixed(6)) },
  },
  {
    mode: 1,
    label: 'Вакуум',
    color: 'rgba(10, 12, 20, 0.45)',
    volume: CELL_VOLUME,
    temperature: T20C,
    moles: {},
  },
  {
    mode: 2,
    label: 'Кислород (GM)',
    color: 'rgba(56, 224, 255, 0.34)',
    volume: CELL_VOLUME,
    temperature: T20C,
    moles: { Oxygen: Number(MOLES_GM.toFixed(4)) },
  },
  {
    mode: 3,
    label: 'Азот (GM)',
    color: 'rgba(100, 130, 240, 0.34)',
    volume: CELL_VOLUME,
    temperature: T20C,
    moles: { Nitrogen: Number(MOLES_GM.toFixed(4)) },
  },
  {
    mode: 4,
    label: 'Плазма (GM)',
    color: 'rgba(220, 75, 220, 0.38)',
    volume: CELL_VOLUME,
    temperature: T20C,
    moles: { Plasma: Number(MOLES_GM.toFixed(4)) },
  },
  {
    mode: 5,
    label: 'Пожар (Plasmafire 5000K)',
    color: 'rgba(255, 95, 30, 0.45)',
    volume: CELL_VOLUME,
    temperature: 5000,
    moles: { Oxygen: Number(MOLES_GM.toFixed(4)), Plasma: Number(MOLES_GM.toFixed(4)) },
  },
  {
    mode: 6,
    label: 'Морозилка (235K)',
    color: 'rgba(140, 220, 255, 0.36)',
    volume: CELL_VOLUME,
    temperature: FREEZER_TEMP,
    moles: { Oxygen: Number((MOLES_FREEZER * O2_STD).toFixed(6)), Nitrogen: Number((MOLES_FREEZER * N2_STD).toFixed(6)) },
  },
  {
    mode: 7,
    label: 'Азот Воксы (101 kPa)',
    color: 'rgba(155, 110, 235, 0.34)',
    volume: CELL_VOLUME,
    temperature: T20C,
    moles: { Nitrogen: Number(MOLES_STD.toFixed(6)) },
  },
  {
    mode: 8,
    label: 'Воздух (GM)',
    color: 'rgba(70, 215, 145, 0.34)',
    volume: CELL_VOLUME,
    temperature: T20C,
    moles: { Oxygen: Number((MOLES_GM * O2_STD).toFixed(4)), Nitrogen: Number((MOLES_GM * N2_STD).toFixed(4)) },
  },
];

// Kept for backward compatibility
export const STANDARD_AIR_MIX = FIX_GRID_ATMOS_MIXES[0];

/**
 * Exact SS14 `fixgridatmos` computation: determines gas mixture mode (0..8) for every
 * non-space, non-airtight tile using placed `AtmosFixMarker` entities.
 */
export function computeFixGridAtmosModes(
  tiles: Map<string, PlacedTile>,
  entities: PlacedEntity[],
  entityProtos: Map<string, EntityProto>,
  tileProtos: Map<string, TileProto>
): Map<string, number> {
  const airtightTiles = new Set<string>();
  const markerModes = new Map<string, number>();

  for (const e of entities) {
    const ep = entityProtos.get(e.protoId);
    if (!ep) continue;
    const tk = tileKey(Math.round(e.x), Math.round(e.y));
    if (ep.airtight) airtightTiles.add(tk);
    if (ep.atmosFixMode !== undefined) {
      markerModes.set(tk, ep.atmosFixMode);
    }
  }

  const out = new Map<string, number>();
  for (const [k, t] of tiles.entries()) {
    const tp = tileProtos.get(t.id);
    if (tp?.isSpace || t.id === 'Space') continue;
    if (airtightTiles.has(k)) continue;
    const mode = markerModes.get(k) ?? 0;
    out.set(k, mode);
  }
  return out;
}

export interface ExportStats {
  grids: number;
  tiles: number;
  decals: number;
  entities: number;
  atmosTiles: number;
  atmosChunks: number;
  chunks: number;
}

export interface ExportOptions {
  category?: 'Map' | 'Grid';
  activeGridUid?: number; // used when category === 'Grid' to export ONLY that standalone grid (matching arrivals.yml!)
  fixGridAtmos?: boolean;
  includeMapEntity?: boolean;
  parallaxId?: string;
  mapExtraComponents?: Record<string, any>[];
  linkedPortsFormat?: LinkedPortsFormat;
  decalFormat?: DecalStorageFormat;
  entityProtos: Map<string, EntityProto>;
  tileProtos: Map<string, TileProto>;
}

export interface ImportResult {
  format: number;
  category: string;
  parallaxId?: string;
  mapExtraComponents?: Record<string, any>[];
  linkedPortsFormat?: LinkedPortsFormat;
  decalFormat?: DecalStorageFormat;
  grids: SerializedGridData[];
  atmosFixed: boolean;
  stats: {
    grids: number;
    tiles: number;
    decals: number;
    entities: number;
    hadAtmos: boolean;
    atmosTiles: number;
  };
  warnings: string[];
}

function tileKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

function parseVec2String(raw: unknown): [number, number] {
  if (typeof raw === 'string') {
    const parts = raw.split(',').map((s) => Number(s.trim()));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      return [parts[0], parts[1]];
    }
  }
  return [0, 0];
}

function parseAngleRad(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const m = raw.trim().match(/^(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*(rad|deg)?$/i);
    if (m) {
      const v = Number(m[1]);
      if (m[2]?.toLowerCase() === 'deg') return (v * Math.PI) / 180;
      return v;
    }
  }
  return 0;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

function modPos(a: number, b: number): number {
  return ((a % b) + b) % b;
}

const STANDARD_MAP_COMPS = new Set([
  'MetaData',
  'Transform',
  'Map',
  'GridTree',
  'Broadphase',
  'OccluderTree',
  'Parallax',
]);

const STANDARD_GRID_COMPS = new Set([
  'MetaData',
  'Transform',
  'MapGrid',
  'Broadphase',
  'Physics',
  'Fixtures',
  'OccluderTree',
  'SpreaderGrid',
  'Shuttle',
  'ImplicitRoof',
  'GridPathfinding',
  'DecalGrid',
  'GridAtmosphere',
  'GasTileOverlay',
  'RadiationGridResistance',
]);

function countAtmosTiles(atmosComp: Record<string, any> | undefined): { atmosTiles: number; atmosChunks: number } {
  if (!atmosComp) return { atmosTiles: 0, atmosChunks: 0 };
  const version = Number(atmosComp.version ?? 1);
  const chunkData = version === 2 ? atmosComp.data?.tiles : atmosComp.tiles;
  if (!chunkData || typeof chunkData !== 'object') return { atmosTiles: 0, atmosChunks: 0 };
  const cs = Number(atmosComp.data?.chunkSize ?? SS14_ATMOS_CHUNK_SIZE);
  let atmosTiles = 0;
  let atmosChunks = 0;
  for (const cObj of Object.values(chunkData) as any[]) {
    if (!cObj || typeof cObj !== 'object') continue;
    atmosChunks++;
    for (const mask of Object.values(cObj)) {
      const m = Number(mask) >>> 0;
      for (let b = 0; b < cs * cs; b++) if (m & (1 << b)) atmosTiles++;
    }
  }
  return { atmosTiles, atmosChunks };
}

function preprocessSS14MapYaml(text: string): string {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = clean.split(/\r?\n/);
  const out: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Preserve inline empty mapping `!type:Tag {}` lines like `stash: !type:ContainerSlot {}`
    const mEmpty = line.match(/^(\s*)((?:-\s+)?[^:#\n]+:\s*)!type:([\w.+-]+)\s*\{\s*\}\s*$/);
    if (mEmpty) {
      const baseIndent = mEmpty[1].length + (mEmpty[2].startsWith('- ') ? 2 : 0);
      out.push(`${mEmpty[1]}${mEmpty[2]}`);
      out.push(`${' '.repeat(baseIndent + 2)}__ss14Type: '!type:${mEmpty[3]}'`);
      continue;
    }
    // Preserve mapping-value `!type:Tag` lines like `docking46345: !type:WeldJoint`
    const m = line.match(/^(\s*)((?:-\s+)?[^:#\n]+:\s*)!type:([\w.+-]+)\s*$/);
    if (m) {
      const nextLine = lines[i + 1] ?? '';
      const nextIndent = nextLine.match(/^(\s*)/)?.[1].length ?? 0;
      const baseIndent = m[1].length + (m[2].startsWith('- ') ? 2 : 0);
      out.push(`${m[1]}${m[2]}`);
      if (nextLine.trim() && nextIndent > baseIndent && !nextLine.trimStart().startsWith('- ')) {
        out.push(`${' '.repeat(nextIndent)}__ss14Type: '!type:${m[3]}'`);
      }
      continue;
    }
    // Fallback: strip inline `!type:...` tags safely so js-yaml parses without error
    out.push(line.replace(/(^|\s)!type:[\w.+-]+(?=\s|$|\{|\}|\[|\])/gm, '$1'));
  }

  return out.join('\n');
}

function isPlainObj(v: unknown): v is Record<string, any> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function hasYamlControlChars(s: string): boolean {
  return /[\r\n\t\x00-\x1f\x7f\u2028\u2029]/.test(s);
}

function escapeDoubleYaml(s: string): string {
  return JSON.stringify(s)
    .replace(/\x7f/g, '\\x7f')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function emitYamlScalar(val: unknown): string {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean') return val ? 'True' : 'False';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
  const s = String(val);
  if (s === '') return '""';
  if (hasYamlControlChars(s)) return escapeDoubleYaml(s);
  if (/^(True|False|true|false|null|~)$/.test(s)) return s;
  if (/^[A-Za-z0-9_./,-]+$/.test(s) && !/^[-0-9]/.test(s)) return s;
  if (/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s)) return s;
  if (/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(s)) return s;
  return `'${s.replace(/'/g, "''")}'`;
}

function emitYamlLines(val: unknown, indent: number, out: string[]): void {
  const pad = ' '.repeat(indent);
  if (Array.isArray(val)) {
    if (val.length === 0) return;
    for (const item of val) {
      if (isPlainObj(item)) {
        const entries = Object.entries(item).filter(([k]) => k !== '__ss14Type');
        if (entries.length === 0) {
          out.push(`${pad}- {}`);
          continue;
        }
        const [fk, fv] = entries[0];
        if (isPlainObj(fv)) {
          const tag = typeof fv.__ss14Type === 'string' ? ` ${fv.__ss14Type}` : '';
          const sub = Object.entries(fv).filter(([k]) => k !== '__ss14Type');
          if (sub.length === 0 && !tag) {
            out.push(`${pad}- ${fk}: {}`);
          } else if (sub.length === 0 && tag) {
            out.push(`${pad}- ${fk}:${tag} {}`);
          } else {
            out.push(`${pad}- ${fk}:${tag}`);
            emitYamlLines(fv, indent + 4, out);
          }
        } else if (Array.isArray(fv) && fv.length === 0) {
          out.push(`${pad}- ${fk}: []`);
        } else if (Array.isArray(fv)) {
          out.push(`${pad}- ${fk}:`);
          emitYamlLines(fv, indent + 2, out);
        } else {
          out.push(`${pad}- ${fk}: ${emitYamlScalar(fv)}`);
        }
        for (let i = 1; i < entries.length; i++) {
          const [ek, ev] = entries[i];
          emitYamlKeyVal(ek, ev, indent + 2, out);
        }
      } else if (Array.isArray(item)) {
        if (item.length === 0) {
          out.push(`${pad}- []`);
        } else {
          out.push(`${pad}- - ${emitYamlScalar(item[0])}`);
          for (let i = 1; i < item.length; i++) {
            out.push(`${pad}  - ${emitYamlScalar(item[i])}`);
          }
        }
      } else {
        out.push(`${pad}- ${emitYamlScalar(item)}`);
      }
    }
    return;
  }
  if (isPlainObj(val)) {
    for (const [k, v] of Object.entries(val)) {
      if (k === '__ss14Type') continue;
      emitYamlKeyVal(k, v, indent, out);
    }
  }
}

function emitYamlKeyVal(key: string, val: unknown, indent: number, out: string[]): void {
  const pad = ' '.repeat(indent);
  const safeKey = /^[A-Za-z0-9_.-]+$/.test(key)
    ? key
    : hasYamlControlChars(key)
      ? escapeDoubleYaml(key)
      : `'${key.replace(/'/g, "''")}'`;
  if (isPlainObj(val)) {
    const tag = typeof val.__ss14Type === 'string' ? ` ${val.__ss14Type}` : '';
    const entries = Object.entries(val).filter(([k]) => k !== '__ss14Type');
    if (entries.length === 0 && !tag) {
      out.push(`${pad}${safeKey}: {}`);
    } else if (entries.length === 0 && tag) {
      out.push(`${pad}${safeKey}:${tag} {}`);
    } else {
      out.push(`${pad}${safeKey}:${tag}`);
      emitYamlLines(val, indent + 2, out);
    }
  } else if (Array.isArray(val)) {
    if (val.length === 0) {
      out.push(`${pad}${safeKey}: []`);
    } else {
      out.push(`${pad}${safeKey}:`);
      emitYamlLines(val, indent, out);
    }
  } else {
    out.push(`${pad}${safeKey}: ${emitYamlScalar(val)}`);
  }
}

function remapComponentUids(
  comp: Record<string, any>,
  uidRemap: Map<number, number>,
  linkedPortsFormat?: LinkedPortsFormat
): Record<string, any> | null {
  const remapStrict = (v: unknown): number | null => {
    const n = Number(v);
    return Number.isInteger(n) && uidRemap.has(n) ? uidRemap.get(n)! : null;
  };
  const remapOne = (v: unknown) => {
    const n = Number(v);
    return Number.isInteger(n) && uidRemap.has(n) ? uidRemap.get(n)! : v;
  };
  if (comp.type === 'Joint' && isPlainObj(comp.joints)) {
    const joints: Record<string, any> = {};
    for (const [jid, j] of Object.entries(comp.joints)) {
      if (isPlainObj(j)) {
        const nextBodyA = j.bodyA !== undefined ? remapStrict(j.bodyA) : undefined;
        const nextBodyB = j.bodyB !== undefined ? remapStrict(j.bodyB) : undefined;
        if (nextBodyA === null || nextBodyB === null) continue; // drop dangling joint
        joints[jid] = {
          ...j,
          ...(nextBodyA !== undefined ? { bodyA: nextBodyA } : {}),
          ...(nextBodyB !== undefined ? { bodyB: nextBodyB } : {}),
        };
      } else {
        joints[jid] = j;
      }
    }
    return Object.keys(joints).length > 0 ? { ...comp, joints } : null;
  }
  if (comp.type === 'ContainerContainer' && isPlainObj(comp.containers)) {
    const containers: Record<string, any> = {};
    for (const [cid, c] of Object.entries(comp.containers)) {
      if (isPlainObj(c)) {
        const nextC: Record<string, any> = { ...c };
        if (nextC.ent !== undefined && nextC.ent !== null) {
          nextC.ent = remapStrict(nextC.ent);
        }
        if (Array.isArray(nextC.ents)) {
          nextC.ents = nextC.ents.map(remapStrict).filter((u): u is number => u !== null);
        }
        containers[cid] = nextC;
      } else {
        containers[cid] = c;
      }
    }
    return { ...comp, containers };
  }
  if (comp.type === 'DeviceNetwork' && Array.isArray(comp.deviceLists)) {
    const remapped = comp.deviceLists.map(remapStrict).filter((u): u is number => u !== null);
    const next: Record<string, any> = { ...comp };
    if (remapped.length > 0) next.deviceLists = remapped;
    else delete next.deviceLists;
    return Object.keys(next).length > 1 ? next : null;
  }
  if (comp.type === 'DeviceList' && Array.isArray(comp.devices)) {
    const remapped = comp.devices.map(remapStrict).filter((u): u is number => u !== null);
    const next: Record<string, any> = { ...comp };
    if (remapped.length > 0) next.devices = remapped;
    else delete next.devices;
    return Object.keys(next).length > 1 ? next : null;
  }
  if (comp.type === 'Docking' && comp.dockedWith !== undefined && comp.dockedWith !== null) {
    const mapped = remapStrict(comp.dockedWith);
    const next: Record<string, any> = { ...comp };
    if (mapped !== null) {
      next.dockedWith = mapped;
    } else {
      delete next.dockedWith;
      if ('docked' in next) next.docked = false;
    }
    return Object.keys(next).length > 1 ? next : null;
  }
  if (comp.type === 'Transform' && comp.parent !== undefined) {
    return { ...comp, parent: remapOne(comp.parent) };
  }
  if (comp.type === 'DeviceLinkSource' && isPlainObj(comp.linkedPorts)) {
    const linkedPorts: Record<string, any> = {};
    for (const [sinkKey, pairs] of Object.entries(comp.linkedPorts)) {
      const remappedKey = remapStrict(sinkKey);
      if (remappedKey === null) continue;
      if (linkedPortsFormat && Array.isArray(pairs)) {
        const normalizedPairs = pairs
          .map((pair) => parsePortLinkPair(pair))
          .filter((p): p is [string, string] => p !== null);
        linkedPorts[String(remappedKey)] =
          linkedPortsFormat === 'object'
            ? normalizedPairs.map(([source, sink]) => ({ source, sink }))
            : normalizedPairs.map(([source, sink]) => [source, sink]);
      } else {
        linkedPorts[String(remappedKey)] = pairs;
      }
    }
    return Object.keys(linkedPorts).length > 0 ? { ...comp, linkedPorts } : null;
  }
  return comp;
}

function emitDecalNodes(decals: PlacedDecal[], baseIndent: number, out: string[], startId = 0): number {
  const pad = ' '.repeat(baseIndent);
  const groups = new Map<
    string,
    { id: string; color: string; angleRad: number; zIndex: number; cleanable: boolean; items: Array<{ uid: number; x: number; y: number }> }
  >();
  let decUid = startId;
  for (const d of decals) {
    const col = d.color.length === 7 ? `${d.color.toUpperCase()}FF` : d.color.toUpperCase();
    // SS14 decal angle is CCW radians; our editor stores CW degrees
    const normDeg = ((d.angle % 360) + 360) % 360;
    const angleRad = normDeg === 0 ? 0 : -(normDeg * Math.PI) / 180;
    const gKey = `${d.id}|${col}|${angleRad.toFixed(6)}|${d.zIndex}|${d.cleanable ? 1 : 0}`;
    let grp = groups.get(gKey);
    if (!grp) {
      grp = { id: d.id, color: col, angleRad, zIndex: d.zIndex, cleanable: d.cleanable, items: [] };
      groups.set(gKey, grp);
    }
    grp.items.push({ uid: decUid++, x: d.x, y: d.y });
  }
  for (const grp of groups.values()) {
    out.push(`${pad}- node:`);
    if (grp.angleRad !== 0) out.push(`${pad}    angle: ${grp.angleRad} rad`);
    if (grp.cleanable) out.push(`${pad}    cleanable: True`);
    if (grp.zIndex !== 0) out.push(`${pad}    zIndex: ${grp.zIndex}`);
    out.push(`${pad}    color: '${grp.color}'`);
    out.push(`${pad}    id: ${grp.id}`);
    out.push(`${pad}  decals:`);
    for (const it of grp.items) {
      out.push(`${pad}    ${it.uid}: ${formatFloat(it.x)},${formatFloat(it.y)}`);
    }
  }
  return decUid;
}

function parseDecalNodesInto(
  nodes: unknown,
  out: PlacedDecal[],
  nextDecUidRef: { value: number },
  missingIdRef?: { count: number }
): number {
  if (!Array.isArray(nodes)) return 0;
  let added = 0;
  for (const n of nodes) {
    const def = (n as any)?.node;
    const map = (n as any)?.decals;
    if (!def || !map || typeof map !== 'object') continue;
    const rawId = def.id;
    const decId =
      typeof rawId === 'string'
        ? rawId
        : typeof rawId === 'number' && Number.isFinite(rawId)
          ? String(rawId)
          : '';
    if (!decId) {
      if (missingIdRef) missingIdRef.count += Object.keys(map).length;
      continue;
    }
    const color = typeof def.color === 'string' ? def.color : '#FFFFFFFF';
    const rad = parseAngleRad(def.angle);
    const angleDeg = (((-rad * 180) / Math.PI) % 360 + 360) % 360;
    const zIndex = Number(def.zIndex) || 0;
    const cleanable = Boolean(def.cleanable);
    for (const posVal of Object.values(map)) {
      const [dx, dy] = parseVec2String(posVal);
      out.push({
        uid: nextDecUidRef.value++,
        id: decId,
        x: dx,
        y: dy,
        color,
        angle: Math.round(angleDeg * 1000) / 1000,
        zIndex,
        cleanable,
      });
      added++;
    }
  }
  return added;
}

function formatFloat(n: number): string {
  if (Math.abs(n) < 1e-6) return '0';
  return Number(n.toFixed(6)).toString();
}

function yamlStr(s: string): string {
  if (hasYamlControlChars(s)) return escapeDoubleYaml(s);
  if (/^[A-Za-z0-9_./-]+$/.test(s) && s !== 'true' && s !== 'false' && s !== 'null' && s !== 'True' && s !== 'False') {
    return s;
  }
  return `'${s.replace(/'/g, "''")}'`;
}

function buildGridAtmosBlock(
  grid: SerializedGridData,
  entityProtos: Map<string, EntityProto>,
  tileProtos: Map<string, TileProto>
): { lines: string[]; atmosTiles: number; atmosChunks: number } {
  // Exact SS14 `fixgridatmos` + TileAtmosCollectionSerializer v2 encoding:
  // Respects AtmosFixMarker (mode 0..8), chunkSize: 4, bit (lx + ly * 4), deduplicated uniqueMixes!
  const modes = computeFixGridAtmosModes(grid.tiles, grid.entities, entityProtos, tileProtos);

  const uniqueModeOrder: number[] = [];
  const modeToMixIdx = new Map<number, number>();
  // Map chunkKey -> Map<mixIdx, uint32 bitmask>
  const chunkMixMasks = new Map<string, Map<number, number>>();
  let atmosTiles = 0;

  for (const [k, mode] of modes.entries()) {
    if (mode === 1) continue; // Vacuum (AtmosFixBlockerMarker) -> no gas mixture!
    const mixDef = FIX_GRID_ATMOS_MIXES[mode];
    if (!mixDef || Object.keys(mixDef.moles).length === 0) continue;

    let mixIdx = modeToMixIdx.get(mode);
    if (mixIdx === undefined) {
      mixIdx = uniqueModeOrder.length;
      modeToMixIdx.set(mode, mixIdx);
      uniqueModeOrder.push(mode);
    }

    const [tx, ty] = k.split(',').map(Number);
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
    const cx = floorDiv(tx, SS14_ATMOS_CHUNK_SIZE);
    const cy = floorDiv(ty, SS14_ATMOS_CHUNK_SIZE);
    const lx = modPos(tx, SS14_ATMOS_CHUNK_SIZE);
    const ly = modPos(ty, SS14_ATMOS_CHUNK_SIZE);
    const ck = `${cx},${cy}`;
    let mixMap = chunkMixMasks.get(ck);
    if (!mixMap) {
      mixMap = new Map();
      chunkMixMasks.set(ck, mixMap);
    }
    const prev = mixMap.get(mixIdx) ?? 0;
    mixMap.set(mixIdx, (prev | (1 << (lx + ly * SS14_ATMOS_CHUNK_SIZE))) >>> 0);
    atmosTiles++;
  }

  const lines: string[] = [
    `    - type: GridAtmosphere`,
    `      version: 2`,
    `      data:`,
    `        chunkSize: ${SS14_ATMOS_CHUNK_SIZE}`,
  ];

  if (atmosTiles > 0 && uniqueModeOrder.length > 0) {
    lines.push(`        uniqueMixes:`);
    for (const mode of uniqueModeOrder) {
      const m = FIX_GRID_ATMOS_MIXES[mode];
      lines.push(`        - volume: ${m.volume}`);
      lines.push(`          temperature: ${m.temperature}`);
      lines.push(`          moles:`);
      for (const [gas, val] of Object.entries(m.moles)) {
        lines.push(`            ${gas}: ${val}`);
      }
    }
    lines.push(`        tiles:`);
    const sortedChunks = Array.from(chunkMixMasks.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    for (const [ck, mixMap] of sortedChunks) {
      lines.push(`          ${ck}:`);
      for (const [mixIdx, mask] of mixMap.entries()) {
        lines.push(`            ${mixIdx}: ${mask >>> 0}`);
      }
    }
  }

  return { lines, atmosTiles, atmosChunks: chunkMixMasks.size };
}

/**
 * Export one or more grids into a real SS14 Map Format v7 `.yml` file
 * with fixed `GridAtmosphere` v2, `DecalGrid` v2, and Base64 7-byte/tile `MapGrid` chunks.
 */
export function exportSS14MapYaml(
  allGrids: SerializedGridData[],
  options: ExportOptions
): { yaml: string; stats: ExportStats } {
  const category = options.category ?? 'Map';
  const includeMapEntity = options.includeMapEntity ?? category === 'Map';
  const fixGridAtmos = options.fixGridAtmos ?? true;

  // In real SS14:
  // - category: Grid exports ONE standalone orphan grid (maps: [], orphans: [<gridUid>], NO MapEntity — e.g. Shuttles/arrivals.yml!)
  // - category: Map exports MapEntity (uid: 1) + ALL grids parented to MapEntity (maps: [1], grids: [2,3,...], orphans: [])
  const grids =
    category === 'Grid'
      ? [allGrids.find((g) => g.uid === options.activeGridUid) ?? allGrids[0]].filter(Boolean)
      : allGrids;

  // Build unified tilemap across ALL grids (Space MUST be 0!)
  const tileIdToNum = new Map<string, number>([['Space', 0]]);
  const numToTileId: string[] = ['Space'];
  for (const g of grids) {
    for (const t of g.tiles.values()) {
      if (!tileIdToNum.has(t.id)) {
        tileIdToNum.set(t.id, numToTileId.length);
        numToTileId.push(t.id);
      }
    }
  }

  // Assign clean sequential UIDs (1 = Map entity if Map, then grids, then entities, then child container entities)
  let nextUid = 1;
  const mapUid = includeMapEntity ? nextUid++ : null;
  const gridUidMap = new Map<number, number>();
  const origUidRemap = new Map<number, number>();
  for (const g of grids) {
    const newGid = nextUid++;
    gridUidMap.set(g.uid, newGid);
    if (g.origUid !== undefined) origUidRemap.set(g.origUid, newGid);
  }

  const allEntityEntries: Array<{
    uid: number;
    editorUid: number;
    protoId: string;
    gridUid: number;
    x: number;
    y: number;
    rotation: number;
    rawRotRad?: number;
    color?: string;
    rawComponents?: Record<string, any>[];
    missingComponents?: string[];
  }> = [];

  const editorUidRemapByGrid = new Map<number, Map<number, number>>();

  const allChildEntries: Array<{
    uid: number;
    protoId: string;
    rawComponents: Record<string, any>[];
  }> = [];

  let totalTiles = 0;
  let totalDecals = 0;
  let totalChunks = 0;
  let totalAtmosTiles = 0;
  let totalAtmosChunks = 0;

  for (const g of grids) {
    const gUid = gridUidMap.get(g.uid)!;
    const gEdMap = new Map<number, number>();
    editorUidRemapByGrid.set(gUid, gEdMap);
    totalTiles += g.tiles.size;
    totalDecals += g.decals.length;
    for (const e of g.entities) {
      const uid = nextUid++;
      gEdMap.set(e.uid, uid);
      if (e.origUid !== undefined) origUidRemap.set(e.origUid, uid);
      allEntityEntries.push({
        uid,
        editorUid: e.uid,
        protoId: e.protoId,
        gridUid: gUid,
        x: e.x,
        y: e.y,
        rotation: e.rotation,
        rawRotRad: e.rawRotRad,
        color: e.color,
        rawComponents: e.rawComponents,
        missingComponents: e.missingComponents,
      });
    }
    if (g.childEntities) {
      for (const ch of g.childEntities) {
        const uid = nextUid++;
        origUidRemap.set(ch.origUid, uid);
        allChildEntries.push({
          uid,
          protoId: ch.protoId,
          rawComponents: ch.rawComponents,
        });
      }
    }
  }

  const decalFormat: DecalStorageFormat = options.decalFormat ?? 'DecalGrid';

  // Prepare upstream ChunkEntity + DecalChunk entities (32x32 chunks per grid)
  const decalChunkEntries: Array<{
    uid: number;
    gridUid: number;
    cx: number;
    cy: number;
    maxDecalId: number;
    decals: PlacedDecal[];
  }> = [];
  if (decalFormat === 'DecalChunk') {
    for (const g of grids) {
      if (g.decals.length === 0) continue;
      const gUid = gridUidMap.get(g.uid)!;
      const byChunk = new Map<string, { cx: number; cy: number; decals: PlacedDecal[] }>();
      for (const d of g.decals) {
        const cx = floorDiv(Math.floor(d.x), SS14_DECAL_CHUNK_SIZE);
        const cy = floorDiv(Math.floor(d.y), SS14_DECAL_CHUNK_SIZE);
        const ck = `${cx},${cy}`;
        let bucket = byChunk.get(ck);
        if (!bucket) {
          bucket = { cx, cy, decals: [] };
          byChunk.set(ck, bucket);
        }
        bucket.decals.push(d);
      }
      let nextChunkDecalId = 0;
      const sortedKeys = Array.from(byChunk.keys()).sort((a, b) => a.localeCompare(b));
      for (const ck of sortedKeys) {
        const bucket = byChunk.get(ck)!;
        const maxDecalId = nextChunkDecalId + bucket.decals.length;
        decalChunkEntries.push({
          uid: nextUid++,
          gridUid: gUid,
          cx: bucket.cx,
          cy: bucket.cy,
          maxDecalId,
          decals: bucket.decals,
        });
        nextChunkDecalId = maxDecalId;
      }
    }
  }

  const totalEntityCount =
    (mapUid ? 1 : 0) + grids.length + decalChunkEntries.length + allEntityEntries.length + allChildEntries.length;
  const now = new Date();
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const timeStr = `${pad2(now.getMonth() + 1)}/${pad2(now.getDate())}/${now.getFullYear()} ${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;

  const out: string[] = [];
  out.push(`meta:`);
  out.push(`  format: 7`);
  out.push(`  category: ${category}`);
  out.push(`  engineVersion: 268.0.0`);
  out.push(`  forkId: ""`);
  out.push(`  forkVersion: ""`);
  out.push(`  time: ${timeStr}`);
  out.push(`  entityCount: ${totalEntityCount}`);
  out.push(`maps:${mapUid ? '' : ' []'}`);
  if (mapUid) out.push(`- ${mapUid}`);
  out.push(`grids:${grids.length ? '' : ' []'}`);
  for (const g of grids) out.push(`- ${gridUidMap.get(g.uid)!}`);
  if (category === 'Grid' && grids.length > 0) {
    out.push(`orphans:`);
    for (const g of grids) out.push(`- ${gridUidMap.get(g.uid)!}`);
  } else {
    out.push(`orphans: []`);
  }
  out.push(`nullspace: []`);
  out.push(`tilemap:`);
  for (let i = 0; i < numToTileId.length; i++) {
    out.push(`  ${i}: ${numToTileId[i]}`);
  }

  out.push(`entities:`);
  out.push(`- proto: ""`);
  out.push(`  entities:`);

  // Map Entity
  if (mapUid) {
    out.push(`  - uid: ${mapUid}`);
    out.push(`    components:`);
    out.push(`    - type: MetaData`);
    out.push(`      name: Map Entity`);
    out.push(`    - type: Transform`);
    out.push(`    - type: Map`);
    out.push(`      mapPaused: True`);
    out.push(`    - type: GridTree`);
    out.push(`    - type: Broadphase`);
    out.push(`    - type: OccluderTree`);
    if (options.parallaxId && options.parallaxId !== 'Default') {
      out.push(`    - type: Parallax`);
      out.push(`      parallax: ${emitYamlScalar(options.parallaxId)}`);
    }
    if (options.mapExtraComponents && options.mapExtraComponents.length > 0) {
      for (const comp of options.mapExtraComponents) {
        if (!comp || !comp.type || STANDARD_MAP_COMPS.has(comp.type)) continue;
        const remapped = remapComponentUids(comp, origUidRemap);
        if (remapped) emitYamlLines([remapped], 4, out);
      }
    }
  }

  // Every Grid Entity
  for (const g of grids) {
    const gUid = gridUidMap.get(g.uid)!;
    out.push(`  - uid: ${gUid}`);
    out.push(`    components:`);
    out.push(`    - type: MetaData`);
    out.push(`      name: ${yamlStr(g.name || 'grid')}`);
    out.push(`    - type: Transform`);
    if (g.offsetX !== 0 || g.offsetY !== 0) {
      out.push(`      pos: ${formatFloat(g.offsetX)},${formatFloat(g.offsetY)}`);
    }
    if (mapUid) {
      out.push(`      parent: ${mapUid}`);
    }

    // Encode 16x16 Base64 chunks (7 bytes per tile: uint32 typeId, uint8 flags, uint8 variant, uint8 rotation)
    const chunks = new Map<string, Uint8Array>();
    for (const [k, t] of g.tiles.entries()) {
      const tid = tileIdToNum.get(t.id) ?? 0;
      if (tid === 0) continue;
      const [tx, ty] = k.split(',').map(Number);
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
      const cx = floorDiv(tx, SS14_CHUNK_SIZE);
      const cy = floorDiv(ty, SS14_CHUNK_SIZE);
      const lx = modPos(tx, SS14_CHUNK_SIZE);
      const ly = modPos(ty, SS14_CHUNK_SIZE);
      const ck = `${cx},${cy}`;
      let buf = chunks.get(ck);
      if (!buf) {
        buf = new Uint8Array(SS14_CHUNK_SIZE * SS14_CHUNK_SIZE * 7);
        chunks.set(ck, buf);
      }
      const off = (lx + ly * SS14_CHUNK_SIZE) * 7;
      const dv = new DataView(buf.buffer);
      dv.setUint32(off, tid, true);
      buf[off + 4] = (t.flags ?? 0) & 0xff; // flags
      buf[off + 5] = t.variant & 0xff; // variant
      buf[off + 6] = (t.rotation ?? 0) & 0xff; // rotation
    }

    totalChunks += chunks.size;
    out.push(`    - type: MapGrid`);
    if (chunks.size > 0) {
      out.push(`      chunks:`);
      for (const [ck, buf] of Array.from(chunks.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
        out.push(`        ${ck}:`);
        out.push(`          ind: ${ck}`);
        out.push(`          tiles: ${bytesToBase64(buf)}`);
        out.push(`          version: 7`);
      }
    } else {
      out.push(`      chunks: {}`);
    }

    out.push(`    - type: Broadphase`);
    out.push(`    - type: Physics`);
    out.push(`      bodyStatus: InAir`);
    out.push(`      fixedRotation: False`);
    out.push(`      bodyType: Dynamic`);
    out.push(`    - type: Fixtures`);
    out.push(`      fixtures: {}`);
    out.push(`    - type: OccluderTree`);
    out.push(`    - type: SpreaderGrid`);
    if (g.isShuttle) {
      out.push(`    - type: Shuttle`);
      out.push(`      dampingModifier: 0.25`);
    }
    out.push(`    - type: ImplicitRoof`);
    out.push(`    - type: GridPathfinding`);
    const hasCustomGravity = Boolean(g.extraComponents?.some((c) => c?.type === 'Gravity'));
    if (!hasCustomGravity) {
      out.push(`    - type: Gravity`);
      out.push(`      gravityShakeSound: !type:SoundPathSpecifier`);
      out.push(`        path: /Audio/Effects/alert.ogg`);
    }

    // DecalGrid v2 (legacy format; upstream DecalChunk entities are emitted below under proto "")
    if (decalFormat === 'DecalGrid') {
      out.push(`    - type: DecalGrid`);
      out.push(`      chunkCollection:`);
      out.push(`        version: 2`);
      if (g.decals.length === 0) {
        out.push(`        nodes: []`);
      } else {
        out.push(`        nodes:`);
        emitDecalNodes(g.decals, 8, out, 0);
      }
    }

    // GridAtmosphere v2 (fixed exact 4x4 bitmasks, or preserve original rawAtmos verbatim!)
    if (g.hasAtmos && fixGridAtmos) {
      const atm = buildGridAtmosBlock(g, options.entityProtos, options.tileProtos);
      totalAtmosTiles += atm.atmosTiles;
      totalAtmosChunks += atm.atmosChunks;
      out.push(...atm.lines);
    } else if (g.hasAtmos && g.rawAtmos) {
      const stats = countAtmosTiles(g.rawAtmos);
      totalAtmosTiles += stats.atmosTiles;
      totalAtmosChunks += stats.atmosChunks;
      emitYamlLines([g.rawAtmos], 4, out);
    } else if (g.hasAtmos) {
      out.push(`    - type: GridAtmosphere`);
      out.push(`      version: 2`);
      out.push(`      data:`);
      out.push(`        chunkSize: ${SS14_ATMOS_CHUNK_SIZE}`);
    }

    out.push(`    - type: GasTileOverlay`);
    out.push(`    - type: RadiationGridResistance`);

    // Preserve extra grid components (BecomesStation, Joint with remapped bodyA/bodyB, etc.)
    if (g.extraComponents && g.extraComponents.length > 0) {
      for (const comp of g.extraComponents) {
        if (!comp || !comp.type || STANDARD_GRID_COMPS.has(comp.type)) continue;
        const remapped = remapComponentUids(comp, origUidRemap);
        if (remapped) emitYamlLines([remapped], 4, out);
      }
    }
  }

  // Emit upstream ChunkEntity + DecalChunk entities under proto ""
  if (decalChunkEntries.length > 0) {
    let runningDecId = 0;
    for (const ce of decalChunkEntries) {
      out.push(`  - uid: ${ce.uid}`);
      out.push(`    components:`);
      out.push(`    - type: Transform`);
      out.push(`      parent: ${ce.gridUid}`);
      out.push(`    - type: ChunkEntity`);
      out.push(`      root: ${ce.gridUid}`);
      out.push(`      chunk: ${ce.cx},${ce.cy}`);
      out.push(`    - type: DecalChunk`);
      out.push(`      maxDecalId: ${ce.maxDecalId}`);
      out.push(`      decals:`);
      out.push(`        version: 1`);
      out.push(`        nodes:`);
      runningDecId = emitDecalNodes(ce.decals, 8, out, runningDecId);
    }
  }

  // Group all entities (and preserved container child entities) by prototype ID
  const byProto = new Map<
    string,
    Array<
      | { kind: 'grid'; entry: (typeof allEntityEntries)[number] }
      | { kind: 'child'; entry: (typeof allChildEntries)[number] }
    >
  >();
  for (const e of allEntityEntries) {
    let list = byProto.get(e.protoId);
    if (!list) {
      list = [];
      byProto.set(e.protoId, list);
    }
    list.push({ kind: 'grid', entry: e });
  }
  for (const ch of allChildEntries) {
    let list = byProto.get(ch.protoId);
    if (!list) {
      list = [];
      byProto.set(ch.protoId, list);
    }
    list.push({ kind: 'child', entry: ch });
  }

  for (const protoId of Array.from(byProto.keys()).sort((a, b) => a.localeCompare(b))) {
    const list = byProto.get(protoId)!;
    out.push(`- proto: ${protoId}`);
    out.push(`  entities:`);
    for (const item of list) {
      if (item.kind === 'child') {
        const ch = item.entry;
        out.push(`  - uid: ${ch.uid}`);
        out.push(`    components:`);
        const remapped = ch.rawComponents
          .map((c) => remapComponentUids(c, origUidRemap))
          .filter((c): c is Record<string, any> => c !== null);
        emitYamlLines(remapped, 4, out);
        continue;
      }
      const e = item.entry;
      out.push(`  - uid: ${e.uid}`);
      out.push(`    components:`);
      out.push(`    - type: Transform`);
      out.push(`      pos: ${formatFloat(e.x + 0.5)},${formatFloat(e.y + 0.5)}`);
      out.push(`      parent: ${e.gridUid}`);
      if (e.rawRotRad !== undefined && Math.abs(e.rawRotRad) > 1e-6) {
        out.push(`      rot: ${e.rawRotRad} rad`);
      } else if (e.rotation % 4 !== 0) {
        const rad = -((e.rotation % 4) * Math.PI) / 2;
        out.push(`      rot: ${rad} rad`);
      }
      if (e.color && e.color.toUpperCase() !== '#FFFFFF') {
        out.push(`    - type: AtmosPipeColor`);
        out.push(`      color: '${e.color.toUpperCase()}'`);
      }
      if (e.rawComponents && e.rawComponents.length > 0) {
        const gEdMap = editorUidRemapByGrid.get(e.gridUid);
        for (const comp of e.rawComponents) {
          if (!comp || !comp.type || comp.type === 'Transform' || comp.type === 'AtmosPipeColor') continue;
          const remapped =
            comp.type === 'DeviceLinkSource' && gEdMap
              ? remapComponentUids(comp, gEdMap, options.linkedPortsFormat)
              : remapComponentUids(comp, origUidRemap);
          if (remapped) emitYamlLines([remapped], 4, out);
        }
      }
      if (e.missingComponents && e.missingComponents.length > 0) {
        out.push(`    missingComponents:`);
        for (const mc of e.missingComponents) {
          out.push(`    - ${emitYamlScalar(mc)}`);
        }
      }
    }
  }

  return {
    yaml: out.join('\n') + '\n',
    stats: {
      grids: grids.length,
      tiles: totalTiles,
      decals: totalDecals,
      entities: allEntityEntries.length,
      atmosTiles: totalAtmosTiles,
      atmosChunks: totalAtmosChunks,
      chunks: totalChunks,
    },
  };
}

/**
 * Import a real SS14 Map/Grid YAML (v6 or v7) with automatic GridAtmosphere validation & repair.
 */
export function importSS14MapYaml(
  yamlText: string,
  options: {
    entityProtos: Map<string, EntityProto>;
    tileProtos: Map<string, TileProto>;
    fixGridAtmos?: boolean;
  }
): ImportResult {
  const cleaned = preprocessSS14MapYaml(yamlText);
  const doc = yamlLoad(cleaned, { schema: JSON_SCHEMA }) as Record<string, any> | null;
  if (!doc || typeof doc !== 'object') {
    throw new Error('Неверный формат YAML карты SS14');
  }

  const warnings: string[] = [];
  const format = Number(doc.meta?.format ?? 6);
  const category = String(doc.meta?.category ?? 'Map');

  // Tilemap lookup
  const tilemap = new Map<number, string>();
  if (doc.tilemap && typeof doc.tilemap === 'object') {
    for (const [k, v] of Object.entries(doc.tilemap)) {
      tilemap.set(Number(k), String(v));
    }
  }

  const gridsByUid = new Map<number, SerializedGridData>();
  let hadAtmos = false;
  let atmosTiles = 0;
  let detectedDecalFormat: DecalStorageFormat | undefined;
  const missingDecalIdRef = { count: 0 };

  const entGroups = Array.isArray(doc.entities) ? doc.entities : [];

  // Extract Map-level Parallax and any non-template Map entity components (MapLight, MapAtmosphere, FTLDestination, etc.)
  const mapUids = new Set<number>(
    Array.isArray(doc.maps) ? doc.maps.map((v: any) => Number(v)).filter(Number.isFinite) : []
  );
  let parallaxId: string | undefined;
  let mapExtraComponents: Record<string, any>[] | undefined;
  for (const grp of entGroups) {
    if (!grp || typeof grp !== 'object') continue;
    const list = Array.isArray(grp.entities) ? grp.entities : [];
    for (const ent of list) {
      if (!ent || !Array.isArray(ent.components)) continue;
      const comps = ent.components as Record<string, any>[];
      const isMapEnt = mapUids.has(Number(ent.uid)) || comps.some((c) => c?.type === 'Map');
      if (!isMapEnt) continue;
      if (!parallaxId) {
        const pComp = comps.find((c) => c?.type === 'Parallax');
        if (pComp && typeof pComp.parallax === 'string' && pComp.parallax.trim()) {
          parallaxId = pComp.parallax.trim();
        }
      }
      if (!mapExtraComponents && !comps.some((c) => c?.type === 'MapGrid')) {
        const extras = comps.filter((c) => c?.type && !STANDARD_MAP_COMPS.has(c.type));
        if (extras.length > 0) mapExtraComponents = extras;
      }
      break;
    }
    if (parallaxId || mapExtraComponents) break;
  }

  // Pass 1: find all MapGrid entities
  for (const grp of entGroups) {
    if (!grp || typeof grp !== 'object') continue;
    const list = Array.isArray(grp.entities) ? grp.entities : [];
    for (const ent of list) {
      if (!ent || !Array.isArray(ent.components)) continue;
      const comps = ent.components as Record<string, any>[];
      const mapGridComp = comps.find((c) => c?.type === 'MapGrid');
      if (!mapGridComp) continue;

      const uid = Number(ent.uid);
      const metaComp = comps.find((c) => c?.type === 'MetaData');
      const xformComp = comps.find((c) => c?.type === 'Transform');
      const shuttleComp = comps.find((c) => c?.type === 'Shuttle');
      const decalGridComp = comps.find((c) => c?.type === 'DecalGrid');
      const atmosComp = comps.find((c) => c?.type === 'GridAtmosphere');
      const [offsetX, offsetY] = parseVec2String(xformComp?.pos);

      const tiles = new Map<string, PlacedTile>();
      if (mapGridComp.chunks && typeof mapGridComp.chunks === 'object') {
        for (const chunkObj of Object.values(mapGridComp.chunks) as any[]) {
          if (!chunkObj || typeof chunkObj.tiles !== 'string') continue;
          const [cx, cy] = parseVec2String(chunkObj.ind);
          const raw = base64ToBytes(chunkObj.tiles);
          const tileCount = SS14_CHUNK_SIZE * SS14_CHUNK_SIZE;
          const stride = raw.length === tileCount * 7 ? 7 : raw.length === tileCount * 6 ? 6 : 0;
          if (!stride) {
            warnings.push(`Неизвестный размер чанка ${cx},${cy}: ${raw.length} байт`);
            continue;
          }
          const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
          for (let i = 0; i < tileCount; i++) {
            const off = i * stride;
            const tid = dv.getUint32(off, true);
            const tileName = tilemap.get(tid);
            if (!tileName || tileName === 'Space') continue;
            const flags = raw[off + 4] ?? 0;
            const variant = raw[off + 5] ?? 0;
            const rotation = stride === 7 ? (raw[off + 6] ?? 0) : 0;
            const lx = i % SS14_CHUNK_SIZE;
            const ly = Math.floor(i / SS14_CHUNK_SIZE);
            const tx = cx * SS14_CHUNK_SIZE + lx;
            const ty = cy * SS14_CHUNK_SIZE + ly;
            const tile: PlacedTile = { id: tileName, variant };
            if (flags !== 0) tile.flags = flags;
            if (rotation !== 0) tile.rotation = rotation;
            tiles.set(tileKey(tx, ty), tile);
          }
        }
      }

      const decals: PlacedDecal[] = [];
      const nextDecUidRef = { value: 1 };
      if (decalGridComp) {
        detectedDecalFormat = detectedDecalFormat ?? 'DecalGrid';
        parseDecalNodesInto(decalGridComp?.chunkCollection?.nodes, decals, nextDecUidRef, missingDecalIdRef);
      }

      if (atmosComp) {
        const stats = countAtmosTiles(atmosComp);
        if (stats.atmosChunks > 0) {
          hadAtmos = true;
          atmosTiles += stats.atmosTiles;
        }
      }

      const extraComponents = comps.filter((c) => c?.type && !STANDARD_GRID_COMPS.has(c.type));

      gridsByUid.set(uid, {
        uid,
        origUid: uid,
        name: typeof metaComp?.name === 'string' ? metaComp.name : `grid-${uid}`,
        offsetX,
        offsetY,
        isShuttle: Boolean(shuttleComp),
        hasAtmos: Boolean(atmosComp || options.fixGridAtmos),
        visible: true,
        tiles,
        decals,
        entities: [],
        extraComponents: extraComponents.length > 0 ? extraComponents : undefined,
        rawAtmos: atmosComp ?? undefined,
        childEntities: [],
      });
    }
  }

  // Pass 1.5: import upstream ChunkEntity + DecalChunk decal entities (and exclude them from Pass 2)
  const handledChunkEntityUids = new Set<number>();
  const nextDecUidByGrid = new Map<number, { value: number }>();
  for (const [gUid, g] of gridsByUid.entries()) {
    nextDecUidByGrid.set(gUid, { value: g.decals.length + 1 });
  }
  for (const grp of entGroups) {
    if (!grp || typeof grp !== 'object') continue;
    const list = Array.isArray(grp.entities) ? grp.entities : [];
    for (const ent of list) {
      if (!ent || !Array.isArray(ent.components)) continue;
      const comps = ent.components as Record<string, any>[];
      const decalChunkComp = comps.find((c) => c?.type === 'DecalChunk');
      if (!decalChunkComp) continue;
      const entUid = Number(ent.uid);
      if (Number.isFinite(entUid)) handledChunkEntityUids.add(entUid);
      detectedDecalFormat = 'DecalChunk';

      const chunkEntComp = comps.find((c) => c?.type === 'ChunkEntity');
      const xformComp = comps.find((c) => c?.type === 'Transform');
      const rootUid = Number(chunkEntComp?.root ?? xformComp?.parent);
      const ownerGrid = gridsByUid.get(rootUid);
      if (!ownerGrid) {
        warnings.push(`DecalChunk (uid ${entUid}) ссылается на неизвестный грид ${rootUid}.`);
        continue;
      }

      const nodes = decalChunkComp?.decals?.nodes;
      if (!Array.isArray(nodes)) {
        warnings.push(`DecalChunk (uid ${entUid}) имеет неподдерживаемый формат decals.nodes.`);
        continue;
      }
      const ref = nextDecUidByGrid.get(ownerGrid.uid)!;
      parseDecalNodesInto(nodes, ownerGrid.decals, ref, missingDecalIdRef);
    }
  }

  if (missingDecalIdRef.count > 0) {
    warnings.push(`Пропущено ${missingDecalIdRef.count} декалей без id.`);
  }

  // Fallback: if no explicit MapGrid found, create one empty grid
  if (gridsByUid.size === 0) {
    warnings.push('В файле не найден компонент MapGrid.');
  }

  // Pass 2: assign entities to their parent grid (and collect container child entities!)
  let nextEntUid = 1;
  let totalEntities = 0;
  const origEntToGrid = new Map<number, SerializedGridData>();
  const orphanChildren: Array<{ parentOrigUid: number; child: PreservedChildEntity }> = [];

  for (const grp of entGroups) {
    if (!grp || typeof grp !== 'object') continue;
    const protoId = typeof grp.proto === 'string' ? grp.proto : '';
    if (!protoId) continue;
    const list = Array.isArray(grp.entities) ? grp.entities : [];
    for (const ent of list) {
      if (!ent || !Array.isArray(ent.components)) continue;
      const comps = ent.components as Record<string, any>[];
      const xform = comps.find((c) => c?.type === 'Transform');
      const parentUid = Number(xform?.parent);
      const origUid = Number(ent.uid);
      if (handledChunkEntityUids.has(origUid)) continue;
      const grid = gridsByUid.get(parentUid);
      if (!grid) {
        if (Number.isFinite(origUid) && Number.isFinite(parentUid)) {
          orphanChildren.push({
            parentOrigUid: parentUid,
            child: { origUid, protoId, rawComponents: comps },
          });
        }
        continue;
      }
      const [px, py] = parseVec2String(xform?.pos);
      const rad = parseAngleRad(xform?.rot);
      // Convert CCW radians -> CW cardinal step 0..3
      const cwDeg = ((-rad * 180) / Math.PI) % 360;
      const rotIdx = ((Math.round(cwDeg / 90) % 4) + 4) % 4;
      const pipeColorComp = comps.find((c) => c?.type === 'AtmosPipeColor');
      const color = typeof pipeColorComp?.color === 'string' ? pipeColorComp.color : undefined;
      const rawComponents = comps.filter((c) => c?.type && c.type !== 'Transform' && c.type !== 'AtmosPipeColor');
      const missingComponents = Array.isArray(ent.missingComponents)
        ? ent.missingComponents.filter((m: any) => typeof m === 'string' && m.trim().length > 0)
        : [];

      grid.entities.push({
        uid: nextEntUid++,
        origUid: Number.isFinite(origUid) ? origUid : undefined,
        protoId,
        x: Math.round((px - 0.5) * 1e6) / 1e6,
        y: Math.round((py - 0.5) * 1e6) / 1e6,
        rotation: rotIdx,
        rawRotRad: Math.abs(rad) > 1e-6 ? rad : undefined,
        color,
        rawComponents: rawComponents.length > 0 ? rawComponents : undefined,
        missingComponents: missingComponents.length > 0 ? missingComponents : undefined,
      });
      if (Number.isFinite(origUid)) origEntToGrid.set(origUid, grid);
      totalEntities++;
    }
  }

  // Attach container/child entities to the grid owning their ancestor entity
  const firstGrid = Array.from(gridsByUid.values())[0];
  for (const oc of orphanChildren) {
    const ownerGrid = origEntToGrid.get(oc.parentOrigUid) ?? firstGrid;
    if (!ownerGrid) continue;
    if (!ownerGrid.childEntities) ownerGrid.childEntities = [];
    ownerGrid.childEntities.push(oc.child);
    if (Number.isFinite(oc.child.origUid)) origEntToGrid.set(oc.child.origUid, ownerGrid);
  }

  // Pass 3: normalize DeviceLinkSource.linkedPorts keys from original YAML UIDs -> editor entity UIDs
  const origToEditorUid = new Map<number, number>();
  for (const g of gridsByUid.values()) {
    for (const e of g.entities) {
      if (e.origUid !== undefined) origToEditorUid.set(e.origUid, e.uid);
    }
  }
  let detectedLinkedPortsFormat: LinkedPortsFormat | undefined;
  for (const g of gridsByUid.values()) {
    for (const e of g.entities) {
      if (!e.rawComponents) continue;
      for (const comp of e.rawComponents) {
        if (comp?.type === 'DeviceLinkSource' && isPlainObj(comp.linkedPorts)) {
          const normalized: Record<string, any> = {};
          for (const [sinkOrigStr, pairs] of Object.entries(comp.linkedPorts)) {
            if (!detectedLinkedPortsFormat && Array.isArray(pairs)) {
              for (const pair of pairs) {
                if (isPlainObj(pair) && typeof pair.source === 'string' && typeof pair.sink === 'string') {
                  detectedLinkedPortsFormat = 'object';
                  break;
                }
                if (Array.isArray(pair) && pair.length >= 2 && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
                  detectedLinkedPortsFormat = 'tuple';
                  break;
                }
              }
            }
            const mapped = origToEditorUid.get(Number(sinkOrigStr));
            if (mapped !== undefined) {
              normalized[String(mapped)] = pairs;
            }
          }
          if (Object.keys(normalized).length > 0) comp.linkedPorts = normalized;
          else delete comp.linkedPorts;
        }
      }
    }
  }

  const grids = Array.from(gridsByUid.values());
  let totalTiles = 0;
  let totalDecals = 0;
  for (const g of grids) {
    totalTiles += g.tiles.size;
    totalDecals += g.decals.length;
  }

  const atmosFixed = Boolean(options.fixGridAtmos && !hadAtmos && totalTiles > 0);
  if (atmosFixed) {
    atmosTiles = grids.reduce((sum, g) => sum + buildGridAtmosBlock(g, options.entityProtos, options.tileProtos).atmosTiles, 0);
  }

  return {
    format,
    category,
    parallaxId,
    mapExtraComponents,
    linkedPortsFormat: detectedLinkedPortsFormat,
    decalFormat: detectedDecalFormat,
    grids,
    atmosFixed,
    stats: {
      grids: grids.length,
      tiles: totalTiles,
      decals: totalDecals,
      entities: totalEntities,
      hadAtmos,
      atmosTiles,
    },
    warnings,
  };
}
