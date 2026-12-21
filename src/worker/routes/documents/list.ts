import type { DocumentListSort } from '../../../shared/types';
import { decodeDocumentListCursor } from '../../../shared/pagination';
import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';
import { authorizeDocument, withDocumentAccess } from '../../authz/documents';
import { listSharedDocuments } from '../../db/document-members';
import {
  getDocument,
  listDeletedDocuments,
  listDescendantDocuments,
  listDocumentMoveTargets,
  listDocumentChildren,
  listDocuments,
} from '../../db/documents/queries';
import { enqueueOrRun } from '../../queues/dispatch';

import type { AppEnv } from '../../types';
import { parsePublicId } from '../../../shared/ids';

import { INVALID_PUBLIC_ID, MAX_SEARCH_LENGTH, parseFolderFilter } from './helpers';

export const listRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 50) || 50, 1), 100);
    const offset = Math.max(Number(c.req.query('offset') ?? 0) || 0, 0);
    const folderId = parseFolderFilter(c.req.query('folder'));
    if (folderId === INVALID_PUBLIC_ID) {
      return c.json({ error: '分组不存在或链接已失效' }, 400);
    }
    const query = (c.req.query('q') ?? '').trim();
    if (query.length > MAX_SEARCH_LENGTH) {
      return c.json({ error: `搜索词不能超过 ${MAX_SEARCH_LENGTH} 个字符` }, 400);
    }
    const favoriteOnly = c.req.query('favorite') === '1';
    const recentOnly = c.req.query('recent') === '1';
    const sortValue = c.req.query('sort');
    const sort: DocumentListSort =
      sortValue === 'manual' || sortValue === 'edited'
        ? sortValue
        : sortValue === 'activity'
          ? 'activity'
          : 'manual';
    const cursorValue = c.req.query('cursor');
    const cursor = cursorValue ? decodeDocumentListCursor(cursorValue) : null;
    if (cursorValue && !cursor) {
      return c.json({ error: '列表已更新，请重新加载' }, 400);
    }
    if (sort === 'manual' && cursor && cursor.sortOrder === undefined) {
      return c.json({ error: '列表已更新，请重新加载' }, 400);
    }
    const ownerId = c.get('user').id;
    const result = await wrapTime(
      c,
      'db',
      listDocuments(c.get('db'), ownerId, {
        limit,
        offset,
        folderId,
        query,
        favoriteOnly,
        recentOnly,
        sort,
        cursor,
      }),
    );
    return c.json(result);
  })
  .get('/trash', async (c) => {
    const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 50) || 50, 1), 100);
    const offset = Math.max(Number(c.req.query('offset') ?? 0) || 0, 0);
    const cursorValue = c.req.query('cursor');
    const cursor = cursorValue ? decodeDocumentListCursor(cursorValue) : null;
    if (cursorValue && !cursor) {
      return c.json({ error: '列表已更新，请重新加载' }, 400);
    }
    const ownerId = c.get('user').id;
    const result = await wrapTime(
      c,
      'db',
      listDeletedDocuments(c.get('db'), ownerId, { limit, offset, cursor }),
    );
    return c.json(result);
  })
  .get('/shared-with-me', async (c) => {
    const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 30) || 30, 1), 100);
    const offset = Math.max(Number(c.req.query('offset') ?? 0) || 0, 0);
    const query = (c.req.query('q') ?? '').trim();
    if (query.length > MAX_SEARCH_LENGTH) {
      return c.json({ error: `搜索词不能超过 ${MAX_SEARCH_LENGTH} 个字符` }, 400);
    }
    const result = await wrapTime(
      c,
      'db',
      listSharedDocuments(c.get('db'), c.get('user').id, {
        limit,
        offset,
        query,
      }),
    );
    return c.json(result);
  })
  .get('/move-targets', async (c) => {
    const result = await wrapTime(c, 'db', listDocumentMoveTargets(c.get('db'), c.get('user').id));
    return c.json(result);
  })
  .get('/:id/children', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await authorizeDocument(c, id, 'owner');
    if (access instanceof Response) return access;
    const children = await wrapTime(c, 'db', listDocumentChildren(c.get('db'), access.ownerId, id));
    if (!children) return c.json({ error: '文档不存在' }, 404);
    const items = children.items;
    return c.json({ items });
  })
  .get('/:id', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);

    const access = await authorizeDocument(c, id, 'viewer');
    if (access instanceof Response) return access;
    const document = await wrapTime(c, 'db', getDocument(c.get('db'), access.ownerId, id));
    if (!document) return c.json({ error: '文档不存在' }, 404);
    if (access.role === 'owner') {
      const viewedAt = new Date().toISOString();
      c.executionCtx.waitUntil(
        enqueueOrRun(c.env, {
          kind: 'index.recent',
          ownerId: access.ownerId,
          documentId: id,
          viewedAt,
        }),
      );
    }
    return c.json(withDocumentAccess(document, access));
  })
  .get('/:id/tree', async (c) => {
    const id = parsePublicId(c.req.param('id'));
    if (!id) return c.json({ error: '文档不存在或链接已失效' }, 400);
    const access = await wrapTime(c, 'authz', authorizeDocument(c, id, 'owner'));
    if (access instanceof Response) return access;
    const children = await wrapTime(
      c,
      'db',
      listDescendantDocuments(c.get('db'), access.ownerId, id),
    );
    if (!children) return c.json({ error: '文档不存在' }, 404);
    return c.json({ items: children.items });
  });
