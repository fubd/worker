import { Hono } from 'hono';

import { isPublicId, type PublicId } from '../../shared/ids';
import type { DocumentListSort, DocumentSummary } from '../../shared/types';
import { requireAuth } from '../auth/session';
import * as documents from '../db/documents';
import * as folders from '../db/folders';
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
  const activeIdValue = c.req.query('activeId');
  const activeId = activeIdValue && isPublicId(activeIdValue) ? activeIdValue : null;
  if (activeIdValue && !activeId) return c.json({ error: 'activeId 非法' }, 400);

  const folderValue = c.req.query('folder');
  const folderId =
    folderValue === undefined || folderValue === ''
      ? undefined
      : folderValue === 'unfiled'
        ? null
        : isPublicId(folderValue)
          ? folderValue
          : undefined;
  if (folderValue && folderId === undefined) return c.json({ error: 'folder 非法' }, 400);

  const query = (c.req.query('q') ?? '').trim();
  if (query.length > MAX_SEARCH_LENGTH) {
    return c.json({ error: `搜索词不能超过 ${MAX_SEARCH_LENGTH} 个字符` }, 400);
  }

  const favoriteOnly = c.req.query('favorite') === '1';
  const recentOnly = c.req.query('recent') === '1';
  const sort: DocumentListSort = c.req.query('sort') === 'activity' ? 'activity' : 'edited';

  const [folderResult, documentResult, requestedDocument] = await Promise.all([
    folders.listFolders(c.env.DB, ownerId),
    trash
      ? documents.listDeletedDocuments(c.env.DB, ownerId)
      : documents.listDocuments(c.env.DB, ownerId, {
          limit: INITIAL_DOCUMENT_LIMIT,
          folderId,
          query,
          favoriteOnly,
          recentOnly,
          sort,
        }),
    activeId && !trash ? documents.getDocument(c.env.DB, ownerId, activeId) : null,
  ]);

  const firstDocument = documentResult.items[0];
  const activeDocument =
    requestedDocument ??
    (!trash && firstDocument
      ? await documents.getDocument(c.env.DB, ownerId, firstDocument.id)
      : null);

  if (activeDocument) {
    c.executionCtx.waitUntil(documents.markDocumentViewed(c.env.DB, ownerId, activeDocument.id));
  }

  let documentChildren = buildDocumentChildren(documentResult.items);
  if (!trash && activeDocument && activeDocument.childCount > 0) {
    const tree = await documents.listDescendantDocuments(c.env.DB, ownerId, activeDocument.id);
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
  });
});
