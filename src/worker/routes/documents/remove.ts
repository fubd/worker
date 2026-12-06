import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import { authorizeDocument } from '../../authz/documents';
import { notifyCollaborationAccessChanged } from '../../collaboration/notify';
import * as repo from '../../db/documents';

import type { AppEnv } from '../../types';

import { parsePublicId } from './helpers';

export const removeRoutes = new Hono<AppEnv>()
  .delete('/:id', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const ok = await wrapTime(c, 'db', repo.deleteDocument(c.get('db'), access.ownerId, id));
    if (!ok) return c.json({ error: '文档不存在' }, 404);
    c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, [id]));
    return c.json({ ok: true, id });
  })
  .delete('/:id/permanent', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner', { includeDeleted: true });
    if (access instanceof Response) return access;

    const result = await wrapTime(
      c,
      'db',
      repo.permanentlyDeleteDocument(c.get('db'), access.ownerId, id),
    );
    if (!result) return c.json({ error: '回收站中没有这篇文档' }, 404);

    if (result.objectKeys.length > 0) {
      await c.env.ATTACHMENTS.delete(result.objectKeys).catch((error: unknown) => {
        console.error(`[documents] failed to delete attachments for ${id}`, error);
      });
    }

    return c.json({
      ok: true,
      id,
      deletedAttachmentCount: result.deletedAttachmentCount,
    });
  })
  .post('/:id/restore', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner', { includeDeleted: true });
    if (access instanceof Response) return access;

    const document = await wrapTime(c, 'db', repo.restoreDocument(c.get('db'), access.ownerId, id));
    if (!document) return c.json({ error: '回收站中没有这篇文档' }, 404);
    return c.json(document);
  });
