import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import {
  authorizeDocument,
  clearDocumentAccessCache,
  withDocumentAccess,
} from '../../authz/documents';
import {
  notifyCollaborationAccessChanged,
  notifyCollaborationDocumentReset,
} from '../../collaboration/notify';
import { moveDocument, setDocumentFavorite } from '../../db/documents/mutations';
import { reorderDocument } from '../../db/documents/ordering';
import { getDocument } from '../../db/documents/queries';
import { setDocumentPinned } from '../../db/documents/sharing';
import { updateDocument, type UpdateDocumentInput } from '../../db/documents/update';

import type { AppEnv } from '../../types';

import {
  firstIssue,
  moveDocumentBody,
  reorderDocumentBody,
  updateDocumentBody,
} from '../../validation';
import { parsePublicId } from '../../../shared/ids';

export const updateRoutes = new Hono<AppEnv>()
  .patch('/:id', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'editor');
    if (access instanceof Response) return access;

    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    if (!rawBody) return c.json({ error: '提交的数据格式不正确，请刷新页面后重试' }, 400);
    const parsed = updateDocumentBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);
    const { version, title, content, contentHtml, contentText, collaboration } = parsed.data;
    if (
      collaboration &&
      (content !== undefined || contentHtml !== undefined || contentText !== undefined)
    ) {
      return c.json({ error: '当前保存方式只能更新标题，请刷新页面后重试' }, 400);
    }
    const contentFieldCount = [content, contentHtml, contentText].filter(
      (value) => value !== undefined,
    ).length;
    if (contentFieldCount > 0 && contentFieldCount < 3) {
      return c.json({ error: '正文保存参数不完整，请刷新页面后重试' }, 400);
    }

    const input: UpdateDocumentInput = {
      skipVersionCheck: collaboration === true,
    };
    if (title !== undefined) input.title = title;
    if (content !== undefined) input.content = content;
    if (contentHtml !== undefined) input.contentHtml = contentHtml;
    if (contentText !== undefined) input.contentText = contentText;

    const result = await wrapTime(
      c,
      'db',
      updateDocument(c.get('db'), access.ownerId, id, version, input),
    );
    if (result.kind === 'not_found') return c.json({ error: '文档不存在' }, 404);
    if (result.kind === 'conflict') {
      return c.json(
        {
          error: '文档已在其他页面更新，请重新加载后再保存',
          currentVersion: result.currentVersion,
        },
        409,
      );
    }
    if (content !== undefined || contentHtml !== undefined || contentText !== undefined) {
      c.executionCtx.waitUntil(notifyCollaborationDocumentReset(c.env, [id]));
    }
    return c.json(withDocumentAccess(result.document, access));
  })
  .patch('/:id/move', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    if (!rawBody || typeof rawBody !== 'object' || !Object.hasOwn(rawBody, 'parentId')) {
      return c.json({ error: '请选择文档要移动到的位置' }, 400);
    }
    const parsed = moveDocumentBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);
    const { parentId } = parsed.data;
    if (parentId !== null) {
      const parent = await wrapTime(c, 'db', getDocument(c.get('db'), access.ownerId, parentId));
      if (!parent) return c.json({ error: '父文档不存在' }, 404);
    }

    const document = await wrapTime(
      c,
      'db',
      moveDocument(c.get('db'), access.ownerId, id, parentId),
    );
    if (!document) return c.json({ error: '文档不存在或不能移动到自身或子文档中' }, 409);
    clearDocumentAccessCache();
    c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, [id]));
    return c.json(document);
  })
  .patch('/:id/order', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    if (!rawBody) return c.json({ error: '提交的数据格式不正确，请刷新页面后重试' }, 400);
    const parsed = reorderDocumentBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);

    const result = await wrapTime(
      c,
      'db',
      reorderDocument(c.get('db'), access.ownerId, id, parsed.data.targetId, parsed.data.placement),
    );
    if (!result) {
      return c.json({ error: '文档不存在，或不能移动到自身或子文档中' }, 409);
    }
    if (result.locationChanged) {
      c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, [id]));
    }
    return c.json({
      ...result.document,
      ...(result.sortOrderUpdates ? { sortOrderUpdates: result.sortOrderUpdates } : {}),
    });
  })
  .patch('/:id/favorite', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const body = (await c.req.json().catch(() => null)) as { favorite?: unknown } | null;
    if (!body || typeof body.favorite !== 'boolean') {
      return c.json({ error: '收藏设置无效，请刷新后重试' }, 400);
    }

    const document = await wrapTime(
      c,
      'db',
      setDocumentFavorite(c.get('db'), access.ownerId, id, body.favorite),
    );
    if (!document) return c.json({ error: '文档不存在' }, 404);
    return c.json(document);
  })
  .patch('/:id/pin', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const body = (await c.req.json().catch(() => null)) as { pinned?: unknown } | null;
    if (!body || typeof body.pinned !== 'boolean') {
      return c.json({ error: '置顶设置无效，请刷新后重试' }, 400);
    }

    const document = await wrapTime(
      c,
      'db',
      setDocumentPinned(c.get('db'), access.ownerId, id, body.pinned),
    );
    if (!document) return c.json({ error: '文档不存在' }, 404);
    return c.json(document);
  });
