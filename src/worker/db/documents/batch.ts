import type { DocumentRecord, DocumentSummary } from '../../../shared/types';
import type { D1Queryable, DocumentRow } from '../../types';
import type { PublicId } from '../../../shared/ids';
import { LIST_COLUMNS, toSummary, DOCUMENT_JOINS } from './columns';
import { getDocument } from './queries';

export async function batchUpdateDocuments(
  db: D1Queryable,
  ownerId: number,
  ids: PublicId[],
  action:
    | { kind: 'move'; folderId: PublicId | null }
    | { kind: 'favorite'; favorite: boolean }
    | { kind: 'delete' }
    | { kind: 'restore' },
): Promise<{ requestedCount: number; updatedCount: number; items: DocumentSummary[] }> {
  const placeholders = ids.map(() => '?').join(', ');
  let statement: D1PreparedStatement;

  if (action.kind === 'move') {
    statement = db
      .prepare(
        `UPDATE documents
         SET folder_id = (
           SELECT id FROM folders WHERE owner_id = ? AND public_id = ?
         )
         WHERE owner_id = ? AND deleted_at IS NULL AND public_id IN (${placeholders})
         RETURNING public_id`,
      )
      .bind(ownerId, action.folderId, ownerId, ...ids);
  } else if (action.kind === 'favorite') {
    statement = db
      .prepare(
        `UPDATE documents
         SET is_favorite = ?
         WHERE owner_id = ? AND deleted_at IS NULL AND public_id IN (${placeholders})
         RETURNING public_id`,
      )
      .bind(action.favorite ? 1 : 0, ownerId, ...ids);
  } else if (action.kind === 'delete') {
    statement = db
      .prepare(
        `UPDATE documents
         SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
             version = version + 1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE owner_id = ? AND deleted_at IS NULL AND public_id IN (${placeholders})
         RETURNING public_id`,
      )
      .bind(ownerId, ...ids);
  } else {
    statement = db
      .prepare(
        `UPDATE documents
         SET deleted_at = NULL,
             version = version + 1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE owner_id = ? AND deleted_at IS NOT NULL AND public_id IN (${placeholders})
         RETURNING public_id`,
      )
      .bind(ownerId, ...ids);
  }

  const result = await statement.all<{ public_id: PublicId }>();
  const updatedIds = (result.results ?? []).map((row) => row.public_id);
  if (updatedIds.length === 0 || action.kind === 'delete') {
    return {
      requestedCount: ids.length,
      updatedCount: updatedIds.length,
      items: [],
    };
  }

  const summaryPlaceholders = updatedIds.map(() => '?').join(', ');
  const summaries = await db
    .prepare(
      `SELECT ${LIST_COLUMNS}
       FROM documents d
       ${DOCUMENT_JOINS}
       WHERE d.owner_id = ? AND d.deleted_at IS NULL AND d.public_id IN (${summaryPlaceholders})
       ORDER BY d.id ASC`,
    )
    .bind(ownerId, ...updatedIds)
    .all<DocumentRow>();

  return {
    requestedCount: ids.length,
    updatedCount: updatedIds.length,
    items: (summaries.results ?? []).map(toSummary),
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
  const placeholders = ids.map(() => '?').join(', ');
  const owners = await db
    .prepare(
      `SELECT d.id, parent.public_id AS parent_public_id
       FROM documents d
       LEFT JOIN documents parent ON parent.id = d.parent_document_id
       WHERE d.owner_id = ? AND d.deleted_at IS NULL AND d.public_id IN (${placeholders})`,
    )
    .bind(ownerId, ...ids)
    .all<{ id: number; parent_public_id: PublicId | null }>();
  const movingIds = new Set(ids);
  const detachIds = (owners.results ?? [])
    .filter((row) => row.parent_public_id && movingIds.has(row.parent_public_id))
    .map((row) => row.id);
  // A group has no document hierarchy. Moved children follow their moved parent.
  const update = db.prepare(
    `UPDATE documents
       SET folder_id = (
         SELECT id FROM folders WHERE owner_id = ? AND public_id = ?
       )
       WHERE owner_id = ? AND deleted_at IS NULL AND public_id IN (${placeholders})
       RETURNING public_id`,
  );
  const statements = [
    detachIds.length > 0
      ? db
          .prepare(
            `UPDATE documents SET parent_document_id = NULL
             WHERE owner_id = ? AND id IN (${detachIds.map(() => '?').join(', ')})`,
          )
          .bind(ownerId, ...detachIds)
      : null,
    update.bind(ownerId, folderId, ownerId, ...ids),
    folderId === null
      ? db
          .prepare(
            `UPDATE documents SET parent_document_id = NULL
             WHERE owner_id = ? AND deleted_at IS NULL AND public_id IN (${placeholders})`,
          )
          .bind(ownerId, ...ids)
      : null,
  ].filter((statement) => statement !== null);
  const batchResult = await db.batch<{ public_id: PublicId }>(statements);
  const result = batchResult[detachIds.length > 0 ? 1 : 0];
  return (result.results ?? []).map((row) => row.public_id);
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
