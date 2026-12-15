import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';

import { isPublicId } from '../../shared/ids';
import type { NotificationTypeFilter } from '../../shared/types';
import { requireAuth } from '../auth/session';
import { apiWriteRateLimit } from '../rate-limit';
import {
  getNotificationPreferences,
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateNotificationPreferences,
} from '../db/notifications';
import type { AppEnv } from '../types';
import { firstIssue, notificationPreferencesBody } from '../validation';

function parseTypeFilter(value: string | undefined): NotificationTypeFilter {
  if (value === 'membership' || value === 'comments' || value === 'mentions') return value;
  return 'all';
}

export const notificationRoutes = new Hono<AppEnv>()
  .use('*', requireAuth)
  .use('*', apiWriteRateLimit)
  .get('/', async (c) => {
    const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 20) || 20, 1), 100);
    const offset = Math.max(Number(c.req.query('offset') ?? 0) || 0, 0);
    const unreadOnly = c.req.query('unread') === '1';
    const type = parseTypeFilter(c.req.query('type'));
    const result = await wrapTime(
      c,
      'db',
      listNotifications(c.get('db'), c.get('user').id, {
        limit,
        offset,
        unreadOnly,
        type,
      }),
    );
    return c.json(result);
  })
  .get('/preferences', async (c) => {
    const preferences = await wrapTime(
      c,
      'db',
      getNotificationPreferences(c.get('db'), c.get('user').id),
    );
    return c.json(preferences);
  })
  .patch('/preferences', async (c) => {
    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    const parsed = notificationPreferencesBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);
    const preferences = await wrapTime(
      c,
      'db',
      updateNotificationPreferences(c.get('db'), c.get('user').id, parsed.data),
    );
    return c.json(preferences);
  })
  .get('/unread-count', async (c) => {
    const unreadCount = await wrapTime(
      c,
      'db',
      getUnreadNotificationCount(c.get('db'), c.get('user').id),
    );
    return c.json({ unreadCount });
  })
  .post('/read-all', async (c) => {
    const updatedCount = await wrapTime(
      c,
      'db',
      markAllNotificationsRead(c.get('db'), c.get('user').id),
    );
    return c.json({ ok: true, updatedCount });
  })
  .patch('/:id/read', async (c) => {
    const id = c.req.param('id');
    if (!isPublicId(id)) return c.json({ error: '通知不存在或已被删除' }, 400);
    const updated = await wrapTime(
      c,
      'db',
      markNotificationRead(c.get('db'), c.get('user').id, id),
    );
    if (!updated) return c.json({ error: '通知不存在' }, 404);
    return c.json({ ok: true, id });
  });
