import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import { authorizeDocument } from '../../authz/documents';
import { notifyCollaborationAccessChanged } from '../../collaboration/notify';
import {
  deleteDocument,
  permanentlyDeleteDocument,
  restoreDocument,
} from '../../db/documents/lifecycle';
import { enqueueOrRun } from '../../queues/dispatch';

import type { AppEnv } from '../../types';

import { parsePublicId } from './helpers';

export const removeRoutes = new Hono<AppEnv>()
  .delete('/:id', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const ok = await wrapTime(c, 'db', deleteDocument(c.get('db'), access.ownerId, id));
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
      permanentlyDeleteDocument(c.get('db'), access.ownerId, id),
    );
    if (!result) return c.json({ error: '回收站中没有这篇文档' }, 404);

    if (result.objectKeys.length > 0) {
      c.executionCtx.waitUntil(
        enqueueOrRun(
          c.env,
          {
            kind: 'cleanup.attachments',
            objectKeys: result.objectKeys,
          },
          async (job) => {
            if (job.kind !== 'cleanup.attachments') return;
            for (let offset = 0; offset < job.objectKeys.length; offset += 500) {
              await c.env.ATTACHMENTS.delete(job.objectKeys.slice(offset, offset + 500));
            }
          },
        ),
      );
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

    const document = await wrapTime(c, 'db', restoreDocument(c.get('db'), access.ownerId, id));
    if (!document) return c.json({ error: '回收站中没有这篇文档' }, 404);
    return c.json(document);
  });
