import type { EntityProto, RsiMeta, RsiStateMeta, SpriteLayerDef } from '../types/ss14.ts';

export type RsiDir = 'South' | 'North' | 'East' | 'West' | 'SouthEast' | 'SouthWest' | 'NorthEast' | 'NorthWest';

// Verified against SS14 Resources/Textures/Structures/Walls/brick.rsi/brick0.png:
// 2x2 grid: TL(0,0)=South, TR(1,0)=North, BL(0,1)=East, BR(1,1)=West
const DIR_TO_INDEX_4: Record<string, number> = {
  South: 0,
  North: 1,
  East: 2,
  West: 3,
};

const DIR_TO_INDEX_8: Record<string, number> = {
  South: 0,
  North: 1,
  East: 2,
  West: 3,
  SouthEast: 4,
  SouthWest: 5,
  NorthEast: 6,
  NorthWest: 7,
};

export interface LoadedImage {
  img: HTMLImageElement;
  ok: boolean;
  failed: boolean;
}

const HIDDEN_RUNTIME_MAP_PATTERNS = [
  'BaseWelded',
  'BaseBolted',
  'BaseEmergencyAccess',
  'MaintenancePanel',
  'ElectrifiedLayers',
  'BaseEmagging',
  'Deconstruction',
  'DamageOverlay',
  'Cracks',
  'Sparks',
  'Fire',
  'Smoke',
  'Tape',
  'Emag',
];

function isRuntimeOverlayLayer(layer: SpriteLayerDef): boolean {
  if (!layer.map?.length) return false;
  return layer.map.some((m) => HIDDEN_RUNTIME_MAP_PATTERNS.some((p) => m.includes(p)));
}

class SpriteCacheManager {
  private images = new Map<string, LoadedImage>();
  private loadingImages = new Map<string, Promise<LoadedImage>>();
  private metas = new Map<string, RsiMeta | null>();
  private loadingMetas = new Map<string, Promise<RsiMeta | null>>();
  private tintedFrames = new Map<string, HTMLCanvasElement>();
  private frameRectCache = new Map<string, { sx: number; sy: number; sw: number; sh: number }>();
  private metaStateMapCache = new Map<string, Map<string, RsiStateMeta>>();
  private metaWeakInfo = new WeakMap<RsiMeta, { id: number; byName: Map<string, RsiStateMeta> }>();
  private nextMetaId = 1;
  private onAssetLoadedListeners = new Set<() => void>();
  private notifyScheduled = false;
  private assetScope = '';

  /**
   * Scope texture and RSI meta URLs to the active SS14 repository/load so switching
   * forks never reuses stale in-memory or browser-cached textures/meta.json.
   */
  setAssetScope(rawKey: string) {
    let h = 2166136261;
    for (let i = 0; i < rawKey.length; i++) {
      h ^= rawKey.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const nextScope = (h >>> 0).toString(36);
    if (nextScope === this.assetScope) return;
    this.assetScope = nextScope;
    this.images.clear();
    this.loadingImages.clear();
    this.metas.clear();
    this.loadingMetas.clear();
    this.tintedFrames.clear();
    this.frameRectCache.clear();
    this.metaStateMapCache.clear();
    this.scheduleNotify();
  }

  onAssetLoaded(fn: () => void): () => void {
    this.onAssetLoadedListeners.add(fn);
    return () => this.onAssetLoadedListeners.delete(fn);
  }

  hasPendingAssets(): boolean {
    return this.loadingImages.size > 0 || this.loadingMetas.size > 0;
  }

  async waitForPendingAssets(timeoutMs = 6000): Promise<void> {
    if (!this.hasPendingAssets()) return;
    const deadline = Date.now() + timeoutMs;
    while (this.hasPendingAssets()) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const pending = [...this.loadingImages.values(), ...this.loadingMetas.values()];
      if (pending.length === 0) break;
      await Promise.race([
        Promise.allSettled(pending),
        new Promise<void>((resolve) => setTimeout(resolve, remaining)),
      ]);
    }
  }

  private scheduleNotify() {
    if (this.notifyScheduled) return;
    this.notifyScheduled = true;
    requestAnimationFrame(() => {
      this.notifyScheduled = false;
      for (const fn of this.onAssetLoadedListeners) fn();
    });
  }

  getTextureUrl(relPath: string): string {
    const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const base = `/api/tex/${clean.split('/').map(encodeURIComponent).join('/')}`;
    return this.assetScope ? `${base}?v=${encodeURIComponent(this.assetScope)}` : base;
  }

