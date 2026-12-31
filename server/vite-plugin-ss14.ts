import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { SS14Repository } from './ss14-loader.ts';

interface LocalConfig {
  ss14Root: string;
  locale: string;
}

const LOCAL_CONFIG_NAME = '.ss14.local.json';
const FALLBACK_CONFIG_NAME = 'ss14.config.json';
const MAX_JSON_BODY_BYTES = 64 * 1024;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * Validate Host header against loopback hostnames to mitigate DNS rebinding attacks.
 */
export function isAllowedLocalHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed) return false;
  // IPv6 literal with optional port: [::1]:5174 or [::1]
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx < 0) return false;
    const ipv6Host = trimmed.slice(0, closeIdx + 1);
    const rest = trimmed.slice(closeIdx + 1);
    if (rest && !/^:\d+$/.test(rest)) return false;
    return LOOPBACK_HOSTS.has(ipv6Host);
  }
  const colonIdx = trimmed.lastIndexOf(':');
  const hostOnly = colonIdx >= 0 && /^\d+$/.test(trimmed.slice(colonIdx + 1))
    ? trimmed.slice(0, colonIdx)
    : trimmed;
  return LOOPBACK_HOSTS.has(hostOnly);
}

/**
 * Protect state-mutating endpoints (POST /api/config, POST /api/reload) against cross-origin CSRF.
 */
export function isTrustedMutatingRequest(
  headers: Record<string, string | string[] | undefined>,
  requireJsonContentType = true
): { ok: boolean; reason?: string } {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

  if (requireJsonContentType) {
    const ct = (first(headers['content-type']) ?? '').toLowerCase();
    if (!ct.startsWith('application/json')) {
      return { ok: false, reason: 'Expected Content-Type: application/json' };
    }
  }

  const secFetchSite = (first(headers['sec-fetch-site']) ?? '').toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return { ok: false, reason: 'Cross-site request blocked' };
  }

  const origin = first(headers['origin']);
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
        return { ok: false, reason: 'Untrusted Origin header' };
      }
    } catch {
      return { ok: false, reason: 'Malformed Origin header' };
    }
  }

  return { ok: true };
}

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

export function validateSS14Root(ss14Root: string): { valid: boolean; error?: string; availableLocales: string[] } {
  if (ss14Root.includes('\0')) {
    return { valid: false, error: 'Invalid characters in path', availableLocales: [] };
  }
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

export class PayloadTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Payload exceeds ${maxBytes} bytes`);
    this.name = 'PayloadTooLargeError';
  }
}

/**
 * Safely read and parse a UTF-8 JSON body using Buffer chunks (preserving multi-byte UTF-8 characters
 * split across TCP packets) and destroying the request stream immediately on size limit overflow.
 */
export function readJsonBody(
  req: Pick<IncomingMessage, 'on' | 'destroy'>,
  maxBytes = MAX_JSON_BODY_BYTES
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf-8');
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        fail(new PayloadTooLargeError(maxBytes));
        if (typeof req.destroy === 'function') req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString('utf-8').trim();
        if (!raw) {
          resolve({});
          return;
        }
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('Expected JSON object body'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch (err: any) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });

    req.on('error', (err: Error) => {
      fail(err);
    });
  });
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
};

export function ss14VitePlugin(): Plugin {
  let cfg = loadConfig();
  let check = validateSS14Root(cfg.ss14Root);
  let repo: SS14Repository | null = check.valid ? new SS14Repository(cfg.ss14Root, cfg.locale, process.cwd()) : null;

  const rebuildRepo = (next: LocalConfig) => {
    cfg = { ss14Root: next.ss14Root.trim().replace(/^["']|["']$/g, ''), locale: next.locale.trim() || 'en-US' };
    check = validateSS14Root(cfg.ss14Root);
    repo = check.valid ? new SS14Repository(cfg.ss14Root, cfg.locale, process.cwd()) : null;
  };

  const createMiddleware = () => async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const pathname = urlObj.pathname;

    if (!pathname.startsWith('/api/')) {
      next();
      return;
    }

    const sendJson = (status: number, body: unknown, cacheControl = 'no-cache') => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', cacheControl);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.end(JSON.stringify(body));
    };

    // Guard all /api/* routes against DNS rebinding
    if (!isAllowedLocalHost(req.headers.host)) {
      sendJson(403, { error: 'Forbidden Host header' });
      return;
    }

    // Also block cross-site browser fetches via Sec-Fetch-Site on all /api/* routes
    const secFetchSite = String(req.headers['sec-fetch-site'] ?? '').toLowerCase();
    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      sendJson(403, { error: 'Cross-site API access denied' });
      return;
    }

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

    if (pathname === '/api/validate') {
      if (req.method !== 'GET') {
        sendJson(405, { error: 'Method not allowed' });
        return;
      }
      const p = urlObj.searchParams.get('path') || '';
      const v = validateSS14Root(p);
      sendJson(200, v);
      return;
    }

    if (pathname === '/api/config' && req.method === 'POST') {
      const csrf = isTrustedMutatingRequest(req.headers, true);
      if (!csrf.ok) {
        sendJson(403, { ok: false, error: csrf.reason || 'Forbidden' });
        return;
      }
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
        const status = err instanceof PayloadTooLargeError ? 413 : 400;
        sendJson(status, { ok: false, error: String(err?.message ?? err) });
      }
      return;
    }

    if (pathname === '/api/index') {
      if (req.method !== 'GET') {
        sendJson(405, { error: 'Method not allowed' });
        return;
      }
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
      if (req.method !== 'POST' && req.method !== 'GET') {
        sendJson(405, { error: 'Method not allowed' });
        return;
      }
      if (req.method === 'POST') {
        const csrf = isTrustedMutatingRequest(req.headers, false);
        if (!csrf.ok) {
          sendJson(403, { error: csrf.reason || 'Forbidden' });
          return;
        }
      }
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
      if (req.method !== 'GET') {
        sendJson(405, { error: 'Method not allowed' });
        return;
      }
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
      if (req.method !== 'GET') {
        sendJson(405, { error: 'Method not allowed' });
        return;
      }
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
      if (req.method !== 'GET') {
        sendJson(405, { error: 'Method not allowed' });
        return;
      }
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
      sendJson(200, meta, 'no-store');
      return;
    }

    if (pathname.startsWith('/api/tex/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(405, { error: 'Method not allowed' });
        return;
      }
      if (!repo) {
        res.statusCode = 412;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.end('Not configured');
        return;
      }
      const rel = pathname.slice('/api/tex/'.length);
      const full = repo.resolveTextureFile(rel);
      if (!full) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.end('Not found');
        return;
      }
      const ext = path.extname(full).toLowerCase();
      const mime = MIME_BY_EXT[ext] ?? 'application/octet-stream';

      const stream = fs.createReadStream(full);
      res.on('close', () => {
        stream.destroy();
      });
      stream.on('open', () => {
        res.statusCode = 200;
        res.setHeader('Content-Type', mime);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (req.method === 'HEAD') {
          stream.destroy();
          res.end();
        } else {
          stream.pipe(res);
        }
      });
      stream.on('error', () => {
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.end('Failed to read texture');
        } else {
          res.destroy();
        }
      });
      return;
    }

    sendJson(404, { error: 'Unknown API endpoint' });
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
