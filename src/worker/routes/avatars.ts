import { Hono } from 'hono';

import { avatarObjectKey } from '../avatar';
import { DEFAULT_AVATAR_VARIANT_SIZE, parseAvatarVariantSize } from '../../shared/avatar';
import { isPublicId } from '../../shared/ids';
import { clientIpFromHeaders } from '../client-ip';
import { governR2 } from '../governance/r2';
import type { AppEnv } from '../types';

export const avatarRoutes = new Hono<AppEnv>().get('/:id', async (c) => {
  const avatarId = c.req.param('id');
  if (!isPublicId(avatarId)) return c.json({ error: '头像不存在，请重新选择' }, 400);
  const size = parseAvatarVariantSize(c.req.query('size') ?? null);
  if (size === null) return c.json({ error: '头像尺寸不受支持' }, 400);

  const attachments = governR2(c.env.ATTACHMENTS, `ip:${clientIpFromHeaders(c.req.raw.headers)}`);
  let object = await attachments.get(avatarObjectKey(avatarId, size));
  if (!object && size !== 256) {
    object = await attachments.get(avatarObjectKey(avatarId, DEFAULT_AVATAR_VARIANT_SIZE));
  }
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
