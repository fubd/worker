import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import * as repo from '../../db/documents';
import { folderExists } from '../../db/folders';

import { DOCUMENT_TITLE_MAX_LENGTH } from '../../../shared/limits';
import type { AppEnv } from '../../types';

import {
  INVALID_PUBLIC_ID,
  normalizeContent,
  normalizeText,
  normalizeTitle,
  parseOptionalFolderId,
  parsePublicId,
} from './helpers';

export const updateRoutes = new Hono<AppEnv>();

updateRoutes.patch('/:id', async (c) => {
  const id = parsePublicId(c.req.param('id'));
  if (!id) return c.json({ error: 'id 非法' }, 400);

  const body = (await c.req.json().catch(() => null)) as {
    title?: unknown;
    content?: unknown;
    contentHtml?: unknown;
    contentText?: unknown;
    version?: unknown;
  } | null;
  if (!body) return c.json({ error: '请求体必须是合法 JSON' }, 400);

  const version = Number(body.version);
  if (!Number.isInteger(version) || version < 1) {
    return c.json({ error: 'version 必须是正整数' }, 400);
  }

  const input: repo.UpdateDocumentInput = {};

  if (body.title !== undefined) {
    const title = normalizeTitle(body.title);
    if (!title) {
      return c.json({ error: `title 长度需在 1~${DOCUMENT_TITLE_MAX_LENGTH} 之间` }, 400);
    }
    input.title = title;
  }

  if (body.content !== undefined) {
    const content = normalizeContent(body.content);
    if (!content) return c.json({ error: 'content 必须是 JSON 对象' }, 400);
    input.content = content;
  }

  if (body.contentHtml !== undefined) {
    const contentHtml = normalizeText(body.contentHtml, 'contentHtml');
    if (contentHtml === null) return c.json({ error: 'contentHtml 非法或过长' }, 400);
    input.contentHtml = contentHtml;
  }

  if (body.contentText !== undefined) {
    const contentText = normalizeText(body.contentText, 'contentText');
    if (contentText === null) return c.json({ error: 'contentText 非法或过长' }, 400);
    input.contentText = contentText;
  }

  const result = await wrapTime(
    c,
    'db',
    repo.updateDocument(c.env.DB, c.get('user').id, id, version, input),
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
  return c.json(result.document);
});

updateRoutes.patch('/:id/folder', async (c) => {
  const id = parsePublicId(c.req.param('id'));
  if (!id) return c.json({ error: 'id 非法' }, 400);

  const body = (await c.req.json().catch(() => null)) as {
    folderId?: unknown;
    parentId?: unknown;
  } | null;
  if (!body || !Object.hasOwn(body, 'folderId')) {
    return c.json({ error: '请求体必须包含 folderId' }, 400);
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

  const document = await wrapTime(
    c,
    'db',
    repo.moveDocument(c.env.DB, c.get('user').id, id, folderId, parentId),
  );
  if (!document) return c.json({ error: '文档不存在或不能移动到自身或子文档中' }, 409);
  return c.json(document);
});

updateRoutes.patch('/:id/favorite', async (c) => {
  const id = parsePublicId(c.req.param('id'));
  if (!id) return c.json({ error: 'id 非法' }, 400);

  const body = (await c.req.json().catch(() => null)) as { favorite?: unknown } | null;
  if (!body || typeof body.favorite !== 'boolean') {
    return c.json({ error: 'favorite 必须是布尔值' }, 400);
  }

  const document = await wrapTime(
    c,
    'db',
    repo.setDocumentFavorite(c.env.DB, c.get('user').id, id, body.favorite),
  );
  if (!document) return c.json({ error: '文档不存在' }, 404);
  return c.json(document);
});

updateRoutes.patch('/:id/pin', async (c) => {
  const id = parsePublicId(c.req.param('id'));
  if (!id) return c.json({ error: 'id 非法' }, 400);

  const body = (await c.req.json().catch(() => null)) as { pinned?: unknown } | null;
  if (!body || typeof body.pinned !== 'boolean') {
    return c.json({ error: 'pinned 必须是布尔值' }, 400);
  }

  const document = await wrapTime(
    c,
    'db',
    repo.setDocumentPinned(c.env.DB, c.get('user').id, id, body.pinned),
  );
  if (!document) return c.json({ error: '文档不存在' }, 404);
  return c.json(document);
});
