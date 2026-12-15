import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import { authorizeDocument } from '../../authz/documents';
import { setDocumentSharing } from '../../db/documents/sharing';
import { parsePublicId } from '../../../shared/ids';

import type { AppEnv } from '../../types';

export const shareRoutes = new Hono<AppEnv>().patch('/:id/share', async (c) => {
  const id = parsePublicId(c.req.param('id'));
  if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
  const access = await authorizeDocument(c, id, 'owner');
  if (access instanceof Response) return access;

  const body = (await c.req.json().catch(() => null)) as { shared?: unknown } | null;
  if (!body || typeof body.shared !== 'boolean') {
    return c.json({ error: '分享设置无效，请刷新后重试' }, 400);
  }

  const document = await wrapTime(
    c,
    'db',
    setDocumentSharing(c.get('db'), access.ownerId, id, body.shared),
  );
  if (!document) return c.json({ error: '文档不存在' }, 404);
  return c.json(document);
});
