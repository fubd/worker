import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { timing, wrapTime } from 'hono/timing';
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
import type { AppEnv, Env } from './types';

export { CollaborationRoom } from './collaboration/room';
export { queue };

/**
 * 站点 HTML 与静态资源已由 Vercel 托管（deephos.com）；
 * Worker 只保留 api.deephos.com 上的 API，Vercel 通过 /api/* 反代过来。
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
    if (c.req.path.startsWith('/api/avatars/')) return;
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

export default {
  fetch: app.fetch,
  queue,
  scheduled: async (_controller: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(evaluatePreferredIps(env));
  },
};
