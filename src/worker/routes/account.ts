import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';

import { requireAuth } from '../auth/session';
import { getAccountUsage } from '../db/account';
import { updateUserDisplayName } from '../db/auth';
import { apiWriteRateLimit } from '../rate-limit';
import type { AppEnv } from '../types';
import { accountProfileBody, firstIssue } from '../validation';

export const accountRoutes = new Hono<AppEnv>()
  .use('*', requireAuth)
  .use('*', apiWriteRateLimit)
  .get('/', async (c) => {
    const user = c.get('user');
    const usage = await wrapTime(c, 'db', getAccountUsage(c.env.DB, user.id));
    return c.json({ user, usage });
  })
  .patch('/', async (c) => {
    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    if (!rawBody) return c.json({ error: '请求体必须是合法 JSON' }, 400);
    const parsed = accountProfileBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);

    const user = await wrapTime(
      c,
      'db',
      updateUserDisplayName(c.env.DB, c.get('user').id, parsed.data.displayName),
    );
    if (!user) return c.json({ error: '账号不存在' }, 404);
    return c.json({ user });
  });
