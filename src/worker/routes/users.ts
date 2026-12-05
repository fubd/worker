import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';

import { normalizeUsername, validateUsername } from '../auth/password';
import { requireAuth } from '../auth/session';
import { lookupPublicUserByUsername } from '../db/users';
import { userLookupRateLimit } from '../rate-limit';
import type { AppEnv } from '../types';

export const userRoutes = new Hono<AppEnv>()
  .use('*', requireAuth)
  .use('*', userLookupRateLimit)
  .get('/lookup', async (c) => {
    const username = normalizeUsername(c.req.query('username') ?? '');
    const error = validateUsername(username);
    if (error) return c.json({ error }, 400);

    const user = await wrapTime(c, 'db', lookupPublicUserByUsername(c.get('db'), username));
    return c.json({ user });
  });