  getImage(relPath: string): LoadedImage | null {
    const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const cached = this.images.get(clean);
    if (cached) return cached;

    if (!this.loadingImages.has(clean)) {
      const scope = this.assetScope;
      const p = new Promise<LoadedImage>((resolve) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          const entry = { img, ok: true, failed: false };
          if (this.assetScope === scope) {
            this.images.set(clean, entry);
            this.loadingImages.delete(clean);
            this.scheduleNotify();
          }
          resolve(entry);
        };
        img.onerror = () => {
          const entry = { img, ok: false, failed: true };
          if (this.assetScope === scope) {
            this.images.set(clean, entry);
            this.loadingImages.delete(clean);
          }
          resolve(entry);
        };
        img.src = this.getTextureUrl(clean);
      });
      this.loadingImages.set(clean, p);
    }
    return null;
  }

  getRsiMeta(rsiPath: string): RsiMeta | null | undefined {
    const clean = rsiPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (this.metas.has(clean)) return this.metas.get(clean);

    if (!this.loadingMetas.has(clean)) {
      const scope = this.assetScope;
      const metaUrl = `/api/rsi-meta?path=${encodeURIComponent(clean)}${scope ? `&v=${encodeURIComponent(scope)}` : ''}`;
      const p = fetch(metaUrl)
        .then((r) => (r.ok ? (r.json() as Promise<RsiMeta>) : null))
        .catch(() => null)
        .then((meta) => {
          if (this.assetScope === scope) {
            this.metas.set(clean, meta);
            if (meta?.states?.length) {
              const sm = new Map<string, RsiStateMeta>();
              for (const s of meta.states) sm.set(s.name, s);
              this.metaStateMapCache.set(clean, sm);
            }
            this.loadingMetas.delete(clean);
            this.scheduleNotify();
          }
          return meta;
        });
      this.loadingMetas.set(clean, p);
    }
    return undefined;
  }

  private getMetaInfo(meta: RsiMeta): { id: number; byName: Map<string, RsiStateMeta> } {
    let info = this.metaWeakInfo.get(meta);
    if (!info) {
      const byName = new Map<string, RsiStateMeta>();
      if (Array.isArray(meta.states)) {
        for (const s of meta.states) byName.set(s.name, s);
      }
      info = { id: this.nextMetaId++, byName };
      this.metaWeakInfo.set(meta, info);
    }
    return info;
  }

  /**
   * Compute source rect (sx, sy, sw, sh) inside an RSI state PNG for a given direction (memoized O(1)!).
   */
  getRsiFrameRect(
    img: HTMLImageElement,
    meta: RsiMeta | null | undefined,
    stateName: string,
    dir: RsiDir = 'South'
  ): { sx: number; sy: number; sw: number; sh: number } {
    const fw = meta?.size?.x || 32;
    const fh = meta?.size?.y || 32;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const metaInfo = meta ? this.getMetaInfo(meta) : null;
    const cacheKey = `${metaInfo ? metaInfo.id : 0}|${w}x${h}|${fw}x${fh}|${stateName}|${dir}`;
    const hit = this.frameRectCache.get(cacheKey);
    if (hit) return hit;

    const st = metaInfo?.byName.get(stateName);
    const dirs = st?.directions ?? 1;

    // Animated sprites can have multiple frames per direction; take frame 0 of each dir.
    const framesPerDir = st?.delays?.[0]?.length || 1;
    let dirIndex = 0;
    if (dirs === 4) {
      dirIndex = DIR_TO_INDEX_4[dir] ?? 0;
    } else if (dirs === 8) {
      dirIndex = DIR_TO_INDEX_8[dir] ?? 0;
    }

    const totalCols = Math.max(1, Math.floor(w / fw));
    const totalRows = Math.max(1, Math.floor(h / fh));
    const idx = dirIndex * framesPerDir;
    const col = idx % totalCols;
    const row = Math.min(totalRows - 1, Math.floor(idx / totalCols));

    const res =
      col * fw >= w || row * fh >= h
        ? { sx: 0, sy: 0, sw: Math.min(fw, w), sh: Math.min(fh, h) }
        : { sx: col * fw, sy: row * fh, sw: fw, sh: fh };

    if (meta !== undefined) {
      if (this.frameRectCache.size >= 16000) {
        this.frameRectCache.clear();
      }
      this.frameRectCache.set(cacheKey, res);
    }
    return res;
  }

  hasRsiState(rsiPath: string, stateName: string): RsiStateMeta | undefined {
    const clean = rsiPath.replace(/\\/g, '/').replace(/^\/+/, '');
    return this.metaStateMapCache.get(clean)?.get(stateName);
  }

  /**
   * Draw an RSI state frame or PNG with optional SS14 multiply tinting.
   */
  drawFrame(
    ctx: CanvasRenderingContext2D,
    texPath: string,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
    color?: string
  ) {
    if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return;
    const loaded = this.getImage(texPath);
    if (!loaded || !loaded.ok) return;

    const needsTint = color && color.toLowerCase() !== '#ffffff' && color.toLowerCase() !== '#ffffffff';
    if (!needsTint) {
      ctx.drawImage(loaded.img, sx, sy, sw, sh, dx, dy, dw, dh);
      return;
    }

    const key = `${texPath}|${sx},${sy},${sw},${sh}|${color}`;
    let tinted = this.tintedFrames.get(key);
    if (!tinted) {
      tinted = document.createElement('canvas');
      tinted.width = sw;
      tinted.height = sh;
      const tctx = tinted.getContext('2d');
      if (tctx) {
        tctx.imageSmoothingEnabled = false;
        tctx.drawImage(loaded.img, sx, sy, sw, sh, 0, 0, sw, sh);
        tctx.globalCompositeOperation = 'multiply';
        tctx.fillStyle = color;
        tctx.fillRect(0, 0, sw, sh);
        tctx.globalCompositeOperation = 'destination-in';
        tctx.drawImage(loaded.img, sx, sy, sw, sh, 0, 0, sw, sh);
        tctx.globalCompositeOperation = 'source-over';
      }
      if (this.tintedFrames.size > 4000) {
        this.tintedFrames.clear();
      }
      this.tintedFrames.set(key, tinted);
    }
    ctx.drawImage(tinted, 0, 0, sw, sh, dx, dy, dw, dh);
  }

  /**
   * Resolve the best preview state/layers for an entity icon (for F5 menu & ghost fallback).
   */
  getPreviewLayers(proto: EntityProto): Array<{ path: string; rsiPath?: string; state?: string; color?: string }> {
    const out: Array<{ path: string; rsiPath?: string; state?: string; color?: string }> = [];

    // Explicit Icon component with state overrides best (e.g. wall full, cable_4, catwalk_preview)
    if (proto.iconSprite && proto.iconState) {
      if (proto.iconSprite.endsWith('.rsi')) {
        out.push({
          path: `${proto.iconSprite}/${proto.iconState}.png`,
          rsiPath: proto.iconSprite,
          state: proto.iconState,
          color: proto.iconColor,
        });
        return out;
      }
      out.push({ path: proto.iconSprite, color: proto.iconColor });
      return out;
    }

    // If IconSmooth Corners/Diagonal without explicit iconState, prefer `full` or `<base>0`
    if (proto.iconSmooth && proto.spritePath?.endsWith('.rsi')) {
      const meta = this.getRsiMeta(proto.spritePath);
      if (meta === undefined) return out; // wait for meta.json to avoid 404 on missing full.png
      if (meta?.states?.length) {
        const names = new Set(meta.states.map((s) => s.name));
        const candidate =
          (proto.iconState && names.has(proto.iconState) && proto.iconState) ||
          (names.has('full') && 'full') ||
          (names.has(`${proto.iconSmooth.base}0`) && `${proto.iconSmooth.base}0`) ||
          (names.has(`${proto.iconSmooth.base}15`) && `${proto.iconSmooth.base}15`) ||
          meta.states[0].name;
        out.push({
          path: `${proto.spritePath}/${candidate}.png`,
          rsiPath: proto.spritePath,
          state: candidate,
          color: proto.iconColor ?? proto.spriteColor,
        });
        return out;
      }
      return out;
    }

    // Layered sprites (e.g. MV cable with colored base + stripes, airlocks, consoles)
    if (proto.layers.length > 0) {
      for (const l of proto.layers) {
        if (!proto.subFloorHide && l.visible === false) continue;
        if (isRuntimeOverlayLayer(l)) continue;
        if (l.texture) {
          out.push({ path: l.texture, color: l.color });
        } else if (l.sprite && l.state) {
          if (l.sprite.endsWith('.rsi')) {
            out.push({
              path: `${l.sprite}/${l.state}.png`,
              rsiPath: l.sprite,
              state: l.state,
              color: l.color,
            });
          } else {
            out.push({ path: l.sprite, color: l.color });
          }
        }
      }
      if (out.length > 0) return out;
    }

    // Base sprite + state
    const sp = proto.iconSprite ?? proto.spritePath;
    if (sp) {
      if (sp.endsWith('.rsi')) {
        const st = proto.iconState ?? proto.spriteState;
        if (st) {
          out.push({
            path: `${sp}/${st}.png`,
            rsiPath: sp,
            state: st,
            color: proto.iconColor ?? proto.spriteColor,
          });
          return out;
        }
        const meta = this.getRsiMeta(sp);
        if (meta?.states?.length) {
          const picked =
            meta.states.find((s) => s.name === 'icon' || s.name === 'full' || s.name === 'closed' || s.name === 'base') ??
            meta.states[0];
          out.push({
            path: `${sp}/${picked.name}.png`,
            rsiPath: sp,
            state: picked.name,
            color: proto.iconColor ?? proto.spriteColor,
          });
          return out;
        }
      } else {
        out.push({ path: sp, color: proto.iconColor ?? proto.spriteColor });
      }
    }

    return out;
  }

  /**
   * Draw a regular (non-smoothed) entity layer or multi-layer sprite at (0,0) center in world pixels.
   */
  drawEntitySimple(
    ctx: CanvasRenderingContext2D,
    proto: EntityProto,
    tilePx: number,
    dir: RsiDir = 'South',
    skipRotationOnMultiDir = false
  ) {
    const layers = proto.layers;
    if (layers.length > 0) {
      for (const layer of layers) {
        this.drawSpriteLayer(ctx, proto, layer, tilePx, dir, skipRotationOnMultiDir);
      }
      return;
    }

    if (proto.spritePath) {
      this.drawSpriteLayer(
        ctx,
        proto,
        {
          sprite: proto.spritePath,
          state: proto.spriteState,
          color: proto.spriteColor,
          scale: proto.spriteScale,
          offset: proto.spriteOffset,
          visible: true,
        },
        tilePx,
        dir,
        skipRotationOnMultiDir
      );
    }
  }

  drawSpriteLayer(
    ctx: CanvasRenderingContext2D,
    proto: EntityProto,
    layer: SpriteLayerDef,
    tilePx: number,
    dir: RsiDir,
    _skipRot = false
  ) {
    if (!proto.subFloorHide && layer.visible === false) return;
    if (isRuntimeOverlayLayer(layer)) return;

    const scale = layer.scale ?? proto.spriteScale ?? [1, 1];
    const offset = layer.offset ?? proto.spriteOffset ?? [0, 0];

    if (layer.texture) {
      const loaded = this.getImage(layer.texture);
      if (!loaded?.ok) return;
      const w = (loaded.img.naturalWidth / 32) * tilePx * scale[0];
      const h = (loaded.img.naturalHeight / 32) * tilePx * scale[1];
      this.drawFrame(
        ctx,
        layer.texture,
        0,
        0,
        loaded.img.naturalWidth,
        loaded.img.naturalHeight,
        -w / 2 + offset[0] * tilePx,
        -h / 2 - offset[1] * tilePx,
        w,
        h,
        layer.color
      );
      return;
    }

    const sp = layer.sprite ?? proto.spritePath;
    if (!sp) return;

    if (sp.endsWith('.rsi')) {
      const meta = this.getRsiMeta(sp);
      let stateName = layer.state ?? proto.spriteState ?? proto.iconState;
      if (!stateName && meta?.states?.length) {
        stateName =
          (meta.states.find((s) => s.name === 'closed' || s.name === 'full' || s.name === 'icon' || s.name === 'base')?.name) ??
          meta.states[0].name;
      }
      if (!stateName) return;
      const texPath = `${sp}/${stateName}.png`;
      const loaded = this.getImage(texPath);
      if (!loaded?.ok) return;
      const rect = this.getRsiFrameRect(loaded.img, meta, stateName, dir);
      const w = (rect.sw / 32) * tilePx * scale[0];
      const h = (rect.sh / 32) * tilePx * scale[1];
      this.drawFrame(
        ctx,
        texPath,
        rect.sx,
        rect.sy,
        rect.sw,
        rect.sh,
        -w / 2 + offset[0] * tilePx,
        -h / 2 - offset[1] * tilePx,
        w,
        h,
        layer.color
      );
      return;
    }

    const loaded = this.getImage(sp);
    if (!loaded?.ok) return;
    const w = (loaded.img.naturalWidth / 32) * tilePx * scale[0];
    const h = (loaded.img.naturalHeight / 32) * tilePx * scale[1];
    this.drawFrame(
      ctx,
      sp,
      0,
      0,
      loaded.img.naturalWidth,
      loaded.img.naturalHeight,
      -w / 2 + offset[0] * tilePx,
      -h / 2 - offset[1] * tilePx,
      w,
      h,
      layer.color
    );
  }
}

export const spriteCache = new SpriteCacheManager();
