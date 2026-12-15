import type { DocumentBatchResponse, DocumentRecord } from '../../../shared/types';
import type { D1Queryable, DocumentRow } from '../../types';
import type { PublicId } from '../../../shared/ids';
import { chunkForD1 } from '../../chunk';
import { LIST_COLUMNS, toSummary, DOCUMENT_JOINS } from './columns';
import { getDocument } from './queries';

export async function batchUpdateDocuments(
  db: D1Queryable,
  ownerId: number,
  ids: PublicId[],
  action: { kind: 'favorite'; favorite: boolean } | { kind: 'delete' } | { kind: 'restore' },
): Promise<DocumentBatchResponse> {
  const updatedIds: PublicId[] = [];
  for (const chunk of chunkForD1(ids)) {
    const placeholders = chunk.map(() => '?').join(', ');
    const statement =
      action.kind === 'favorite'
        ? db
            .prepare(
              `UPDATE documents
               SET is_favorite = ?
               WHERE owner_id = ? AND deleted_at IS NULL AND public_id IN (${placeholders})
               RETURNING public_id`,
            )
            .bind(action.favorite ? 1 : 0, ownerId, ...chunk)
        : action.kind === 'delete'
          ? db
              .prepare(
                `UPDATE documents
                 SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                     version = version + 1,
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE owner_id = ? AND deleted_at IS NULL AND public_id IN (${placeholders})
                 RETURNING public_id`,
              )
              .bind(ownerId, ...chunk)
          : db
              .prepare(
                `UPDATE documents
                 SET deleted_at = NULL,
                     version = version + 1,
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE owner_id = ? AND deleted_at IS NOT NULL AND public_id IN (${placeholders})
                 RETURNING public_id`,
              )
              .bind(ownerId, ...chunk);
    const result = await statement.all<{ public_id: PublicId }>();
    updatedIds.push(...(result.results ?? []).map((row) => row.public_id));
  }
  if (updatedIds.length === 0 || action.kind === 'delete') {
    return {
      requestedCount: ids.length,
      updatedCount: updatedIds.length,
      items: [],
    };
  }

  const rows: DocumentRow[] = [];
  for (const chunk of chunkForD1(updatedIds)) {
    const summaryPlaceholders = chunk.map(() => '?').join(', ');
    const summaries = await db
      .prepare(
        `SELECT ${LIST_COLUMNS}
         FROM documents d
         ${DOCUMENT_JOINS}
         WHERE d.owner_id = ? AND d.deleted_at IS NULL AND d.public_id IN (${summaryPlaceholders})
         ORDER BY d.id ASC`,
      )
      .bind(ownerId, ...chunk)
      .all<DocumentRow>();
    rows.push(...(summaries.results ?? []));
  }
  rows.sort((left, right) => left.id - right.id);

  return {
    requestedCount: ids.length,
    updatedCount: updatedIds.length,
    items: rows.map(toSummary),
  };
}

export async function moveDocument(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
  folderId: PublicId | null,
  parentId: PublicId | null = null,
): Promise<DocumentRecord | null> {
  if (id === parentId) return null;
  if (
    parentId &&
    (await db
      .prepare(
        `WITH RECURSIVE subtree(id) AS (
           SELECT id FROM documents
           WHERE owner_id = ? AND public_id = ?
           UNION ALL
           SELECT child.id
           FROM documents child
           JOIN subtree ON child.parent_document_id = subtree.id
           WHERE child.owner_id = ?
         )
         SELECT 1 AS found FROM subtree
         WHERE id = (
           SELECT id FROM documents
           WHERE owner_id = ? AND public_id = ? AND deleted_at IS NULL
         )
         LIMIT 1`,
      )
      .bind(ownerId, id, ownerId, ownerId, parentId)
      .first<{ found: number }>())
  ) {
    return null;
  }

  const moved = await db
    .prepare(
      `WITH RECURSIVE subtree(id) AS (
         SELECT id FROM documents
         WHERE owner_id = ? AND public_id = ? AND deleted_at IS NULL
         UNION ALL
         SELECT child.id
         FROM documents child
         JOIN subtree ON child.parent_document_id = subtree.id
         WHERE child.owner_id = ? AND child.deleted_at IS NULL
       )
       UPDATE documents
       SET folder_id = (
         SELECT id FROM folders WHERE owner_id = ? AND public_id = ?
       ),
       parent_document_id = CASE
         WHEN public_id = ? THEN (
           SELECT id FROM documents
           WHERE owner_id = ? AND public_id = ? AND deleted_at IS NULL
         )
         ELSE parent_document_id
       END
       WHERE owner_id = ? AND deleted_at IS NULL
         AND id IN (SELECT id FROM subtree)
       RETURNING public_id`,
    )
    .bind(ownerId, id, ownerId, ownerId, folderId, id, ownerId, parentId, ownerId)
    .run();

  return (moved.meta.changes ?? 0) > 0 ? getDocument(db, ownerId, id) : null;
}

export async function moveDocumentsToFolder(
  db: D1Queryable,
  ownerId: number,
  ids: PublicId[],
  folderId: PublicId | null,
): Promise<PublicId[]> {
  if (ids.length === 0) return [];
  const movedIds: PublicId[] = [];
  for (const chunk of chunkForD1(ids)) {
    const placeholders = chunk.map(() => '?').join(', ');
    // 移动选中文档及其子树，保持子文档与父文档同分组；选中文档本身移到目标分组顶层。
    const moveSubtree = db
      .prepare(
        `WITH RECURSIVE selected(id) AS (
           SELECT id FROM documents
           WHERE owner_id = ? AND deleted_at IS NULL AND public_id IN (${placeholders})
         ),
         subtree(id) AS (
           SELECT id FROM selected
           UNION
           SELECT child.id
           FROM documents child
           JOIN subtree ON child.parent_document_id = subtree.id
           WHERE child.owner_id = ? AND child.deleted_at IS NULL
         )
         UPDATE documents
         SET folder_id = (
           SELECT id FROM folders WHERE owner_id = ? AND public_id = ?
         )
         WHERE owner_id = ? AND deleted_at IS NULL AND id IN (SELECT id FROM subtree)`,
      )
      .bind(ownerId, ...chunk, ownerId, ownerId, folderId, ownerId);
    const detachSelected = db
      .prepare(
        `UPDATE documents
         SET parent_document_id = NULL
         WHERE owner_id = ? AND deleted_at IS NULL AND public_id IN (${placeholders})
         RETURNING public_id`,
      )
      .bind(ownerId, ...chunk);
    const results = await db.batch<{ public_id: PublicId }>([moveSubtree, detachSelected]);
    const updated = results[1]?.results ?? [];
    movedIds.push(...updated.map((row) => row.public_id));
  }
  return movedIds;
}

export async function setDocumentFavorite(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
  favorite: boolean,
): Promise<DocumentRecord | null> {
  const updated = await db
    .prepare(
      `UPDATE documents
       SET is_favorite = ?
       WHERE public_id = ? AND owner_id = ? AND deleted_at IS NULL
       RETURNING public_id`,
    )
    .bind(favorite ? 1 : 0, id, ownerId)
    .first<{ public_id: PublicId }>();

  return updated ? getDocument(db, ownerId, updated.public_id) : null;
}
