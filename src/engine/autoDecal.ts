import type { DecalProto, EntityProto, PlacedDecal, PlacedEntity, PlacedTile } from '../types/ss14.ts';
import { coordHashRng, pickWeighted, type Cell } from './shapes.ts';

export type AutoTrimMode = 'brush' | 'trim' | 'wear';
export type AutoTrimBoundary = 'walls' | 'room';
export type AutoWearStyle = 'dirty' | 'burnt' | 'rust' | 'mixed';

export interface AutoTrimPieces {
  box: string;
  lineN: string;
  lineE: string;
  lineS: string;
  lineW: string;
  cornerNe: string;
  cornerNw: string;
  cornerSe: string;
  cornerSw: string;
  innerNe: string;
  innerNw: string;
  innerSe: string;
  innerSw: string;
  endN: string;
  endE: string;
  endS: string;
  endW: string;
}

export interface AutoTrimPreset {
  id: string;
  labelRu: string;
  labelEn: string;
  tintable: boolean;
  defaultColor: string;
  pieces: AutoTrimPieces;
}

function makeTitleCaseTrim(prefix: string): AutoTrimPieces {
  return {
    box: `${prefix}Box`,
    lineN: `${prefix}LineN`,
    lineE: `${prefix}LineE`,
    lineS: `${prefix}LineS`,
    lineW: `${prefix}LineW`,
    cornerNe: `${prefix}CornerNe`,
    cornerNw: `${prefix}CornerNw`,
    cornerSe: `${prefix}CornerSe`,
    cornerSw: `${prefix}CornerSw`,
    innerNe: `${prefix}InnerNe`,
    innerNw: `${prefix}InnerNw`,
    innerSe: `${prefix}InnerSe`,
    innerSw: `${prefix}InnerSw`,
    endN: `${prefix}EndN`,
    endE: `${prefix}EndE`,
    endS: `${prefix}EndS`,
    endW: `${prefix}EndW`,
  };
}

function makeWarnTrim(mid: '' | 'Greyscale'): AutoTrimPieces {
  // Note: In SS14's Resources/Prototypes/Decals/markings.yml, non-greyscale WarnLineN/S/W are
  // famously swapped (WarnLineW -> warn_line_n, WarnLineN -> warn_line_s, WarnLineS -> warn_line_w).
  // `resolvePresetPieces` also verifies spriteState at runtime so fixed forks work automatically too.
  return {
    box: `WarnBox${mid}`,
    lineN: mid === '' ? 'WarnLineW' : `WarnLine${mid}N`,
    lineE: `WarnLine${mid}E`,
    lineS: mid === '' ? 'WarnLineN' : `WarnLine${mid}S`,
    lineW: mid === '' ? 'WarnLineS' : `WarnLine${mid}W`,
    cornerNe: `WarnCorner${mid}NE`,
    cornerNw: `WarnCorner${mid}NW`,
    cornerSe: `WarnCorner${mid}SE`,
    cornerSw: `WarnCorner${mid}SW`,
    innerNe: `WarnCornerSmall${mid}NE`,
    innerNw: `WarnCornerSmall${mid}NW`,
    innerSe: `WarnCornerSmall${mid}SE`,
    innerSw: `WarnCornerSmall${mid}SW`,
    endN: `WarnEnd${mid}N`,
    endE: `WarnEnd${mid}E`,
    endS: `WarnEnd${mid}S`,
    endW: `WarnEnd${mid}W`,
  };
}

/**
 * Resolve a preset's pieces against the loaded `decalProtos`.
 * For the `warn` preset, matches `lineN/E/S/W` by actual `spriteState` (`warn_line_n/e/s/w`)
 * so both upstream SS14 (swapped `markings.yml` IDs) and any fixed fork render accurately.
 */
export function resolvePresetPieces(
  preset: AutoTrimPreset,
  decalProtos?: Map<string, DecalProto>
): AutoTrimPieces {
  if (!decalProtos || decalProtos.size === 0 || preset.id !== 'warn') {
    return preset.pieces;
  }
  const candidates = ['WarnLineN', 'WarnLineE', 'WarnLineS', 'WarnLineW'];
  const findByState = (state: string, fallback: string): string => {
    for (const id of candidates) {
      if (decalProtos.get(id)?.spriteState === state) return id;
    }
    return fallback;
  };
  return {
    ...preset.pieces,
    lineN: findByState('warn_line_n', preset.pieces.lineN),
    lineE: findByState('warn_line_e', preset.pieces.lineE),
    lineS: findByState('warn_line_s', preset.pieces.lineS),
    lineW: findByState('warn_line_w', preset.pieces.lineW),
  };
}

