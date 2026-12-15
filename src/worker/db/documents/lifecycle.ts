import type { PublicId } from '../../../shared/ids';
import type { DocumentRecord } from '../../../shared/types';
import type { D1Queryable } from '../../types';
import { getDocument } from './queries';

export async function deleteDocument(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE documents
       SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
           version = version + 1,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE public_id = ? AND owner_id = ? AND deleted_at IS NULL`,
    )
    .bind(id, ownerId)
    .run();

  return (result.meta.changes ?? 0) > 0;
}

export async function restoreDocument(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
): Promise<DocumentRecord | null> {
  const restored = await db
    .prepare(
      `UPDATE documents
       SET deleted_at = NULL,
           version = version + 1,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE public_id = ? AND owner_id = ? AND deleted_at IS NOT NULL
       RETURNING public_id`,
    )
    .bind(id, ownerId)
    .first<{ public_id: PublicId }>();

  return restored ? getDocument(db, ownerId, restored.public_id) : null;
}

export interface PermanentDeleteResult {
  deletedAttachmentCount: number;
  objectKeys: string[];
}

export async function permanentlyDeleteDocument(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
): Promise<PermanentDeleteResult | null> {
  const document = await db
    .prepare(
      `SELECT id
       FROM documents
       WHERE public_id = ? AND owner_id = ? AND deleted_at IS NOT NULL`,
    )
    .bind(id, ownerId)
    .first<{ id: number }>();
  if (!document) return null;

  const attachmentRows = await db
    .prepare(
      `SELECT object_key
       FROM document_attachments
       WHERE owner_id = ? AND document_id = ?`,
    )
    .bind(ownerId, document.id)
    .all<{ object_key: string }>();
  const objectKeys = (attachmentRows.results ?? []).map((row) => row.object_key);

  const results = await db.batch([
    db
      .prepare(
        `DELETE FROM document_collaboration_projections
         WHERE document_id = (
           SELECT id FROM documents
           WHERE public_id = ? AND owner_id = ? AND deleted_at IS NOT NULL
         )`,
      )
      .bind(id, ownerId),
    db
      .prepare(
        `DELETE FROM document_versions
         WHERE owner_id = ?
           AND document_id = (
             SELECT id FROM documents
             WHERE public_id = ? AND owner_id = ? AND deleted_at IS NOT NULL
           )`,
      )
      .bind(ownerId, id, ownerId),
    db
      .prepare(
        `DELETE FROM notifications
         WHERE document_id = (
           SELECT id FROM documents
           WHERE public_id = ? AND owner_id = ? AND deleted_at IS NOT NULL
         )`,
      )
      .bind(id, ownerId),
    db
      .prepare(
        `DELETE FROM document_members
         WHERE document_id = (
           SELECT id FROM documents
           WHERE public_id = ? AND owner_id = ? AND deleted_at IS NOT NULL
         )`,
      )
      .bind(id, ownerId),
    db
      .prepare(
        `DELETE FROM document_comments
         WHERE document_id = (
           SELECT id FROM documents
           WHERE public_id = ? AND owner_id = ? AND deleted_at IS NOT NULL
         )`,
      )
      .bind(id, ownerId),
    db
      .prepare(
        `DELETE FROM collaboration_tickets
         WHERE document_id = (
           SELECT id FROM documents
           WHERE public_id = ? AND owner_id = ? AND deleted_at IS NOT NULL
         )`,
      )
      .bind(id, ownerId),
    db
      .prepare(
        `DELETE FROM document_attachments
         WHERE owner_id = ?
           AND document_id = (
             SELECT id FROM documents
             WHERE public_id = ? AND owner_id = ? AND deleted_at IS NOT NULL
           )`,
      )
      .bind(ownerId, id, ownerId),
    db
      .prepare(
        `DELETE FROM documents
         WHERE public_id = ? AND owner_id = ? AND deleted_at IS NOT NULL`,
      )
      .bind(id, ownerId),
  ]);

  const attachmentResult = results[7];
  const documentResult = results[8];
  if ((documentResult.meta.changes ?? 0) === 0) return null;
  return {
    deletedAttachmentCount: attachmentResult.meta.changes ?? 0,
    objectKeys,
  };
}
