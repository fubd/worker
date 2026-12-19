import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { timing, wrapTime } from 'hono/timing';

import { hasSessionCookie, isSiteHost, resolveSiteRoute } from './site';
import { D1_BOOKMARK_HEADER } from '../shared/d1-bookmark';
import { accountRoutes } from './routes/account';
import { attachmentRoutes } from './routes/attachments';
import { authRoutes } from './routes/auth';
import { avatarRoutes } from './routes/avatars';
import { collaborationRoutes } from './routes/collaboration';
import { documentRoutes } from './routes/documents';
import { folderRoutes } from './routes/folders';
import { notificationRoutes } from './routes/notifications';
import { preferredIpRoutes } from './routes/preferred-ip';
import { shareRoutes } from './routes/shares';
import { userRoutes } from './routes/users';
import { workspaceRoutes } from './routes/workspace';
import { resolveHome } from './home';
import { d1Session } from './db/session';
import { queue } from './queues/consumer';
import { evaluatePreferredIps } from './preferred-ip';
import { resolvePreferredSiteHost } from './preferred-ip-config';
import type { AppEnv, Env } from './types';

export { CollaborationRoom } from './collaboration/room';
export { queue };

/**
 * 站点 HTML 与静态资源由 Cloudflare Workers Assets 托管（deephos.com）；
 * 同一个 Worker 处理 /api/*，不再需要外部反代。
 */
const jsonBodyLimit = bodyLimit({
  maxSize: 8 * 1024 * 1024,
  onError: (c) => c.json({ error: '上传的内容过大' }, 413),
});

const app = new Hono<AppEnv>()
  .use('*', timing({ totalDescription: 'worker', crossOrigin: '*' }))
  .use('/api/*', secureHeaders())
  .use(
    '/api/*',
    cors({
      allowHeaders: ['Content-Type', D1_BOOKMARK_HEADER],
      exposeHeaders: ['Server-Timing', D1_BOOKMARK_HEADER],
    }),
  )
  .use('/api/*', d1Session)
  .use('/api/*', async (c, next) => {
    if ((c.req.header('content-type') ?? '').includes('multipart/form-data')) return next();
    return jsonBodyLimit(c, next);
  })
  .use('/api/*', async (c, next) => {
    await next();
    if (c.req.path.startsWith('/api/avatars/') || c.req.path === '/api/preferred-ip/config') {
      return;
    }
    c.header('Cache-Control', 'no-store, max-age=0');
    c.header('CDN-Cache-Control', 'no-store');
  })
  .get('/api/health', (c) =>
    c.json({
      ok: true,
      runtime: 'cloudflare-workers',
      environment: c.env.ENVIRONMENT ?? (c.req.header('cf-ray') ? 'production' : 'local'),
      time: new Date().toISOString(),
    }),
  )
  .get('/api/health/db', async (c) => {
    const result = await wrapTime(
      c,
      'db',
      c.get('db').prepare('SELECT 1 AS ok').first<{ ok: number }>(),
    );
    return c.json({ ok: result?.ok === 1 });
  })
  .route('/api/collaboration', collaborationRoutes)
  .route('/api/account', accountRoutes)
  .route('/api/auth', authRoutes)
  .route('/api/avatars', avatarRoutes)
  .route('/api/documents', attachmentRoutes)
  .route('/api/documents', documentRoutes)
  .route('/api/folders', folderRoutes)
  .route('/api/notifications', notificationRoutes)
  .route('/api/preferred-ip', preferredIpRoutes)
  .route('/api/shares', shareRoutes)
  .route('/api/users', userRoutes)
  .route('/api/workspace', workspaceRoutes)
  .get('/home', resolveHome)
  .get('/', (c) => c.redirect('https://deephos.com/', 301));

/** 统一错误处理：细节只进日志，响应里不暴露内部信息 */
app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return err.getResponse();
  }

  const rayId = c.req.header('cf-ray') ?? 'local';
  console.error(`[worker] unhandled error (ray=${rayId}):`, err);

  return c.json({ error: '雨燕暂时不可用，请稍后重试', traceId: rayId }, 500);
});

app.notFound((c) => c.json({ error: '页面不存在' }, 404));

