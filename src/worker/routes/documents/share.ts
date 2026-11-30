import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import * as repo from '../../db/documents';

import type { AppEnv } from '../../types';

import { parsePublicId } from './helpers';

export const shareRoutes = new Hono<AppEnv>();

shareRoutes.patch('/:id/share', async (c) => {
  const id = parsePublicId(c.req.param('id'));
  if (!id) return c.json({ error: 'id 非法' }, 400);

  const body = (await c.req.json().catch(() => null)) as { shared?: unknown } | null;
  if (!body || typeof body.shared !== 'boolean') {
    return c.json({ error: 'shared 必须是布尔值' }, 400);
  }

  const document = await wrapTime(
    c,
    'db',
    repo.setDocumentSharing(c.env.DB, c.get('user').id, id, body.shared),
  );
  if (!document) return c.json({ error: '文档不存在' }, 404);
  return c.json(document);
});
