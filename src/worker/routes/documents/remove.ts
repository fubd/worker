import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import { authorizeDocument, clearDocumentAccessCache } from '../../authz/documents';
import { notifyCollaborationAccessChanged } from '../../collaboration/notify';
import {
  deleteDocument,
  permanentlyDeleteDocument,
  restoreDocumentWithIds,
} from '../../db/documents/lifecycle';
import { enqueueOrRun } from '../../queues/dispatch';
import { parsePublicId } from '../../../shared/ids';

import type { AppEnv } from '../../types';

export const removeRoutes = new Hono<AppEnv>()
  .delete('/:id', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const deletedIds = await wrapTime(c, 'db', deleteDocument(c.get('db'), access.ownerId, id));
    if (!deletedIds) return c.json({ error: '文档不存在' }, 404);
    clearDocumentAccessCache();
    c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, deletedIds));
    return c.json({ ok: true, id, deletedIds });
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
    clearDocumentAccessCache();

    if (result.objectKeys.length > 0) {
      c.executionCtx.waitUntil(
        enqueueOrRun(c.env, {
          kind: 'cleanup.attachments',
          objectKeys: result.objectKeys,
        }),
      );
    }

    return c.json({
      ok: true,
      id,
      deletedAttachmentCount: result.deletedAttachmentCount,
      deletedIds: result.deletedIds,
    });
  })
  .post('/:id/restore', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner', { includeDeleted: true });
    if (access instanceof Response) return access;

    const restored = await wrapTime(
      c,
      'db',
      restoreDocumentWithIds(c.get('db'), access.ownerId, id),
    );
    if (!restored) return c.json({ error: '回收站中没有这篇文档' }, 404);
    clearDocumentAccessCache();
    return c.json({ ...restored.document, restoredIds: restored.restoredIds });
  });
