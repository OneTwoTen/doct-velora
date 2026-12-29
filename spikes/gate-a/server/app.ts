import { Elysia, t } from 'elysia';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve, extname, normalize } from 'node:path';
import { createItemsService, type ItemsService } from './services/items.ts';
import { ROUTE_TABLE, structuredNotFound } from './routes.ts';
import { renderSsrDocument } from './ssr/render.tsx';
import { createWsRegistry } from './realtime/ws.ts';
import { createSseRegistry } from './realtime/sse.ts';

const DIST_CLIENT = resolve(import.meta.dirname, '..', 'dist', 'client');
const MIME: Record<string, string> = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

interface ManifestEntry {
  file: string;
  src?: string;
  isEntry?: boolean;
  css?: string[];
}

async function readManifest(): Promise<Record<string, ManifestEntry> | null> {
  try {
    return JSON.parse(await readFile(join(DIST_CLIENT, '.vite', 'manifest.json'), 'utf8'));
  } catch {
    return null;
  }
}

function findManifestEntry(manifest: Record<string, ManifestEntry> | null, srcSuffix: string): ManifestEntry | undefined {
  if (!manifest) return undefined;
  return Object.values(manifest).find((e) => e.isEntry && e.src?.endsWith(srcSuffix));
}

async function renderCsrShell(): Promise<Response> {
  const manifest = await readManifest();
  const entry = findManifestEntry(manifest, 'entry-csr.tsx');
  const scriptSrc = entry ? `/${entry.file}` : '/assets/entry-csr.js';
  const css = (entry?.css ?? []).map((f) => `<link rel="stylesheet" href="/${f}">`).join('\n');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gate A CSR</title>${css}</head><body><div id="root"></div><script type="module" src="${scriptSrc}"></script></body></html>`;
  return new Response(html, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export interface CreateAppOptions {
  /** Inject an isolated fixture service (default: fresh per-instance service). */
  items?: ItemsService;
  /** Optional server-only secret read once from Bun's .env preload (never sent to client). */
  serverSecret?: string | undefined;
  /** Simulate a pre-flight upstream error for /ssr?fail=500 (test hook). */
  simulateSsrError?: boolean;
}

/**
 * Elysia 1.4.34 app factory — single source of truth for @elysiajs/eden 1.4.9
 * `typeof app` inference. Thin boundary: native Elysia/Bun escape hatch remains
 * available via the returned instance; no transport abstraction or adapter.
 */
export function createApp(options: CreateAppOptions = {}) {
  const items = options.items ?? createItemsService();
  const serverSecret = options.serverSecret;
  // Referenced solely on the server to prove the sentinel stays out of client bundles/HTML.
  void serverSecret;
  const wsRegistry = createWsRegistry();
  const sseRegistry = createSseRegistry();

  const instance = new Elysia()
    .get('/api/health', () => ({ status: 'ok' as const }), {
      detail: { summary: 'Health probe', tags: ['api'] },
    })
    .get('/api/items', () => ({ items: items.list() }), {
      detail: { summary: 'Deterministic API Item fixture', tags: ['api'] },
    })
    .get(
      '/api/items/:id',
      ({ params, status }) => {
        const id = Number(params.id);
        if (!Number.isInteger(id)) return status(400, structuredNotFound(`Invalid item id: ${params.id}`, 'INVALID_ID'));
        const item = items.findById(id);
        if (!item) return status(404, structuredNotFound(`Item ${id} not found`, 'ITEM_NOT_FOUND'));
        return { item };
      },
      {
        params: t.Object({ id: t.String() }),
        detail: { summary: 'Single API Item lookup', tags: ['api'] },
      },
    )
    .get('/csr', () => renderCsrShell())
    .get('/assets/*', async ({ params, status }) => {
      const rel = normalize(params['*']).replace(/^(\.\.[/\\])+/, '');
      const assetRoot = resolve(DIST_CLIENT, 'assets');
      const full = resolve(assetRoot, rel);
      if (!full.startsWith(assetRoot + '/') || !existsSync(full)) {
        return status(404, structuredNotFound('Asset not found', 'ASSET_NOT_FOUND', `/assets/${rel}`));
      }
      const data = await readFile(full);
      return new Response(data, {
        status: 200,
        headers: { 'content-type': MIME[extname(full)] ?? 'application/octet-stream', 'cache-control': 'public, max-age=60' },
      });
    })
    .get('/ssr', async ({ query }) => {
      const manifest = await readManifest();
      const hydrateEntry = findManifestEntry(manifest, 'entry-ssr-hydrate.tsx');
      const hydrateScriptSrc = hydrateEntry ? `/${hydrateEntry.file}` : '/assets/entry-ssr-hydrate.js';

      // Pre-flight status decision via app.handle(Request) on /api/items,
      // locking 4xx/5xx BEFORE renderToReadableStream opens (ADR-04 R4).
      let preflight: Response;
      try {
        if (options.simulateSsrError || query.fail === '500') throw new Error('Simulated upstream failure');
        preflight = await instance.handle(new Request('http://localhost/api/items'));
        if (!preflight.ok) {
          return renderSsrDocument({
            items: [], hydrateScriptSrc, status: preflight.status, statusText: 'Bad Gateway',
          });
        }
      } catch {
        return renderSsrDocument({
          items: [], hydrateScriptSrc, status: 500, statusText: 'Internal Server Error',
        });
      }

      const payload = await preflight.json() as { items: ReturnType<ItemsService['list']> };
      let selected = payload.items;
      if (query.item === 'missing') {
        return renderSsrDocument({
          items: [], hydrateScriptSrc, status: 404, statusText: 'Not Found',
        });
      }
      if (typeof query.item === 'string') {
        const one = items.findById(Number(query.item));
        if (!one) {
          return renderSsrDocument({
            items: [], hydrateScriptSrc, status: 404, statusText: 'Not Found',
          });
        }
        selected = [one];
      }

      return renderSsrDocument({
        items: selected, hydrateScriptSrc, status: 200, statusText: 'OK',
      });
    })
    .onError(({ code, error, request, status }) => {
      if (code === 'NOT_FOUND') {
        return status(404, structuredNotFound(`No route for ${new URL(request.url).pathname}`, 'ROUTE_NOT_FOUND'));
      }
      if (code === 'VALIDATION') {
        return status(400, structuredNotFound('Validation failed', 'VALIDATION_ERROR'));
      }
      // Defined 5xx response with no stack trace or env values (Principle VI).
      void error;
      return status(500, structuredNotFound('Internal server error', 'INTERNAL_ERROR'));
    })
    .get('/api/realtime/stats', () => ({
      ws: {
        active: wsRegistry.active,
        dropped: wsRegistry.dropped,
        backpressured: wsRegistry.backpressured,
        rejected: wsRegistry.rejected,
        maxPayloadBytes: wsRegistry.maxPayloadBytes,
        backpressureLimitBytes: wsRegistry.backpressureLimitBytes,
        scope: wsRegistry.scope,
      },
      sse: {
        active: sseRegistry.active,
        aborted: sseRegistry.aborted,
        closed: sseRegistry.closed,
        cleanupCount: sseRegistry.cleanupCount,
        scope: sseRegistry.scope,
      },
    }));

  wsRegistry.mount(instance);
  sseRegistry.mount(instance);
  instance.get('/', () => ({ routes: ROUTE_TABLE }));

  return Object.assign(instance, { wsRegistry, sseRegistry });
}

export type App = ReturnType<typeof createApp>;

/** Default app instance used by the server entry and Eden type inference. */
export const app = createApp();
