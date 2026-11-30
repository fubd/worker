import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import * as repo from '../../db/documents';
import { folderExists } from '../../db/folders';

import { checkDocumentQuota } from '../../quota';
import { documentCreateRateLimit } from '../../rate-limit';
import { DOCUMENT_TITLE_MAX_LENGTH } from '../../../shared/limits';
import { isPublicId, type PublicId } from '../../../shared/ids';

import type { AppEnv } from '../../types';

import {
  INVALID_PUBLIC_ID,
  MAX_BATCH_DOCUMENTS,
  normalizeContent,
  normalizeText,
  normalizeTitle,
  parseOptionalFolderId,
  parsePublicId,
} from './helpers';

export const createRoutes = new Hono<AppEnv>();

createRoutes.post('/import', documentCreateRateLimit, async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    title?: unknown;
    content?: unknown;
    contentHtml?: unknown;
    contentText?: unknown;
    folderId?: unknown;
  } | null;
  if (!body) return c.json({ error: '请求体必须是合法 JSON' }, 400);

  const title = normalizeTitle(body.title);
  if (!title) {
    return c.json({ error: `title 长度需在 1~${DOCUMENT_TITLE_MAX_LENGTH} 之间` }, 400);
  }

  const content = normalizeContent(body.content);
  if (!content || content.type !== 'doc') {
    return c.json({ error: 'content 必须是有效的 Tiptap 文档' }, 400);
  }

  const contentHtml = normalizeText(body.contentHtml, 'contentHtml');
  const contentText = normalizeText(body.contentText, 'contentText');
  if (contentHtml === null || contentText === null) {
    return c.json({ error: '导入内容为空或超过 1 MB 限制' }, 400);
  }

  const folderId = parseOptionalFolderId(body.folderId);
  if (folderId === INVALID_PUBLIC_ID) return c.json({ error: 'folderId 非法' }, 400);
  if (folderId !== null && !(await folderExists(c.env.DB, c.get('user').id, folderId))) {
    return c.json({ error: '分组不存在' }, 404);
  }

  const quota = await wrapTime(c, 'db', checkDocumentQuota(c.env.DB, c.get('user').id));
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
    repo.createImportedDocument(c.env.DB, c.get('user').id, {
      title,
      content,
      contentHtml,
      contentText,
      folderId,
    }),
  );
  return c.json(document, 201);
});

createRoutes.post('/batch', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    ids?: unknown;
    action?: unknown;
    folderId?: unknown;
    favorite?: unknown;
  } | null;
  if (!body || !Array.isArray(body.ids) || body.ids.length === 0) {
    return c.json({ error: 'ids 必须是非空数组' }, 400);
  }

  const ids = [...new Set(body.ids)];
  if (
    ids.length > MAX_BATCH_DOCUMENTS ||
    ids.some((value) => typeof value !== 'string' || !isPublicId(value))
  ) {
    return c.json({ error: `一次最多操作 ${MAX_BATCH_DOCUMENTS} 篇文档，且 ID 必须合法` }, 400);
  }

  let action:
    | { kind: 'move'; folderId: PublicId | null }
    | { kind: 'favorite'; favorite: boolean }
    | { kind: 'delete' }
    | { kind: 'restore' };

  if (body.action === 'move') {
    if (!Object.hasOwn(body, 'folderId')) {
      return c.json({ error: '请求体必须包含 folderId' }, 400);
    }
    const folderId = parseOptionalFolderId(body.folderId);
    if (folderId === INVALID_PUBLIC_ID) return c.json({ error: 'folderId 非法' }, 400);
    if (folderId !== null && !(await folderExists(c.env.DB, c.get('user').id, folderId))) {
      return c.json({ error: '分组不存在' }, 404);
    }
    action = { kind: 'move', folderId };
  } else if (body.action === 'favorite') {
    if (typeof body.favorite !== 'boolean') {
      return c.json({ error: 'favorite 必须是布尔值' }, 400);
    }
    action = { kind: 'favorite', favorite: body.favorite };
  } else if (body.action === 'delete' || body.action === 'restore') {
    action = { kind: body.action };
  } else {
    return c.json({ error: '不支持的批量操作' }, 400);
  }

  if (action.kind === 'move') {
    const movedIds = await wrapTime(
      c,
      'db',
      repo.moveDocumentsToFolder(c.env.DB, c.get('user').id, ids as PublicId[], action.folderId),
    );
    return c.json({
      requestedCount: ids.length,
      updatedCount: movedIds.length,
      items: [],
    });
  }
  const result = await wrapTime(
    c,
    'db',
    repo.batchUpdateDocuments(c.env.DB, c.get('user').id, ids as PublicId[], action),
  );
  return c.json(result);
});

createRoutes.post('/:id/duplicate', documentCreateRateLimit, async (c) => {
  const id = parsePublicId(c.req.param('id'));
  if (!id) return c.json({ error: 'id 非法' }, 400);

  const quota = await wrapTime(c, 'db', checkDocumentQuota(c.env.DB, c.get('user').id));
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

  const document = await wrapTime(c, 'db', repo.duplicateDocument(c.env.DB, c.get('user').id, id));
  if (!document) return c.json({ error: '文档不存在' }, 404);
  return c.json(document, 201);
});

createRoutes.post('/', documentCreateRateLimit, async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    title?: unknown;
    folderId?: unknown;
    parentId?: unknown;
  };
  const title = normalizeTitle(body.title, '无标题文档');
  if (!title) {
    return c.json({ error: `title 长度需在 1~${DOCUMENT_TITLE_MAX_LENGTH} 之间` }, 400);
  }
  const folderId = parseOptionalFolderId(body.folderId);
  if (folderId === INVALID_PUBLIC_ID) return c.json({ error: 'folderId 非法' }, 400);
  if (folderId !== null && !(await folderExists(c.env.DB, c.get('user').id, folderId))) {
    return c.json({ error: '分组不存在' }, 404);
  }
  const parentId = parseOptionalFolderId(body.parentId);
  if (parentId === INVALID_PUBLIC_ID) return c.json({ error: 'parentId 非法' }, 400);
  if (parentId !== null) {
    const parent = await wrapTime(c, 'db', repo.getDocument(c.env.DB, c.get('user').id, parentId));
    if (!parent) return c.json({ error: '父文档不存在' }, 404);
    if (parent.folderId !== folderId) {
      return c.json({ error: '子文档必须和父文档位于同一分组' }, 400);
    }
  }

  const quota = await wrapTime(c, 'db', checkDocumentQuota(c.env.DB, c.get('user').id));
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
    repo.createDocument(c.env.DB, c.get('user').id, title, folderId, parentId),
  );
  return c.json(document, 201);
});
