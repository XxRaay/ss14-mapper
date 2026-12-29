import type { ParallaxConfigLayer, ParallaxPointLayer } from '../types/ss14.ts';
import { spriteCache } from './sprites.ts';

// Deterministic Mulberry32 PRNG matching seeded procedural starfields
function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fast tileable 2D value noise + FBM for SS14 nebula star masking
function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function tileableValueNoise(x: number, y: number, period: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, period, seed);
  const b = hash2(ix + 1, iy, period, seed);
  const c = hash2(ix, iy + 1, period, seed);
  const d = hash2(ix + 1, iy + 1, period, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmMask(
  nx: number,
  ny: number,
  layer: ParallaxPointLayer
): number {
  let value = 0;
  let amp = 0.5;
  let freq = Math.max(1, Math.round(layer.maskFrequency));
  let norm = 0;
  for (let i = 0; i < layer.maskOctaves; i++) {
    value += tileableValueNoise(nx * freq, ny * freq, freq, layer.maskSeed + i * 31) * amp;
    norm += amp;
    amp *= layer.maskPersistence;
    freq = Math.max(1, Math.round(freq * layer.maskLacunarity));
  }
  const normalized = norm > 0 ? value / norm : 0;
  return Math.pow(Math.max(0, normalized), layer.maskPower);
}

interface PreparedParallaxLayer {
  kind: 'image' | 'canvas';
  path?: string;
  canvas?: HTMLCanvasElement;
  sizePx: number;
  slowness: number;
  scale: [number, number];
}

export class SS14ParallaxRenderer {
  private layers: PreparedParallaxLayer[] = [];
  private initialized = false;

  init(configs: ParallaxConfigLayer[]) {
    if (this.initialized) return;
    this.initialized = true;

    const list: PreparedParallaxLayer[] = [];
    for (const cfg of configs) {
      if (cfg.kind === 'image' && cfg.path) {
        spriteCache.getImage(cfg.path);
        list.push({
          kind: 'image',
          path: cfg.path,
          sizePx: 480,
          slowness: cfg.slowness,
          scale: cfg.scale,
        });
      } else if (cfg.kind === 'generated' && cfg.pointLayers?.length) {
        const size = 1536;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, size, size);
          // Render SS14 star layers back-to-front (draw dim 2px edge stars underneath 1px bright cores!)
          const ordered = [...cfg.pointLayers].reverse();
          for (const pl of ordered) {
            const rng = mulberry32(pl.seed);
            ctx.fillStyle = pl.color;
            const ps = Math.max(1, pl.pointSize);
            // Match SS14's softer 1920px-scaled star density so deep space feels calm and authentic
            const targetCount = Math.max(12, Math.round(pl.count * 0.45));
            let drawn = 0;
            let attempts = 0;
            const maxAttempts = targetCount * 8;
            while (drawn < targetCount && attempts < maxAttempts) {
              attempts++;
              const x = Math.floor(rng() * size);
              const y = Math.floor(rng() * size);
              if (pl.mask) {
                const m = fbmMask(x / size, y / size, pl);
                if (m < pl.maskThreshold + 0.34) continue;
              }
              const ox = ps > 1 ? Math.floor(ps / 2) : 0;
              ctx.fillRect(x - ox, y - ox, ps, ps);
              // Wrap edges seamlessly for tiling
              if (x - ox < 0) ctx.fillRect(x - ox + size, y - ox, ps, ps);
              if (y - ox < 0) ctx.fillRect(x - ox, y - ox + size, ps, ps);
              drawn++;
            }
          }
        }
        list.push({
          kind: 'canvas',
          canvas,
          sizePx: size,
          slowness: cfg.slowness,
          scale: cfg.scale,
        });
      }
    }

    // Fallback starfield if SS14 parallax config wasn't found
    if (list.length === 0) {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const rng = mulberry32(3472);
        for (let i = 0; i < 420; i++) {
          const x = Math.floor(rng() * size);
          const y = Math.floor(rng() * size);
          ctx.fillStyle = i % 15 === 0 ? '#FFD363' : '#7E86BF';
          ctx.fillRect(x, y, 1, 1);
        }
      }
      list.push({ kind: 'canvas', canvas, sizePx: size, slowness: 0.99, scale: [1, 1] });
    }

    this.layers = list;
  }

  draw(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    camX: number,
    camY: number,
    tilePx: number
  ) {
    // Deep SS14 space void base
    ctx.fillStyle = '#030306';
    ctx.fillRect(0, 0, viewW, viewH);

    // Subtle visual parallax factor matching SS14's eye panning in world units
    for (const layer of this.layers) {
      const img =
        layer.kind === 'canvas'
          ? layer.canvas
          : layer.path
            ? spriteCache.getImage(layer.path)?.ok
              ? spriteCache.getImage(layer.path)!.img
              : null
            : null;
      if (!img) continue;

      const baseW = layer.kind === 'canvas' ? layer.sizePx : (img as HTMLImageElement).naturalWidth || layer.sizePx;
      const baseH = layer.kind === 'canvas' ? layer.sizePx : (img as HTMLImageElement).naturalHeight || layer.sizePx;

      // Exact SS14 ParallaxOverlay formula:
      // size = (texSize / 32) * scale (in world units) -> scaled to screen with gentle clamp so stars stay crisp
      const parallaxSpeed = 1 - layer.slowness; // 0.002 .. 0.016
      const drawW = baseW * layer.scale[0] * (layer.kind === 'image' ? 1.5 : 1);
      const drawH = baseH * layer.scale[1] * (layer.kind === 'image' ? 1.5 : 1);

      // Shift proportionally to camera world position * tilePx * (1 - slowness) * feel multiplier
      const offsetX = ((-camX * tilePx * parallaxSpeed * 12) % drawW + drawW) % drawW;
      const offsetY = ((camY * tilePx * parallaxSpeed * 12) % drawH + drawH) % drawH;

      const prevSmooth = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      if (layer.kind === 'image') {
        ctx.globalAlpha = 0.9;
      } else {
        ctx.globalAlpha = 0.72;
      }

      for (let x = offsetX - drawW; x < viewW; x += drawW) {
        for (let y = offsetY - drawH; y < viewH; y += drawH) {
          ctx.drawImage(img as CanvasImageSource, Math.floor(x), Math.floor(y), drawW, drawH);
        }
      }

      ctx.globalAlpha = 1;
      ctx.imageSmoothingEnabled = prevSmooth;
    }
  }
}
