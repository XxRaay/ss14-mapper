import { load as yamlLoad, JSON_SCHEMA } from 'js-yaml';
import type {
  EntityProto,
  PlacedDecal,
  PlacedEntity,
  PlacedTile,
  SerializedGridData,
  TileProto,
} from '../types/ss14.ts';

export const SS14_CHUNK_SIZE = 16;
export const SS14_ATMOS_CHUNK_SIZE = 4;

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
  entityProtos: Map<string, EntityProto>;
  tileProtos: Map<string, TileProto>;
}

export interface ImportResult {
  format: number;
  category: string;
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

function preprocessSS14MapYaml(text: string): string {
  let out = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  out = out.replace(/(^|\s)!type:[\w.+-]+(?=\s|$|\{|\}|\[|\])/gm, '$1');
  return out;
}

function formatFloat(n: number): string {
  if (Math.abs(n) < 1e-6) return '0';
  return Number(n.toFixed(6)).toString();
}

function yamlStr(s: string): string {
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

  // Assign clean sequential UIDs (1 = Map entity if Map, then grids, then entities)
  let nextUid = 1;
  const mapUid = includeMapEntity ? nextUid++ : null;
  const gridUidMap = new Map<number, number>();
  for (const g of grids) {
    gridUidMap.set(g.uid, nextUid++);
  }

  const allEntityEntries: Array<{
    uid: number;
    protoId: string;
    gridUid: number;
    x: number;
    y: number;
    rotation: number;
    color?: string;
  }> = [];

  let totalTiles = 0;
  let totalDecals = 0;
  let totalChunks = 0;
  let totalAtmosTiles = 0;
  let totalAtmosChunks = 0;

  for (const g of grids) {
    const gUid = gridUidMap.get(g.uid)!;
    totalTiles += g.tiles.size;
    totalDecals += g.decals.length;
    for (const e of g.entities) {
      allEntityEntries.push({
        uid: nextUid++,
        protoId: e.protoId,
        gridUid: gUid,
        x: e.x,
        y: e.y,
        rotation: e.rotation,
        color: e.color,
      });
    }
  }

  const totalEntityCount = (mapUid ? 1 : 0) + grids.length + allEntityEntries.length;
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
      buf[off + 4] = 0; // flags
      buf[off + 5] = t.variant & 0xff; // variant
      buf[off + 6] = 0; // rotation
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
    out.push(`    - type: Gravity`);
    out.push(`      gravityShakeSound: !type:SoundPathSpecifier`);
    out.push(`        path: /Audio/Effects/alert.ogg`);

    // DecalGrid v2
    out.push(`    - type: DecalGrid`);
    out.push(`      chunkCollection:`);
    out.push(`        version: 2`);
    if (g.decals.length === 0) {
      out.push(`        nodes: []`);
    } else {
      out.push(`        nodes:`);
      const groups = new Map<
        string,
        { id: string; color: string; angleRad: number; zIndex: number; cleanable: boolean; items: Array<{ uid: number; x: number; y: number }> }
      >();
      let decUid = 0;
      for (const d of g.decals) {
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
        out.push(`        - node:`);
        if (grp.angleRad !== 0) out.push(`            angle: ${grp.angleRad} rad`);
        if (grp.cleanable) out.push(`            cleanable: True`);
        if (grp.zIndex !== 0) out.push(`            zIndex: ${grp.zIndex}`);
        out.push(`            color: '${grp.color}'`);
        out.push(`            id: ${grp.id}`);
        out.push(`          decals:`);
        for (const it of grp.items) {
          out.push(`            ${it.uid}: ${formatFloat(it.x)},${formatFloat(it.y)}`);
        }
      }
    }

    // GridAtmosphere v2 (fixed exact 4x4 bitmasks!)
    if (g.hasAtmos && fixGridAtmos) {
      const atm = buildGridAtmosBlock(g, options.entityProtos, options.tileProtos);
      totalAtmosTiles += atm.atmosTiles;
      totalAtmosChunks += atm.atmosChunks;
      out.push(...atm.lines);
    } else if (g.hasAtmos) {
      out.push(`    - type: GridAtmosphere`);
      out.push(`      version: 2`);
      out.push(`      data:`);
      out.push(`        chunkSize: ${SS14_ATMOS_CHUNK_SIZE}`);
    }

    out.push(`    - type: GasTileOverlay`);
    out.push(`    - type: RadiationGridResistance`);
  }

  // Group all entities by prototype ID (matching real SS14 map files!)
  const byProto = new Map<string, typeof allEntityEntries>();
  for (const e of allEntityEntries) {
    let list = byProto.get(e.protoId);
    if (!list) {
      list = [];
      byProto.set(e.protoId, list);
    }
    list.push(e);
  }

