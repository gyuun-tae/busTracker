import * as api from './api';
import { backfillMock, runCollector, syncRoute } from './collector';
import { REGIONS } from './config';
import type { Env } from './env';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'content-type, authorization',
};

const json = (data: unknown, status = 200, maxAge = 0) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store', ...CORS },
  });

const notFound = () => json({ error: 'not found' }, 404);

function isAdmin(req: Request, env: Env) {
  if (env.PROVIDER === 'mock' && !env.ADMIN_TOKEN) return true; // local development
  return !!env.ADMIN_TOKEN && req.headers.get('authorization') === `Bearer ${env.ADMIN_TOKEN}`;
}

/** serve the pre-rendered HTML of a dynamic app route (expo static export names them route/[id].html etc.) */
async function appPage(req: Request, env: Env, parts: string[]): Promise<Response> {
  if (!env.ASSETS) return notFound();
  const url = new URL(req.url);
  const looksLikeFile = /\.[a-z0-9]+$/i.test(url.pathname);
  if (looksLikeFile) return env.ASSETS.fetch(req);
  let page = '/index';
  if (parts[0] === 'route' && parts.length === 2) page = '/route/[id]';
  else if (parts[0] === 'route' && parts[2] === 'stats') page = '/route/[id]/stats';
  else if (parts[0] === 'stop' && parts.length === 2) page = '/stop/[id]';
  // the asset server canonicalises "/stop/[id].html" <-> "/stop/[id]" with redirects; follow them internally so
  // the browser keeps its own URL (/stop/<real id>) and never sees a redirect loop
  let target = new URL(page + '.html', url.origin);
  for (let hop = 0; hop < 3; hop++) {
    // no conditional headers: the ETag belongs to the shared template page, not to this URL
    const res = await env.ASSETS.fetch(new Request(target, { method: 'GET', redirect: 'manual' }));
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!loc) {
      const headers = new Headers(res.headers);
      headers.delete('etag');
      headers.set('cache-control', 'no-cache');
      return new Response(res.body, { status: res.status, headers });
    }
    target = new URL(loc, target);
  }
  return notFound();
}

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (parts[0] === 'route' || parts[0] === 'stop') return appPage(req, env, parts);
  if (parts[0] !== 'api') return notFound();
  const [, a, b, c] = parts;

  if (req.method === 'GET') {
    if (a === 'health') return json(await api.health(env));
    if (a === 'regions') return json(await api.regions(env), 200, 60);
    if (a === 'routes' && b && !c) {
      const r = await api.routeDetail(env, b);
      return r ? json(r, 200, 300) : notFound();
    }
    if (a === 'routes' && b && c === 'live') {
      const r = await api.routeLive(env, b, url.searchParams.has('refresh'));
      return r ? json(r) : notFound();
    }
    if (a === 'routes' && b && c === 'stats') {
      const r = await api.routeStats(env, b);
      return r ? json(r, 200, 60) : notFound();
    }
    if (a === 'stops' && b === 'search') return json(await api.searchStops(env, url.searchParams.get('q') ?? ''));
    if (a === 'stops' && b && c === 'arrivals') {
      const r = await api.stopArrivals(env, b, url.searchParams.has('refresh'));
      return r ? json(r) : notFound();
    }
    return notFound();
  }

  // --- admin: add/remove routes, run the collector on demand ---
  if (a === 'admin') {
    if (!isAdmin(req, env)) return json({ error: 'unauthorized' }, 401);
    if (req.method === 'POST' && b === 'routes') {
      const body = (await req.json().catch(() => ({}))) as { regionId?: string; routeNo?: string };
      const region = REGIONS.find((r) => r.id === (body.regionId ?? REGIONS[0].id));
      if (!region || !body.routeNo) return json({ error: 'regionId and routeNo required' }, 400);
      return json(await syncRoute(env, region, String(body.routeNo)));
    }
    if (req.method === 'DELETE' && b === 'routes' && c) {
      await env.DB.prepare('UPDATE routes SET active = 0 WHERE id = ?').bind(c).run();
      return json({ ok: true });
    }
    if (req.method === 'POST' && b === 'collect') return json(await runCollector(env));
    if (req.method === 'POST' && b === 'backfill') return json(await backfillMock(env, Math.min(24 * 14, Number(url.searchParams.get('hours') ?? 72))));
  }
  return notFound();
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await handle(req, env);
    } catch (e) {
      console.error(e);
      return json({ error: (e as Error).message }, 500);
    }
  },
  async scheduled(ctrl: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      runCollector(env, ctrl.scheduledTime).then((r) => {
        if (r.errors.length) console.warn('collector errors', r.errors);
      }),
    );
  },
} satisfies ExportedHandler<Env>;
