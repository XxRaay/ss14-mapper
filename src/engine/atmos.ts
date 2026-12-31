import type {
  EntityProto,
  PlacedEntity,
  PlacedTile,
  SerializedGridData,
  TileProto,
} from '../types/ss14.ts';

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

export const STANDARD_AIR_MIX = FIX_GRID_ATMOS_MIXES[0];

function tileKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

function modPos(a: number, b: number): number {
  return ((a % b) + b) % b;
}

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

export function countAtmosTiles(atmosComp: Record<string, any> | undefined): { atmosTiles: number; atmosChunks: number } {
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

export function buildGridAtmosBlock(
  grid: SerializedGridData,
  entityProtos: Map<string, EntityProto>,
  tileProtos: Map<string, TileProto>
): { lines: string[]; atmosTiles: number; atmosChunks: number } {
  const modes = computeFixGridAtmosModes(grid.tiles, grid.entities, entityProtos, tileProtos);

  const uniqueModeOrder: number[] = [];
  const modeToMixIdx = new Map<number, number>();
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