  for (const protoId of Array.from(byProto.keys()).sort((a, b) => a.localeCompare(b))) {
    const list = byProto.get(protoId)!;
    out.push(`- proto: ${protoId}`);
    out.push(`  entities:`);
    for (const e of list) {
      out.push(`  - uid: ${e.uid}`);
      out.push(`    components:`);
      out.push(`    - type: Transform`);
      out.push(`      pos: ${formatFloat(e.x + 0.5)},${formatFloat(e.y + 0.5)}`);
      out.push(`      parent: ${e.gridUid}`);
      if (e.rotation % 4 !== 0) {
        const rad = -((e.rotation % 4) * Math.PI) / 2;
        out.push(`      rot: ${rad} rad`);
      }
      if (e.color && e.color.toUpperCase() !== '#FFFFFF') {
        out.push(`    - type: AtmosPipeColor`);
        out.push(`      color: '${e.color.toUpperCase()}'`);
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

  const entGroups = Array.isArray(doc.entities) ? doc.entities : [];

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
            const variant = raw[off + 5] ?? 0;
            const lx = i % SS14_CHUNK_SIZE;
            const ly = Math.floor(i / SS14_CHUNK_SIZE);
            const tx = cx * SS14_CHUNK_SIZE + lx;
            const ty = cy * SS14_CHUNK_SIZE + ly;
            tiles.set(tileKey(tx, ty), { id: tileName, variant });
          }
        }
      }

      const decals: PlacedDecal[] = [];
      let nextDecUid = 1;
      const nodes = decalGridComp?.chunkCollection?.nodes;
      if (Array.isArray(nodes)) {
        for (const n of nodes) {
          const def = n?.node;
          const map = n?.decals;
          if (!def || !map || typeof map !== 'object') continue;
          const decId = typeof def.id === 'string' ? def.id : '';
          if (!decId) continue;
          const color = typeof def.color === 'string' ? def.color : '#FFFFFFFF';
          const rad = parseAngleRad(def.angle);
          const angleDeg = (((-rad * 180) / Math.PI) % 360 + 360) % 360;
          const zIndex = Number(def.zIndex) || 0;
          const cleanable = Boolean(def.cleanable);
          for (const posVal of Object.values(map)) {
            const [dx, dy] = parseVec2String(posVal);
            decals.push({
              uid: nextDecUid++,
              id: decId,
              x: dx,
              y: dy,
              color,
              angle: Math.round(angleDeg),
              zIndex,
              cleanable,
            });
          }
        }
      }

      if (atmosComp) {
        const version = Number(atmosComp.version ?? 1);
        const chunkData = version === 2 ? atmosComp.data?.tiles : atmosComp.tiles;
        if (chunkData && typeof chunkData === 'object' && Object.keys(chunkData).length > 0) {
          hadAtmos = true;
          const cs = Number(atmosComp.data?.chunkSize ?? 4);
          for (const cObj of Object.values(chunkData) as any[]) {
            if (!cObj || typeof cObj !== 'object') continue;
            for (const mask of Object.values(cObj)) {
              let m = Number(mask) >>> 0;
              for (let b = 0; b < cs * cs; b++) if (m & (1 << b)) atmosTiles++;
            }
          }
        }
      }

      gridsByUid.set(uid, {
        uid,
        name: typeof metaComp?.name === 'string' ? metaComp.name : `grid-${uid}`,
        offsetX,
        offsetY,
        isShuttle: Boolean(shuttleComp),
        hasAtmos: Boolean(atmosComp || options.fixGridAtmos),
        visible: true,
        tiles,
        decals,
        entities: [],
      });
    }
  }

  // Fallback: if no explicit MapGrid found, create one empty grid
  if (gridsByUid.size === 0) {
    warnings.push('В файле не найден компонент MapGrid.');
  }

  // Pass 2: assign entities to their parent grid
  let nextEntUid = 1;
  let totalEntities = 0;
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
      const grid = gridsByUid.get(parentUid);
      if (!grid) continue;
      const [px, py] = parseVec2String(xform?.pos);
      const rad = parseAngleRad(xform?.rot);
      // Convert CCW radians -> CW cardinal step 0..3
      const cwDeg = ((-rad * 180) / Math.PI) % 360;
      const rotIdx = ((Math.round(cwDeg / 90) % 4) + 4) % 4;
      const pipeColorComp = comps.find((c) => c?.type === 'AtmosPipeColor');
      const color = typeof pipeColorComp?.color === 'string' ? pipeColorComp.color : undefined;

      grid.entities.push({
        uid: nextEntUid++,
        protoId,
        x: Math.round((px - 0.5) * 32) / 32,
        y: Math.round((py - 0.5) * 32) / 32,
        rotation: rotIdx,
        color,
      });
      totalEntities++;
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
