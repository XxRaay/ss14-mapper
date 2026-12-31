import fs from 'node:fs';
import path from 'node:path';
import type {
  AccessGroupProto,
  AccessLevelProto,
  ColorPaletteDef,
  DecalProto,
  DevicePortProto,
  EntityProto,
  IconSmoothDef,
  ParallaxProto,
  RsiMeta,
  SmoothMode,
  SpriteLayerDef,
  SS14IndexPayload,
  TileProto,
} from '../src/types/ss14.ts';
import {
  normalizeColor,
  normalizeTexPath,
  parseDrawDepth,
  parseVec2,
  safeLoadYaml,
} from './ss14-yaml.ts';
import { parseFtlFile, resolveFtlValue, type FtlEntryMap } from './ss14-ftl.ts';
import {
  isPathInsideRoot,
  parseParallaxLayers,
  type ParsedTomlParallax,
} from './ss14-parallax.ts';
import {
  classifyDecal,
  classifyEntity,
  classifyTile,
  inferPipeColor,
  inferPipeLayer,
  parsePipeDirsFromNodeContainer,
  resolveEntityInheritance,
  resolveTileInheritance,
  toParentList,
  type RawProto,
} from './ss14-classify.ts';

const ALLOWED_TEXTURE_EXTS = new Set(['.png', '.webp', '.jpg', '.jpeg', '.gif', '.bmp']);

function walkFiles(
  dir: string,
  ext: string,
  out: string[] = [],
  visitedDirs = new Set<string>()
): string[] {
  if (!fs.existsSync(dir)) return out;
  let realDir: string;
  try {
    realDir = fs.realpathSync(dir);
  } catch {
    return out;
  }
  const dirKey = process.platform === 'win32' ? realDir.toLowerCase() : realDir;
  if (visitedDirs.has(dirKey)) return out;
  visitedDirs.add(dirKey);

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, ext, out, visitedDirs);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(ext)) {
      out.push(full);
    }
  }
  return out;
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
    const ftlMap: FtlEntryMap = new Map();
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

      if (!/type:\s*(entity|tile|entityCategory|decal|palette|parallax|sourcePort|sinkPort|accessLevel|accessGroup)\b/.test(txt)) {
        continue;
      }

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
    const palOrder = new Map<string, number>([
      ['Departmental', 0],
      ['Sixteen', 1],
      ['Advanced', 2],
      ['Text', 3],
    ]);
    palettes.sort(
      (a, b) => (palOrder.get(a.id) ?? 99) - (palOrder.get(b.id) ?? 99) || a.name.localeCompare(b.name, 'en')
    );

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

    // 4. Resolve ALL Entities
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

    entities.sort((a, b) => {
      const aHasDir = a.iconSmooth || a.cableVis ? 0 : 1;
      const bHasDir = b.iconSmooth || b.cableVis ? 0 : 1;
      if (a.category === b.category && aHasDir !== bHasDir) return aHasDir - bHasDir;
      return a.name.localeCompare(b.name, 'ru');
    });

    const tomlCache = new Map<string, ParsedTomlParallax>();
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
        entityFiles: entityFileCount,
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

  getRsiMeta(relPath: string): RsiMeta | null {
    const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean || clean.includes('\0')) return null;
    if (this.rsiMetaCache.has(clean)) return this.rsiMetaCache.get(clean) ?? null;

    const fullDir = path.resolve(this.texturesDir, clean);
    if (!isPathInsideRoot(this.texturesDir, fullDir)) return null;
    const metaFile = path.join(fullDir, 'meta.json');
    if (!isPathInsideRoot(this.texturesDir, metaFile) || !fs.existsSync(metaFile)) {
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
    if (!decoded || decoded.includes('\0')) return null;
    const clean = decoded.replace(/\\/g, '/').replace(/^\/+/, '');
    const ext = path.extname(clean).toLowerCase();
    if (!ALLOWED_TEXTURE_EXTS.has(ext)) return null;
    const full = path.resolve(this.texturesDir, clean);
    if (!isPathInsideRoot(this.texturesDir, full)) return null;
    try {
      if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
    } catch {
      return null;
    }
    return null;
  }
}