export const AUTO_TRIM_PRESETS: AutoTrimPreset[] = [
  {
    id: 'warn',
    labelRu: 'Warn (жёлтая)',
    labelEn: 'Warn (yellow)',
    tintable: false,
    defaultColor: '#FFFFFFFF',
    pieces: makeWarnTrim(''),
  },
  {
    id: 'warn-grey',
    labelRu: 'Warn (цветная)',
    labelEn: 'Warn (tintable)',
    tintable: true,
    defaultColor: '#EFB34196',
    pieces: makeWarnTrim('Greyscale'),
  },
  {
    id: 'concrete',
    labelRu: 'Бетон',
    labelEn: 'Concrete',
    tintable: false,
    defaultColor: '#FFFFFFFF',
    pieces: makeTitleCaseTrim('ConcreteTrim'),
  },
  {
    id: 'gray-concrete',
    labelRu: 'Серый бетон',
    labelEn: 'Gray concrete',
    tintable: false,
    defaultColor: '#FFFFFFFF',
    pieces: makeTitleCaseTrim('GrayConcreteTrim'),
  },
  {
    id: 'wood-thin',
    labelRu: 'Дерево (тонкая)',
    labelEn: 'Wood (thin)',
    tintable: false,
    defaultColor: '#FFFFFFFF',
    pieces: makeTitleCaseTrim('WoodTrimThin'),
  },
  {
    id: 'brick-steel',
    labelRu: 'Кирпич (сталь)',
    labelEn: 'Brick (steel)',
    tintable: false,
    defaultColor: '#FFFFFFFF',
    pieces: makeTitleCaseTrim('BrickTileSteel'),
  },
  {
    id: 'brick-dark',
    labelRu: 'Кирпич (тёмн.)',
    labelEn: 'Brick (dark)',
    tintable: false,
    defaultColor: '#FFFFFFFF',
    pieces: makeTitleCaseTrim('BrickTileDark'),
  },
  {
    id: 'brick-white',
    labelRu: 'Кирпич (бел.)',
    labelEn: 'Brick (white)',
    tintable: false,
    defaultColor: '#FFFFFFFF',
    pieces: makeTitleCaseTrim('BrickTileWhite'),
  },
  {
    id: 'mini-steel',
    labelRu: 'Мини (сталь)',
    labelEn: 'Mini (steel)',
    tintable: false,
    defaultColor: '#FFFFFFFF',
    pieces: makeTitleCaseTrim('MiniTileSteel'),
  },
  {
    id: 'mini-dark',
    labelRu: 'Мини (тёмн.)',
    labelEn: 'Mini (dark)',
    tintable: false,
    defaultColor: '#FFFFFFFF',
    pieces: makeTitleCaseTrim('MiniTileDark'),
  },
  {
    id: 'mini-white',
    labelRu: 'Мини (бел.)',
    labelEn: 'Mini (white)',
    tintable: false,
    defaultColor: '#FFFFFFFF',
    pieces: makeTitleCaseTrim('MiniTileWhite'),
  },
];

const PRESET_BY_ID = new Map<string, AutoTrimPreset>(AUTO_TRIM_PRESETS.map((p) => [p.id, p]));
const PRESET_DECAL_SETS = new Map<string, Set<string>>(
  AUTO_TRIM_PRESETS.map((p) => [p.id, new Set(Object.values(p.pieces))])
);

export function getAutoTrimPreset(id: string): AutoTrimPreset {
  return PRESET_BY_ID.get(id) ?? AUTO_TRIM_PRESETS[0];
}

export function getPresetDecalIds(presetId: string): Set<string> {
  return PRESET_DECAL_SETS.get(presetId) ?? new Set();
}

export function isPresetAvailable(preset: AutoTrimPreset, decalProtos: Map<string, DecalProto>): boolean {
  if (decalProtos.size === 0) return true;
  return decalProtos.has(preset.pieces.lineN) && decalProtos.has(preset.pieces.cornerNe);
}

