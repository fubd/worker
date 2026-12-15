import type { DocumentRecord } from '../../../shared/types';
import type { D1Queryable } from '../../types';
import type { PublicId } from '../../../shared/ids';
import { getDocument } from './queries';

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
