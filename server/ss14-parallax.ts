import fs from 'node:fs';
import path from 'node:path';
import type { ParallaxConfigLayer, ParallaxPointLayer } from '../src/types/ss14.ts';
import { normalizeTexPath, parseVec2 } from './ss14-yaml.ts';

export function isPathInsideRoot(baseDir: string, candidatePath: string): boolean {
  const norm = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const resolvedBase = norm(path.resolve(baseDir));
  const resolvedTarget = norm(path.resolve(candidatePath));
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return false;
  }
  // If target exists on disk, also verify realpath to prevent symlink/junction directory escapes
  if (fs.existsSync(candidatePath)) {
    try {
      const realBase = norm(fs.realpathSync(baseDir));
      const realTarget = norm(fs.realpathSync(candidatePath));
      if (realTarget !== realBase && !realTarget.startsWith(realBase + path.sep)) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

export interface ParsedTomlParallax {
  clearColor?: string;
  toAlpha: boolean;
  pointLayers: ParallaxPointLayer[];
}

export function parseSimpleTomlParallax(text: string): ParsedTomlParallax {
  let clearColor: string | undefined;
  let toAlpha = false;
  const pointLayers: ParallaxPointLayer[] = [];

  const blocks = text.split(/^\[\[layers\]\]\s*$/m).slice(1);
  for (const block of blocks) {
    const kv: Record<string, string> = {};
    for (const line of block.split(/\r?\n/)) {
      const clean = line.replace(/#.*$/, '').trim();
      if (!clean) continue;
      const m = clean.match(/^([A-Za-z0-9_]+)\s*=\s*(.+)$/);
      if (!m) continue;
      kv[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
    }
    if (kv.type === 'clear') {
      clearColor = kv.color || '#000000';
    } else if (kv.type === 'toalpha') {
      toAlpha = true;
    } else if (kv.type === 'points') {
      pointLayers.push({
        type: 'points',
        color: kv.closecolor || kv.color || '#FFFFFF',
        count: Number(kv.count ?? 500),
        seed: Number(kv.seed ?? 1),
        pointSize: Number(kv.pointsize ?? 1),
        mask: kv.mask === 'true',
        maskOctaves: Number(kv.maskoctaves ?? 4),
        maskPersistence: Number(kv.maskpersistence ?? 0.5),
        maskPower: Number(kv.maskpower ?? 0.35),
        maskLacunarity: Number(kv.masklacunarity ?? 1.5),
        maskFrequency: Number(kv.maskfrequency ?? 3),
        maskThreshold: Number(kv.maskthreshold ?? 0.37),
        maskSeed: Number(kv.maskseed ?? 1),
      });
    }
  }
  return { clearColor, toAlpha, pointLayers };
}

export function parseParallaxLayers(
  ss14Root: string,
  rawLayers: unknown,
  tomlCache: Map<string, ParsedTomlParallax>
): ParallaxConfigLayer[] {
  if (!Array.isArray(rawLayers)) return [];
  const resourcesDir = path.join(ss14Root, 'Resources');
  const result: ParallaxConfigLayer[] = [];

  for (const layer of rawLayers) {
    if (!layer || typeof layer !== 'object') continue;
    const slowness = Number(layer.slowness ?? 1);
    const scale = parseVec2(layer.scale) ?? [1, 1];
    const tiled = layer.tiled === false ? false : undefined;
    const controlHomePosition = parseVec2(layer.controlHomePosition) ?? undefined;
    const worldHomePosition = parseVec2(layer.worldHomePosition) ?? undefined;
    const scrolling = parseVec2(layer.scrolling) ?? undefined;
    const tex = layer.texture;
    if (!tex || typeof tex !== 'object') continue;
    if (tex.path) {
      const normalized = normalizeTexPath(tex.path);
      if (!normalized) continue;
      result.push({
        kind: 'image',
        path: normalized,
        slowness,
        scale,
        ...(tiled === false ? { tiled: false } : {}),
        ...(controlHomePosition ? { controlHomePosition } : {}),
        ...(worldHomePosition ? { worldHomePosition } : {}),
        ...(scrolling ? { scrolling } : {}),
      });
    } else if (typeof tex.configPath === 'string' && !tex.configPath.includes('\0')) {
      const cfgRel = tex.configPath.replace(/^[/\\]+/, '').replace(/[/\\]/g, path.sep);
      const cfgFull = path.resolve(resourcesDir, cfgRel);
      if (!isPathInsideRoot(resourcesDir, cfgFull)) continue;
      let parsed = tomlCache.get(cfgFull);
      if (!parsed && fs.existsSync(cfgFull)) {
        try {
          if (fs.statSync(cfgFull).isFile()) {
            parsed = parseSimpleTomlParallax(fs.readFileSync(cfgFull, 'utf-8'));
            tomlCache.set(cfgFull, parsed);
          }
        } catch {
          // ignore unreadable config
        }
      }
      if (parsed) {
        result.push({
          kind: 'generated',
          id: tex.id,
          slowness,
          scale,
          ...(tiled === false ? { tiled: false } : {}),
          ...(controlHomePosition ? { controlHomePosition } : {}),
          ...(worldHomePosition ? { worldHomePosition } : {}),
          ...(scrolling ? { scrolling } : {}),
          clearColor: parsed.clearColor,
          toAlpha: parsed.toAlpha,
          pointLayers: parsed.pointLayers,
        });
      }
    }
  }
  return result;
}