function tileKey(x: number, y: number): string {
  return `${x},${y}`;
}

/**
 * Given a single cell `(x, y)` and a predicate returning whether a neighbor coordinate
 * is OUTSIDE the trimmed region, returns the exact SS14 decal IDs to place at `(x, y)`.
 */
export function resolveCellTrimDecalIds(
  x: number,
  y: number,
  isOutside: (nx: number, ny: number) => boolean,
  pieces: AutoTrimPieces
): string[] {
  const outN = isOutside(x, y + 1);
  const outS = isOutside(x, y - 1);
  const outE = isOutside(x + 1, y);
  const outW = isOutside(x - 1, y);
  const outCount = (outN ? 1 : 0) + (outS ? 1 : 0) + (outE ? 1 : 0) + (outW ? 1 : 0);

  if (outCount === 4) return [pieces.box];

  if (outCount === 3) {
    if (!outS) return [pieces.endN];
    if (!outW) return [pieces.endE];
    if (!outN) return [pieces.endS];
    return [pieces.endW];
  }

  const ids: string[] = [];
  if (outCount === 2) {
    if (outN && outE) ids.push(pieces.cornerNe);
    else if (outN && outW) ids.push(pieces.cornerNw);
    else if (outS && outE) ids.push(pieces.cornerSe);
    else if (outS && outW) ids.push(pieces.cornerSw);
    else if (outN && outS) ids.push(pieces.lineN, pieces.lineS);
    else if (outE && outW) ids.push(pieces.lineE, pieces.lineW);
  } else if (outCount === 1) {
    if (outN) ids.push(pieces.lineN);
    else if (outE) ids.push(pieces.lineE);
    else if (outS) ids.push(pieces.lineS);
    else if (outW) ids.push(pieces.lineW);
  }

  // Inner corners where both adjacent cardinal neighbors are INSIDE, but the diagonal is OUTSIDE
  if (!outN && !outE && isOutside(x + 1, y + 1)) ids.push(pieces.innerNe);
  if (!outN && !outW && isOutside(x - 1, y + 1)) ids.push(pieces.innerNw);
  if (!outS && !outE && isOutside(x + 1, y - 1)) ids.push(pieces.innerSe);
  if (!outS && !outW && isOutside(x - 1, y - 1)) ids.push(pieces.innerSw);

  return ids;
}

/**
 * Flood-fill floor cells for auto-trim or auto-wear.
 * - `'room'`: stops at airtight entities AND tile ID changes (ideal for carpets, pads, zones).
 * - `'walls'`: ignores floor tile type changes; stops only at airtight entities and Space/empty tiles.
 */
export function computeAutoDecalRegion(
  startX: number,
  startY: number,
  boundary: AutoTrimBoundary,
  tiles: Map<string, PlacedTile>,
  entityByTile: Map<string, PlacedEntity[]>,
  entityProtos: Map<string, EntityProto>,
  tileProtos: Map<string, { isSpace?: boolean }>,
  maxCells = 2500
): Cell[] {
  const isWallAt = (x: number, y: number): boolean => {
    const ents = entityByTile.get(tileKey(x, y));
    if (!ents) return false;
    for (let i = 0; i < ents.length; i++) {
      if (entityProtos.get(ents[i].protoId)?.airtight) return true;
    }
    return false;
  };

  const isSpaceAt = (x: number, y: number): boolean => {
    const t = tiles.get(tileKey(x, y));
    if (!t) return true;
    return Boolean(tileProtos.get(t.id)?.isSpace) || t.id === 'Space';
  };

  if (isWallAt(startX, startY) || isSpaceAt(startX, startY)) return [];

  const startTileId = tiles.get(tileKey(startX, startY))?.id ?? null;
  const visited = new Set<string>([tileKey(startX, startY)]);
  const queue: Cell[] = [{ x: startX, y: startY }];
  const out: Cell[] = [];
  let head = 0;

  const dirs: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (head < queue.length && out.length < maxCells) {
    const cur = queue[head++];
    out.push(cur);
    for (let i = 0; i < 4; i++) {
      const nx = cur.x + dirs[i][0];
      const ny = cur.y + dirs[i][1];
      const nk = tileKey(nx, ny);
      if (visited.has(nk)) continue;
      if (isWallAt(nx, ny) || isSpaceAt(nx, ny)) continue;
      if (boundary === 'room') {
        const nId = tiles.get(nk)?.id ?? null;
        if (nId !== startTileId) continue;
      }
      visited.add(nk);
      queue.push({ x: nx, y: ny });
    }
  }
  return out;
}

