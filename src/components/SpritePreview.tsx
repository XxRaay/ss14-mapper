import { useEffect, useRef } from 'react';
import type { DecalProto, EntityProto, TileProto } from '../types/ss14.ts';
import { spriteCache } from '../engine/sprites.ts';

interface EntityIconProps {
  proto: EntityProto;
  size?: number;
}

export function EntityIcon({ proto, size = 36 }: EntityIconProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let alive = true;
    const draw = () => {
      const canvas = ref.current;
      if (!alive || !canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, size, size);
      ctx.imageSmoothingEnabled = false;

      const layers = spriteCache.getPreviewLayers(proto);
      for (const l of layers) {
        const loaded = spriteCache.getImage(l.path);
        if (!loaded?.ok) continue;
        const meta = l.rsiPath ? spriteCache.getRsiMeta(l.rsiPath) : null;
        const rect =
          l.rsiPath && l.state
            ? spriteCache.getRsiFrameRect(loaded.img, meta, l.state, 'South')
            : { sx: 0, sy: 0, sw: loaded.img.naturalWidth, sh: loaded.img.naturalHeight };

        const scale = Math.min(size / Math.max(1, rect.sw), size / Math.max(1, rect.sh));
        const dw = Math.round(rect.sw * scale);
        const dh = Math.round(rect.sh * scale);
        const dx = Math.floor((size - dw) / 2);
        const dy = Math.floor((size - dh) / 2);
        spriteCache.drawFrame(ctx, l.path, rect.sx, rect.sy, rect.sw, rect.sh, dx, dy, dw, dh, l.color);
      }
    };

    draw();
    const unsub = spriteCache.onAssetLoaded(draw);
    return () => {
      alive = false;
      unsub();
    };
  }, [proto, size]);

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className="pixelated shrink-0"
      style={{ width: size, height: size }}
    />
  );
}

interface TileIconProps {
  tile: TileProto;
  size?: number;
}

export function TileIcon({ tile, size = 36 }: TileIconProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let alive = true;
    const draw = () => {
      const canvas = ref.current;
      if (!alive || !canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, size, size);
      ctx.imageSmoothingEnabled = false;

      if (tile.isSpace || !tile.sprite) {
        ctx.fillStyle = '#07080f';
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = '#7E86BF';
        ctx.fillRect(6, 8, 2, 2);
        ctx.fillRect(22, 12, 2, 2);
        ctx.fillRect(14, 24, 2, 2);
        ctx.fillStyle = '#FFD363';
        ctx.fillRect(26, 26, 2, 2);
        ctx.strokeStyle = '#333850';
        ctx.strokeRect(0.5, 0.5, size - 1, size - 1);
        return;
      }

      const loaded = spriteCache.getImage(tile.sprite);
      if (!loaded?.ok) return;
      const sw = tile.variants > 1 ? Math.floor(loaded.img.naturalWidth / tile.variants) : loaded.img.naturalWidth;
      ctx.drawImage(loaded.img, 0, 0, sw, loaded.img.naturalHeight, 0, 0, size, size);
    };

    draw();
    const unsub = spriteCache.onAssetLoaded(draw);
    return () => {
      alive = false;
      unsub();
    };
  }, [tile, size]);

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className="pixelated shrink-0 rounded-[2px] border border-[#333850]"
      style={{ width: size, height: size }}
    />
  );
}

interface DecalIconProps {
  decal: DecalProto;
  color?: string;
  size?: number;
}

export function DecalIcon({ decal, color, size = 34 }: DecalIconProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let alive = true;
    const draw = () => {
      const canvas = ref.current;
      if (!alive || !canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, size, size);
      ctx.imageSmoothingEnabled = false;
      if (!decal.spritePath) return;

      const c = color ?? '#FFFFFF';
      let rgb = c;
      let alpha = 1;
      if (c.startsWith('#') && c.length === 9) {
        rgb = c.slice(0, 7);
        alpha = Math.max(0.25, parseInt(c.slice(7, 9), 16) / 255);
      }

      if (decal.spritePath.endsWith('.rsi') && decal.spriteState) {
        const texPath = `${decal.spritePath}/${decal.spriteState}.png`;
        const loaded = spriteCache.getImage(texPath);
        if (!loaded?.ok) return;
        const meta = spriteCache.getRsiMeta(decal.spritePath);
        const rect = spriteCache.getRsiFrameRect(loaded.img, meta, decal.spriteState, 'South');
        const scale = Math.min(size / Math.max(1, rect.sw), size / Math.max(1, rect.sh));
        const dw = Math.round(rect.sw * scale);
        const dh = Math.round(rect.sh * scale);
        const dx = Math.floor((size - dw) / 2);
        const dy = Math.floor((size - dh) / 2);
        ctx.globalAlpha = alpha;
        spriteCache.drawFrame(ctx, texPath, rect.sx, rect.sy, rect.sw, rect.sh, dx, dy, dw, dh, rgb);
        ctx.globalAlpha = 1;
      } else {
        const loaded = spriteCache.getImage(decal.spritePath);
        if (!loaded?.ok) return;
        const scale = Math.min(size / Math.max(1, loaded.img.naturalWidth), size / Math.max(1, loaded.img.naturalHeight));
        const dw = Math.round(loaded.img.naturalWidth * scale);
        const dh = Math.round(loaded.img.naturalHeight * scale);
        const dx = Math.floor((size - dw) / 2);
        const dy = Math.floor((size - dh) / 2);
        ctx.globalAlpha = alpha;
        spriteCache.drawFrame(ctx, decal.spritePath, 0, 0, loaded.img.naturalWidth, loaded.img.naturalHeight, dx, dy, dw, dh, rgb);
        ctx.globalAlpha = 1;
      }
    };

    draw();
    const unsub = spriteCache.onAssetLoaded(draw);
    return () => {
      alive = false;
      unsub();
    };
  }, [decal, color, size]);

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className="pixelated shrink-0"
      style={{ width: size, height: size }}
    />
  );
}
