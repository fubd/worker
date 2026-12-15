import { Hono } from 'hono';
import { wrapTime } from 'hono/timing';

import { isPublicId, type PublicId } from '../../shared/ids';
import type { DocumentListSort, DocumentSummary } from '../../shared/types';
import { requireAuth } from '../auth/session';
import {
  countDeletedDocuments,
  getDocument,
  getFirstDocument,
  listDeletedDocuments,
  listDescendantDocuments,
  listDocuments,
} from '../db/documents/queries';
import { listFolders } from '../db/folders';
import { enqueueOrRun } from '../queues/dispatch';
import type { AppEnv } from '../types';

const MAX_SEARCH_LENGTH = 100;
const INITIAL_DOCUMENT_LIMIT = 24;

function buildDocumentChildren(items: DocumentSummary[]): Record<PublicId, DocumentSummary[]> {
  const children = new Map<PublicId, DocumentSummary[]>();
  for (const document of items) {
    if (!document.parentId) continue;
    const siblings = children.get(document.parentId) ?? [];
    siblings.push(document);
    children.set(document.parentId, siblings);
  }
  return Object.fromEntries(children);
}

export const workspaceRoutes = new Hono<AppEnv>().use('*', requireAuth).get('/', async (c) => {
  const ownerId = c.get('user').id;
  const trash = c.req.query('trash') === '1';
  const dayStartValue = c.req.query('dayStart');
  const dayStart =
    dayStartValue && !Number.isNaN(Date.parse(dayStartValue))
      ? new Date(dayStartValue).toISOString()
      : null;
  const activeIdValue = c.req.query('activeId');
  const activeId = activeIdValue && isPublicId(activeIdValue) ? activeIdValue : null;
  if (activeIdValue && !activeId) {
    return c.json({ error: '当前文档不存在或链接已失效' }, 400);
  }

  const folderValue = c.req.query('folder');
  const folderId =
    folderValue === undefined || folderValue === ''
      ? undefined
      : folderValue === 'unfiled'
        ? null
        : isPublicId(folderValue)
          ? folderValue
          : undefined;
  if (folderValue && folderId === undefined) {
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
    sortValue === 'activity' || sortValue === 'edited' ? sortValue : 'manual';
  const listOptions = {
    folderId,
    query,
    favoriteOnly,
    recentOnly,
    sort,
  };

  const [folderResult, documentResult, requestedDocument, firstDocument, trashCounts] =
    await wrapTime(
      c,
      'workspace-read',
      Promise.all([
        listFolders(c.get('db'), ownerId),
        trash
          ? listDeletedDocuments(c.get('db'), ownerId)
          : listDocuments(c.get('db'), ownerId, {
              limit: INITIAL_DOCUMENT_LIMIT,
              ...listOptions,
            }),
        activeId && !trash ? getDocument(c.get('db'), ownerId, activeId) : null,
        !activeId && !trash ? getFirstDocument(c.get('db'), ownerId, listOptions) : null,
        trash && dayStart
          ? countDeletedDocuments(c.get('db'), ownerId, dayStart)
          : Promise.resolve(null),
      ]),
    );

  const activeDocument = requestedDocument ?? firstDocument;

  if (activeDocument) {
    const viewedAt = new Date().toISOString();
    c.executionCtx.waitUntil(
      enqueueOrRun(c.env, {
        kind: 'index.recent',
        ownerId,
        documentId: activeDocument.id,
        viewedAt,
      }),
    );
  }

  let documentChildren = buildDocumentChildren(documentResult.items);
  if (!trash && activeDocument && activeDocument.childCount > 0) {
    const tree = await wrapTime(
      c,
      'workspace-tree',
      listDescendantDocuments(c.get('db'), ownerId, activeDocument.id),
    );
    if (tree) {
      documentChildren = {
        ...documentChildren,
        ...buildDocumentChildren(tree.items),
      };
    }
  }

  return c.json({
    user: c.get('user'),
    folders: folderResult.items,
    documents: documentResult,
    activeDocument,
    documentChildren,
    ...(trash ? { trashCounts } : {}),
  });
});