function assetRequest(request: Request, pathname: string): Request {
  const url = new URL(request.url);
  url.pathname = pathname;
  return new Request(url.toString(), request);
}

function internalAssetPath(file: string): string {
  // html_handling 为 none 时，/docs.html 可作为原始静态文件读取，不触发平台重定向。
  return `/${file}`;
}

async function siteResponse(env: Env, request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (!isSiteHost(url.hostname)) return null;

  // 主站 SPA 页面在 Worker 入口直接根据优选配置 302 到主站优选子域，
  // 不必先给浏览器发完整页面、等 JS 加载后再由前端二次跳转。
  if (
    url.hostname === 'deephos.com' &&
    request.method === 'GET' &&
    (url.pathname === '/login' ||
      url.pathname === '/account' ||
      url.pathname === '/trash' ||
      url.pathname === '/docs' ||
      url.pathname.startsWith('/docs/') ||
      url.pathname.startsWith('/share/'))
  ) {
    const targetHost = await resolvePreferredSiteHost(env);
    if (targetHost && targetHost !== url.hostname) {
      const target = new URL(request.url);
      target.hostname = targetHost;
      return Response.redirect(target.toString(), 302);
    }
  }

  const route = resolveSiteRoute(request.method, url.pathname);
  if (route.kind === 'api') return null;
  if (route.kind === 'redirect') {
    return Response.redirect(new URL(route.location, url), 307);
  }
  if (route.kind === 'home') {
    const responseHeaders = new Headers();
    const homeCtx = {
      env,
      req: {
        header: (name: string) => request.headers.get(name) ?? undefined,
        raw: request,
        url: request.url,
      },
      body: (body: string, status?: number, headers?: Record<string, string>) => {
        responseHeaders.set('content-type', 'text/html; charset=utf-8');
        for (const [key, value] of Object.entries(headers ?? {})) responseHeaders.set(key, value);
        return new Response(body, { status: status ?? 200, headers: responseHeaders });
      },
      header: (name: string, value?: string, options?: { append?: boolean }) => {
        if (value !== undefined) {
          if (options?.append) responseHeaders.append(name, value);
          else responseHeaders.set(name, value);
        }
        return responseHeaders.get(name);
      },
    };
    const response = await resolveHome(homeCtx as unknown as Parameters<typeof resolveHome>[0]);
    for (const cookie of responseHeaders.getSetCookie())
      response.headers.append('set-cookie', cookie);
    return response;
  }
  if (route.kind === 'asset') {
    const response = await env.ASSETS.fetch(request);
    if (url.pathname.startsWith('/static/')) {
      const headers = new Headers(response.headers);
      headers.set('cache-control', 'public, max-age=31536000, immutable');
      headers.set('cdn-cache-control', 'public, max-age=31536000, immutable');
      headers.set('x-content-type-options', 'nosniff');
      return new Response(request.method === 'HEAD' ? null : response.body, {
        status: response.status,
        headers,
      });
    }
    return response;
  }
  const response = await env.ASSETS.fetch(assetRequest(request, internalAssetPath(route.file)));
  const headers = new Headers(response.headers);
  headers.set('cache-control', 'public, max-age=0, must-revalidate');
  headers.set('cdn-cache-control', 'public, s-maxage=60, stale-while-revalidate=300');
  headers.set('x-content-type-options', 'nosniff');
  if (url.pathname.startsWith('/share/')) headers.set('x-robots-tag', 'noindex, nofollow');
  if (route.file !== 'visitor.html') {
    headers.set('vary', 'Cookie');
    if (hasSessionCookie(request.headers.get('cookie'))) {
      headers.set('cdn-cache-control', 'no-store, max-age=0');
    }
  }
  return new Response(request.method === 'HEAD' ? null : response.body, {
    status: response.status,
    headers,
  });
}

const appRoutes = app.fetch.bind(app);

export default {
  fetch: async (request: Request, env: Env, ctx: ExecutionContext) => {
    const site = await siteResponse(env, request);
    if (site) return site;
    return appRoutes(request, env, ctx);
  },
  queue,
  scheduled: async (_controller: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(evaluatePreferredIps(env));
  },
};
