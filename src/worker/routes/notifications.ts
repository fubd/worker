import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';

import { isPublicId } from '../../shared/ids';
import { requireAuth } from '../auth/session';
import * as notifications from '../db/notifications';
import type { AppEnv } from '../types';

export const notificationRoutes = new Hono<AppEnv>()
  .use('*', requireAuth)
  .get('/', async (c) => {
    const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 20) || 20, 1), 100);
    const offset = Math.max(Number(c.req.query('cursor') ?? 0) || 0, 0);
    const unreadOnly = c.req.query('unread') === '1';
    const result = await wrapTime(
      c,
      'db',
      notifications.listNotifications(c.get('db'), c.get('user').id, {
        limit,
        offset,
        unreadOnly,
      }),
    );
    return c.json(result);
  })
  .get('/unread-count', async (c) => {
    const unreadCount = await wrapTime(
      c,
      'db',
      notifications.getUnreadNotificationCount(c.get('db'), c.get('user').id),
    );
    return c.json({ unreadCount });
  })
  .post('/read-all', async (c) => {
    const updatedCount = await wrapTime(
      c,
      'db',
      notifications.markAllNotificationsRead(c.get('db'), c.get('user').id),
    );
    return c.json({ ok: true, updatedCount });
  })
  .patch('/:id/read', async (c) => {
    const id = c.req.param('id');
    if (!isPublicId(id)) return c.json({ error: '通知 ID 非法' }, 400);
    const updated = await wrapTime(
      c,
      'db',
      notifications.markNotificationRead(c.get('db'), c.get('user').id, id),
    );
    if (!updated) return c.json({ error: '通知不存在' }, 404);
    return c.json({ ok: true, id });
  });
