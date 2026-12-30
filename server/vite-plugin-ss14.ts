import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { SS14Repository } from './ss14-loader.ts';

interface LocalConfig {
  ss14Root: string;
  locale: string;
}

const LOCAL_CONFIG_NAME = '.ss14.local.json';
const FALLBACK_CONFIG_NAME = 'ss14.config.json';

function detectAvailableLocales(ss14Root: string): string[] {
  if (!ss14Root) return [];
  const localeDir = path.join(ss14Root, 'Resources', 'Locale');
  if (!fs.existsSync(localeDir)) return [];
  try {
    return fs
      .readdirSync(localeDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

function validateSS14Root(ss14Root: string): { valid: boolean; error?: string; availableLocales: string[] } {
  const clean = ss14Root.trim().replace(/^["']|["']$/g, '');
  if (!clean) return { valid: false, error: 'Path is empty', availableLocales: [] };
  if (!fs.existsSync(clean)) return { valid: false, error: 'Directory does not exist', availableLocales: [] };
  const protoDir = path.join(clean, 'Resources', 'Prototypes');
  const texDir = path.join(clean, 'Resources', 'Textures');
  if (!fs.existsSync(protoDir) || !fs.existsSync(texDir)) {
    return {
      valid: false,
      error: 'Expected Resources/Prototypes and Resources/Textures inside this folder',
      availableLocales: [],
    };
  }
  const availableLocales = detectAvailableLocales(clean);
  return { valid: true, availableLocales };
}

function loadConfig(): LocalConfig {
  const localPath = path.resolve(process.cwd(), LOCAL_CONFIG_NAME);
  const fallbackPath = path.resolve(process.cwd(), FALLBACK_CONFIG_NAME);
  let ss14Root = process.env.SS14_ROOT || '';
  let locale = process.env.SS14_LOCALE || 'en-US';

  const readJson = (p: string) => {
    if (!fs.existsSync(p)) return null;
    try {
      return JSON.parse(fs.readFileSync(p, 'utf-8'));
    } catch {
      return null;
    }
  };

  const base = readJson(fallbackPath);
  if (base) {
    if (typeof base.ss14Root === 'string' && !ss14Root) ss14Root = base.ss14Root;
    if (typeof base.locale === 'string' && !process.env.SS14_LOCALE) locale = base.locale;
  }
  const local = readJson(localPath);
  if (local) {
    if (typeof local.ss14Root === 'string' && !process.env.SS14_ROOT) ss14Root = local.ss14Root;
    if (typeof local.locale === 'string' && !process.env.SS14_LOCALE) locale = local.locale;
  }
  return { ss14Root: ss14Root.trim(), locale: locale.trim() || 'en-US' };
}

function saveLocalConfig(cfg: LocalConfig) {
  const localPath = path.resolve(process.cwd(), LOCAL_CONFIG_NAME);
  fs.writeFileSync(localPath, JSON.stringify(cfg, null, 2) + '\n', 'utf-8');
}

function readJsonBody(req: any): Promise<any> {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk: any) => {
      raw += String(chunk);
      if (raw.length > 1024 * 64) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export function ss14VitePlugin(): Plugin {
  let cfg = loadConfig();
  let check = validateSS14Root(cfg.ss14Root);
  let repo: SS14Repository | null = check.valid ? new SS14Repository(cfg.ss14Root, cfg.locale, process.cwd()) : null;

  const rebuildRepo = (next: LocalConfig) => {
    cfg = { ss14Root: next.ss14Root.trim().replace(/^["']|["']$/g, ''), locale: next.locale.trim() || 'en-US' };
    check = validateSS14Root(cfg.ss14Root);
    repo = check.valid ? new SS14Repository(cfg.ss14Root, cfg.locale, process.cwd()) : null;
  };

  const createMiddleware = () => async (req: any, res: any, next: any) => {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const pathname = urlObj.pathname;

    const sendJson = (status: number, body: unknown, cacheControl = 'no-cache') => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', cacheControl);
      res.end(JSON.stringify(body));
    };

    if (pathname === '/api/config' && req.method === 'GET') {
      check = validateSS14Root(cfg.ss14Root);
      sendJson(200, {
        configured: Boolean(cfg.ss14Root) && check.valid,
        ss14Root: cfg.ss14Root,
        locale: cfg.locale,
        valid: check.valid,
        error: cfg.ss14Root ? check.error : undefined,
        availableLocales: check.availableLocales,
      });
      return;
    }

    if (pathname === '/api/validate' && req.method === 'GET') {
      const p = urlObj.searchParams.get('path') || '';
      const v = validateSS14Root(p);
      sendJson(200, v);
      return;
    }

    if (pathname === '/api/config' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const nextRoot = typeof body.ss14Root === 'string' ? body.ss14Root.trim().replace(/^["']|["']$/g, '') : cfg.ss14Root;
        const nextLocale = typeof body.locale === 'string' && body.locale.trim() ? body.locale.trim() : cfg.locale;
        const v = validateSS14Root(nextRoot);
        if (!v.valid) {
          sendJson(400, { ok: false, error: v.error || 'Invalid path', availableLocales: [] });
          return;
        }
        const resolvedLocale =
          v.availableLocales.length === 0 || v.availableLocales.includes(nextLocale)
            ? nextLocale
            : v.availableLocales.includes('en-US')
              ? 'en-US'
              : v.availableLocales[0];

        rebuildRepo({ ss14Root: nextRoot, locale: resolvedLocale });
        saveLocalConfig(cfg);
        sendJson(200, {
          ok: true,
          configured: true,
          ss14Root: cfg.ss14Root,
          locale: cfg.locale,
          availableLocales: v.availableLocales,
        });
      } catch (err: any) {
        sendJson(400, { ok: false, error: String(err?.message ?? err) });
      }
      return;
    }

    if (pathname === '/api/index') {
      if (!repo) {
        sendJson(412, { needsSetup: true, error: check.error || 'SS14 repository path is not configured' });
        return;
      }
      try {
        const payload = repo.getIndex(false);
        sendJson(200, payload);
      } catch (err: any) {
        sendJson(500, { error: String(err?.message ?? err) });
      }
      return;
    }

    if (pathname === '/api/reload') {
      if (!repo) {
        sendJson(412, { needsSetup: true, error: check.error || 'SS14 repository path is not configured' });
        return;
      }
      try {
        const payload = repo.getIndex(true);
        sendJson(200, { ok: true, stats: payload.stats, loadMs: payload.loadMs });
      } catch (err: any) {
        sendJson(500, { error: String(err?.message ?? err) });
      }
      return;
    }

    if (pathname === '/api/entity-components') {
      if (!repo) {
        sendJson(412, { needsSetup: true });
        return;
      }
      const protoId = urlObj.searchParams.get('proto') || '';
      if (!protoId) {
        sendJson(400, { error: 'Missing proto parameter' });
        return;
      }
      try {
        const components = repo.getEntityDefaultComponents(protoId);
        if (!components) {
          sendJson(404, { error: 'Prototype not found', protoId });
          return;
        }
        sendJson(200, { protoId, components }, 'public, max-age=300');
      } catch (err: any) {
        sendJson(500, { error: String(err?.message ?? err) });
      }
      return;
    }

    if (pathname === '/api/components') {
      if (!repo) {
        sendJson(412, { needsSetup: true });
        return;
      }
      try {
        const components = repo.getComponentCatalog();
        sendJson(200, { components }, 'public, max-age=300');
      } catch (err: any) {
        sendJson(500, { error: String(err?.message ?? err) });
      }
      return;
    }

    if (pathname === '/api/rsi-meta') {
      if (!repo) {
        sendJson(412, { needsSetup: true });
        return;
      }
      const rsiPath = urlObj.searchParams.get('path') || '';
      const meta = repo.getRsiMeta(rsiPath);
      if (!meta) {
        sendJson(404, { error: 'meta.json not found', path: rsiPath });
        return;
      }
      sendJson(200, meta, 'public, max-age=3600');
      return;
    }

    if (pathname.startsWith('/api/tex/')) {
      if (!repo) {
        res.statusCode = 412;
        res.end('Not configured');
        return;
      }
      const rel = pathname.slice('/api/tex/'.length);
      const full = repo.resolveTextureFile(rel);
      if (!full) {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      const ext = path.extname(full).toLowerCase();
      const mime =
        ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : ext === '.json'
              ? 'application/json'
              : 'application/octet-stream';
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      fs.createReadStream(full).pipe(res);
      return;
    }

    next();
  };

  return {
    name: 'ss14-live-assets',
    configureServer(server) {
      server.middlewares.use(createMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(createMiddleware());
    },
  };
}
