import { normalizeColor } from './ss14-yaml.ts';

export interface RawProto {
  id: string;
  parents: string[];
  abstract: boolean;
  data: Record<string, any>;
  folder: string;
  fileBase: string;
}

export function classifyEntity(folder: string, id: string, tags: string[]): string {
  const f = folder.toLowerCase();
  const idLow = id.toLowerCase();
  if (
    f.includes('/walls') ||
    f.startsWith('walls') ||
    f.includes('structures/walls') ||
    (tags.includes('Wall') && !f.includes('window'))
  ) {
    return 'walls';
  }
  if (f.includes('/windows') || f.includes('structures/windows') || idLow.includes('window')) return 'windows';
  if (f.includes('/doors') || f.includes('airlock') || idLow.startsWith('airlock') || idLow.includes('door')) return 'doors';
  if (f.includes('/furniture') || f.includes('/tables') || f.includes('/chairs') || idLow.startsWith('table') || idLow.startsWith('chair')) {
    return 'furniture';
  }
  if (f.includes('/power') || idLow.startsWith('cable') || f.includes('cable')) return 'power';
  if (
    f.includes('/piping') ||
    f.includes('atmos') ||
    idLow.startsWith('gaspipe') ||
    idLow.startsWith('gasvent') ||
    idLow.startsWith('gaspressure') ||
    idLow.startsWith('gasmixer') ||
    idLow.startsWith('gasfilter')
  ) {
    return 'pipes';
  }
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

export function classifyDecal(folder: string, fileBase: string, id: string, tags: string[]): string {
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

export function classifyTile(id: string, fileBase: string, isSpace: boolean, isSubfloor: boolean): string {
  if (isSpace || id === 'Space') return 'space';
  if (fileBase.includes('plating') || isSubfloor) return 'plating';
  if (fileBase.includes('planet') || fileBase.includes('ironsand')) return 'planet';
  if (fileBase.includes('floor')) return 'floors';
  return 'other';
}

export function toParentList(raw: unknown): string[] {
  if (typeof raw === 'string') return [raw];
  if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === 'string');
  return [];
}

export function buildComponentMap(comps: unknown): Map<string, Record<string, any>> {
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

export function resolveEntityInheritance(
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

export function resolveTileInheritance(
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

export function parsePipeDirsFromNodeContainer(nc: Record<string, any> | undefined): number {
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

export function inferPipeColor(id: string, comps: Map<string, Record<string, any>>): string | undefined {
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

export function inferPipeLayer(id: string, drawDepth: number): 0 | 1 | 2 {
  if (id.endsWith('Alt2') || drawDepth === -17) return 2;
  if (id.endsWith('Alt1') || drawDepth === -16) return 1;
  return 0;
}