export interface AutoDecalPlacement {
  id: string;
  x: number;
  y: number;
  color: string;
  angle: number;
  zIndex: number;
  cleanable: boolean;
}

/**
 * Compute perimeter trim decals for an arbitrary set of cells.
 */
export function computeTrimPlacementsForCells(
  cells: Cell[],
  preset: AutoTrimPreset,
  opts: {
    color?: string;
    zIndex?: number;
    cleanable?: boolean;
    decalProtos?: Map<string, DecalProto>;
  } = {}
): AutoDecalPlacement[] {
  const cellSet = new Set<string>(cells.map((c) => tileKey(c.x, c.y)));
  const isOutside = (nx: number, ny: number) => !cellSet.has(tileKey(nx, ny));
  const color = preset.tintable && opts.color ? opts.color : '#FFFFFFFF';
  const zIndex = opts.zIndex ?? 0;
  const cleanable = opts.cleanable ?? false;

  const pieces = resolvePresetPieces(preset, opts.decalProtos);
  const placements: AutoDecalPlacement[] = [];
  for (const c of cells) {
    const ids = resolveCellTrimDecalIds(c.x, c.y, isOutside, pieces);
    for (const id of ids) {
      if (opts.decalProtos && opts.decalProtos.size > 0 && !opts.decalProtos.has(id)) continue;
      placements.push({ id, x: c.x, y: c.y, color, angle: 0, zIndex, cleanable });
    }
  }
  return placements;
}

/**
 * Extract the integer cell set currently occupied by a preset's decals.
 */
export function collectPresetCellSet(decals: PlacedDecal[], presetId: string): Set<string> {
  const owned = getPresetDecalIds(presetId);
  const set = new Set<string>();
  for (const d of decals) {
    if (owned.has(d.id)) {
      set.add(tileKey(Math.round(d.x), Math.round(d.y)));
    }
  }
  return set;
}

/**
 * For smart brush painting: given the existing decal list and newly painted cells `(tx, ty)`,
 * returns `{ toRemove, toAdd }` updating ONLY the affected cells + their 8 neighbors for `presetId`.
 */
export function computeSmartBrushDelta(
  decals: PlacedDecal[],
  targetCellSet: Set<string>,
  affectedCells: Cell[],
  preset: AutoTrimPreset,
  opts: {
    color?: string;
    zIndex?: number;
    cleanable?: boolean;
    decalProtos?: Map<string, DecalProto>;
  } = {}
): { toRemove: PlacedDecal[]; toAdd: AutoDecalPlacement[] } {
  const ownedIds = getPresetDecalIds(preset.id);
  const recomputeSet = new Set<string>();
  for (const c of affectedCells) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        recomputeSet.add(tileKey(c.x + dx, c.y + dy));
      }
    }
  }

  const toRemove: PlacedDecal[] = [];
  for (const d of decals) {
    if (!ownedIds.has(d.id)) continue;
    const ck = tileKey(Math.round(d.x), Math.round(d.y));
    if (recomputeSet.has(ck)) toRemove.push(d);
  }

  const isOutside = (nx: number, ny: number) => !targetCellSet.has(tileKey(nx, ny));
  const color = preset.tintable && opts.color ? opts.color : '#FFFFFFFF';
  const zIndex = opts.zIndex ?? 0;
  const cleanable = opts.cleanable ?? false;

  const pieces = resolvePresetPieces(preset, opts.decalProtos);
  const toAdd: AutoDecalPlacement[] = [];
  for (const ck of recomputeSet) {
    if (!targetCellSet.has(ck)) continue;
    const [cx, cy] = ck.split(',').map(Number);
    const ids = resolveCellTrimDecalIds(cx, cy, isOutside, pieces);
    for (const id of ids) {
      if (opts.decalProtos && opts.decalProtos.size > 0 && !opts.decalProtos.has(id)) continue;
      toAdd.push({ id, x: cx, y: cy, color, angle: 0, zIndex, cleanable });
    }
  }

  return { toRemove, toAdd };
}

