import { Hono } from 'hono';

import { clearSessionCookie, invalidateCurrentSession, readSessionUser } from '../../auth/session';
import type { AppEnv } from '../../types';

export const sessionRoutes = new Hono<AppEnv>();

sessionRoutes.get('/me', async (c) => {
  const user = await readSessionUser(c);
  if (!user) {
    clearSessionCookie(c);
    return c.json({ error: '请先登录' }, 401);
  }
  return c.json({ user });
});

sessionRoutes.post('/logout', async (c) => {
  await invalidateCurrentSession(c);
  return c.json({ ok: true });
});
