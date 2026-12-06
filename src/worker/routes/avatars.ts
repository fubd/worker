import { Hono } from 'hono';

import { isPublicId } from '../../shared/ids';
import type { AppEnv } from '../types';

export const avatarRoutes = new Hono<AppEnv>().get('/:id', async (c) => {
  const avatarId = c.req.param('id');
  if (!isPublicId(avatarId)) return c.json({ error: '头像不存在，请重新选择' }, 400);

  const object = await c.env.ATTACHMENTS.get(`avatars/${avatarId}`);
  if (!object) return c.json({ error: '头像不存在' }, 404);

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('cdn-cache-control', 'public, max-age=31536000, immutable');
  headers.set('content-disposition', 'inline');
  headers.set('content-length', String(object.size));
  headers.set('etag', object.httpEtag);
  return new Response(object.body, { headers });
});