const WEAR_POOLS: Record<AutoWearStyle, Array<{ id: string; weight: number }>> = {
  dirty: [
    { id: 'DirtLight', weight: 6 },
    { id: 'DirtMedium', weight: 4 },
    { id: 'DirtHeavy', weight: 2 },
    { id: 'Dirt', weight: 3 },
  ],
  burnt: [
    { id: 'burnt1', weight: 3 },
    { id: 'burnt2', weight: 3 },
    { id: 'burnt3', weight: 2 },
    { id: 'burnt4', weight: 2 },
  ],
  rust: [
    { id: 'Rust', weight: 6 },
    { id: 'Damaged', weight: 3 },
    { id: 'DirtLight', weight: 2 },
  ],
  mixed: [
    { id: 'DirtLight', weight: 6 },
    { id: 'DirtMedium', weight: 3 },
    { id: 'Rust', weight: 3 },
    { id: 'Damaged', weight: 2 },
    { id: 'burnt1', weight: 1 },
    { id: 'burnt2', weight: 1 },
  ],
};

/**
 * Scatter realistic wear decals (dirt/rust/scorch marks) weighted toward
 * doors, wall corners, airtight walls, and pipes/vents.
 */
export function computeAutoWearPlacements(
  cells: Cell[],
  entityByTile: Map<string, PlacedEntity[]>,
  entityProtos: Map<string, EntityProto>,
  opts: {
    style: AutoWearStyle;
    density: number; // 0..100
    seed: number;
    zIndex?: number;
    decalProtos?: Map<string, DecalProto>;
  }
): AutoDecalPlacement[] {
  const pool = WEAR_POOLS[opts.style].filter(
    (it) => !opts.decalProtos || opts.decalProtos.size === 0 || opts.decalProtos.has(it.id)
  );
  if (pool.length === 0 || opts.density <= 0) return [];

  const isDoorAt = (x: number, y: number): boolean => {
    const ents = entityByTile.get(tileKey(x, y));
    if (!ents) return false;
    return ents.some((e) => {
      const ep = entityProtos.get(e.protoId);
      return ep?.category === 'doors' || /airlock|door/i.test(e.protoId);
    });
  };
  const isWallAt = (x: number, y: number): boolean => {
    const ents = entityByTile.get(tileKey(x, y));
    if (!ents) return false;
    return ents.some((e) => Boolean(entityProtos.get(e.protoId)?.airtight) && !isDoorAt(x, y));
  };
  const hasPipeAt = (x: number, y: number): boolean => {
    const ents = entityByTile.get(tileKey(x, y));
    if (!ents) return false;
    return ents.some((e) => {
      const ep = entityProtos.get(e.protoId);
      return Boolean(ep?.isPipe) || ep?.category === 'pipes';
    });
  };

  const baseProb = Math.max(0, Math.min(1, opts.density / 100));
  const out: AutoDecalPlacement[] = [];
  const cardinals = [0, 90, 180, 270];

  for (const c of cells) {
    let adjWalls = 0;
    let nearDoor = false;
    const nearPipe = hasPipeAt(c.x, c.y);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      if (isDoorAt(c.x + dx, c.y + dy)) nearDoor = true;
      else if (isWallAt(c.x + dx, c.y + dy)) adjWalls++;
    }

    // Weight probability toward natural high-traffic / high-grime tiles
    let weight = 0.22; // open floor baseline
    if (nearDoor) weight = Math.max(weight, 0.95);
    if (adjWalls >= 2) weight = Math.max(weight, 0.85); // wall corner
    else if (adjWalls === 1) weight = Math.max(weight, 0.5);
    if (nearPipe) weight = Math.max(weight, 0.65);

    const roll = coordHashRng(opts.seed, c.x, c.y, 31);
    if (roll > baseProb * weight) continue;

    const pickRoll = coordHashRng(opts.seed, c.x, c.y, 73);
    const chosen = pickWeighted(pool, pickRoll);
    if (!chosen) continue;

    const rotRoll = coordHashRng(opts.seed, c.x, c.y, 97);
    const angle = cardinals[Math.floor(rotRoll * 4) % 4];
    out.push({
      id: chosen.id,
      x: c.x,
      y: c.y,
      color: '#FFFFFFFF',
      angle,
      zIndex: opts.zIndex ?? 1,
      cleanable: true,
    });
  }

  return out;
}
