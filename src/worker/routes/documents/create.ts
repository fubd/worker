import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import { authorizeDocument } from '../../authz/documents';
import { authorizeFolder } from '../../authz/folders';
import { notifyCollaborationAccessChanged } from '../../collaboration/notify';
import { batchUpdateDocuments, moveDocumentsToFolder } from '../../db/documents/batch';
import {
  createDocument,
  createImportedDocument,
  duplicateDocument,
} from '../../db/documents/create';
import { getDocument, markDocumentViewed } from '../../db/documents/queries';
import { folderExists } from '../../db/folders';
import { enqueueOrRun } from '../../queues/dispatch';

import { checkDocumentQuota } from '../../quota';
import { documentCreateRateLimit } from '../../rate-limit';
import {
  batchDocumentBody,
  createDocumentBody,
  firstIssue,
  importDocumentBody,
  MAX_BATCH_DOCUMENTS,
} from '../../validation';
import type { PublicId } from '../../../shared/ids';

import type { AppEnv } from '../../types';

import { parsePublicId } from './helpers';

export const createRoutes = new Hono<AppEnv>()
  .post('/import', documentCreateRateLimit, async (c) => {
    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    if (!rawBody) return c.json({ error: '提交的数据格式不正确，请刷新页面后重试' }, 400);
    const parsed = importDocumentBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);
    const { title, content, contentHtml, contentText } = parsed.data;
    const folderId = parsed.data.folderId ?? null;
    const folderAccess = folderId === null ? null : await authorizeFolder(c, folderId, 'editor');
    if (folderAccess instanceof Response) return folderAccess;
    const ownerId = folderAccess?.ownerId ?? c.get('user').id;

    const quota = await wrapTime(c, 'db', checkDocumentQuota(c.get('db'), ownerId));
    if (!quota.allowed) {
      return c.json(
        {
          error: `每位用户最多保存 ${quota.limit} 篇文档，请先永久删除不再需要的文档`,
          used: quota.used,
          limit: quota.limit,
        },
        409,
      );
    }

    const document = await wrapTime(
      c,
      'db',
      createImportedDocument(c.get('db'), ownerId, {
        title,
        content,
        contentHtml,
        contentText,
        folderId,
      }),
    );
    const viewedAt = new Date().toISOString();
    c.executionCtx.waitUntil(
      enqueueOrRun(
        c.env,
        {
          kind: 'import.completed',
          ownerId,
          documentId: document.id,
          viewedAt,
        },
        async (job) => {
          if (job.kind !== 'import.completed') return;
          await markDocumentViewed(c.get('db'), ownerId, document.id, job.viewedAt);
        },
      ),
    );
    return c.json(folderAccess ? { ...document, accessRole: folderAccess.role } : document, 201);
  })
  .post('/batch', async (c) => {
    const rawBody = (await c.req.json().catch(() => null)) as unknown;
    if (!rawBody) return c.json({ error: '提交的数据格式不正确，请刷新页面后重试' }, 400);
    const parsed = batchDocumentBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);
    const body = parsed.data;

    const ids = [...new Set(body.ids)];
    if (ids.length > MAX_BATCH_DOCUMENTS) {
      return c.json({ error: `一次最多操作 ${MAX_BATCH_DOCUMENTS} 篇文档` }, 400);
    }
    for (const id of ids) {
      const access = await authorizeDocument(c, id, 'owner', {
        includeDeleted: body.action === 'restore',
      });
      if (access instanceof Response) return access;
    }

    let action:
      | { kind: 'move'; folderId: PublicId | null }
      | { kind: 'favorite'; favorite: boolean }
      | { kind: 'delete' }
      | { kind: 'restore' };

    if (body.action === 'move') {
      if (!Object.hasOwn(body, 'folderId')) {
        return c.json({ error: '请选择文档要保存到的分组' }, 400);
      }
      const folderId = body.folderId ?? null;
      if (folderId !== null && !(await folderExists(c.get('db'), c.get('user').id, folderId))) {
        return c.json({ error: '分组不存在' }, 404);
      }
      action = { kind: 'move', folderId };
    } else if (body.action === 'favorite') {
      if (body.favorite === undefined) {
        return c.json({ error: '收藏设置无效，请刷新后重试' }, 400);
      }
      action = { kind: 'favorite', favorite: body.favorite };
    } else if (body.action === 'delete' || body.action === 'restore') {
      action = { kind: body.action };
    } else {
      return c.json({ error: '无法执行这项批量操作' }, 400);
    }

    if (action.kind === 'move') {
      const movedIds = await wrapTime(
        c,
        'db',
        moveDocumentsToFolder(c.get('db'), c.get('user').id, ids as PublicId[], action.folderId),
      );
      c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, movedIds));
      return c.json({
        requestedCount: ids.length,
        updatedCount: movedIds.length,
        items: [],
      });
    }
    const result = await wrapTime(
      c,
      'db',
      batchUpdateDocuments(c.get('db'), c.get('user').id, ids as PublicId[], action),
    );
    if (action.kind === 'delete') {
      c.executionCtx.waitUntil(notifyCollaborationAccessChanged(c.env, ids as PublicId[]));
    }
    return c.json(result);
  })
  .post('/:id/duplicate', documentCreateRateLimit, async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;

    const quota = await wrapTime(c, 'db', checkDocumentQuota(c.get('db'), c.get('user').id));
    if (!quota.allowed) {
      return c.json(
        {
          error: `每位用户最多保存 ${quota.limit} 篇文档，请先永久删除不再需要的文档`,
          used: quota.used,
          limit: quota.limit,
        },
        409,
      );
    }

    const document = await wrapTime(c, 'db', duplicateDocument(c.get('db'), access.ownerId, id));
    if (!document) return c.json({ error: '文档不存在' }, 404);
    return c.json(document, 201);
  })
  .post('/', documentCreateRateLimit, async (c) => {
    const rawBody = (await c.req.json().catch(() => ({}))) as unknown;
    const parsed = createDocumentBody.safeParse(rawBody);
    if (!parsed.success) return c.json({ error: firstIssue(parsed) }, 400);
    const title = parsed.data.title ?? '无标题文档';
    const folderId = parsed.data.folderId ?? null;
    const parentId = parsed.data.parentId ?? null;
    let ownerId = c.get('user').id;
    let accessRole: 'owner' | 'editor' = 'owner';
    if (parentId !== null) {
      const parentAccess = await authorizeDocument(c, parentId, 'editor');
      if (parentAccess instanceof Response) return parentAccess;
      const parent = await wrapTime(
        c,
        'db',
        getDocument(c.get('db'), parentAccess.ownerId, parentId),
      );
      if (!parent) return c.json({ error: '父文档不存在' }, 404);
      if (parent.folderId !== folderId) {
        return c.json({ error: '子文档必须和父文档位于同一分组' }, 400);
      }
      if (parent.folderId === null && parentAccess.role !== 'owner') {
        return c.json({ error: '仅所有者可以在独立文档下创建子文档' }, 403);
      }
      ownerId = parentAccess.ownerId;
      accessRole = parentAccess.role === 'owner' ? 'owner' : 'editor';
    }
    if (folderId !== null) {
      const folderAccess = await authorizeFolder(c, folderId, 'editor');
      if (folderAccess instanceof Response) return folderAccess;
      if (parentId !== null && folderAccess.ownerId !== ownerId) {
        return c.json({ error: '父文档和分组不在同一个账号下' }, 400);
      }
      ownerId = folderAccess.ownerId;
      accessRole = folderAccess.role === 'owner' ? 'owner' : 'editor';
    }

    const quota = await wrapTime(c, 'db', checkDocumentQuota(c.get('db'), ownerId));
    if (!quota.allowed) {
      return c.json(
        {
          error: `每位用户最多保存 ${quota.limit} 篇文档，请先永久删除不再需要的文档`,
          used: quota.used,
          limit: quota.limit,
        },
        409,
      );
    }

    const document = await wrapTime(
      c,
      'db',
      createDocument(c.get('db'), ownerId, title, folderId, parentId),
    );
    return c.json({ ...document, accessRole }, 201);
  });
