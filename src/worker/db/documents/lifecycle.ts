import type { PublicId } from '../../../shared/ids';
import type { DocumentRecord } from '../../../shared/types';
import type { D1Queryable } from '../../types';
import { getDocument } from './queries';

/**
 * 移入回收站：父文档被删除时，其未删除的后代文档作为同一批一起软删除（共享 deleted_at 时间戳），
 * 避免留下“父文档已删除、子文档仍 active 但不可见”的孤儿；单独删除子文档不影响父文档。
 * 返回实际被删除的 public_id 列表（根文档 + 级联后代）；文档不存在时返回 null。
 */
export async function deleteDocument(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
): Promise<PublicId[] | null> {
  const rows = await db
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
       SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
           version = version + 1,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE owner_id = ? AND deleted_at IS NULL
         AND id IN (SELECT id FROM subtree)
       RETURNING public_id`,
    )
    .bind(ownerId, id, ownerId, ownerId)
    .all<{ public_id: PublicId }>();
  const deleted = (rows.results ?? []).map((row) => row.public_id);
  if (deleted.length === 0) return null;
  return deleted;
}

/**
 * 从回收站恢复文档。若它是随父文档一起被级联删除的，会连同同一批删除的祖先与后代一起恢复，
 * 避免恢复后仍因父级缺失而不可见；更早被单独删除的子文档不会跟着恢复。
 * 父文档若已被永久删除，或仍单独留在回收站中，按文档自身恢复为根文档并脱离旧父级。
 */
interface RestoreDocumentResult {
  document: DocumentRecord;
  restoredIds: PublicId[];
}

export async function restoreDocumentWithIds(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
): Promise<RestoreDocumentResult | null> {
  const target = await db
    .prepare(
      `SELECT id, deleted_at, parent_document_id
       FROM documents
       WHERE owner_id = ? AND public_id = ? AND deleted_at IS NOT NULL`,
    )
    .bind(ownerId, id)
    .first<{ id: number; deleted_at: string; parent_document_id: number | null }>();
  if (!target) return null;

  const ancestors = await db
    .prepare(
      `WITH RECURSIVE chain(id, parent_document_id, deleted_at, depth) AS (
         SELECT id, parent_document_id, deleted_at, 0 FROM documents
         WHERE owner_id = ? AND id = ?
         UNION ALL
         SELECT parent.id, parent.parent_document_id, parent.deleted_at, chain.depth + 1
         FROM documents parent
         JOIN chain ON parent.id = chain.parent_document_id
         WHERE parent.owner_id = ? AND parent.deleted_at = ?
       )
       SELECT id FROM chain WHERE deleted_at = ? ORDER BY depth DESC LIMIT 1`,
    )
    .bind(ownerId, target.id, ownerId, target.deleted_at, target.deleted_at)
    .all<{ id: number }>();
  // 同一删除批次（deleted_at 相同）中层级最高的祖先作为恢复根；若父文档已被永久删除，
  // 递归自然止于当前文档。
  const rootId = ancestors.results?.[0]?.id ?? target.id;
  const batch = target.deleted_at;

  const restored = await db
    .prepare(
      `WITH RECURSIVE restore_tree(id) AS (
         SELECT id FROM documents
         WHERE owner_id = ? AND id = ? AND deleted_at = ?
         UNION ALL
         SELECT child.id
         FROM documents child
         JOIN restore_tree ON child.parent_document_id = restore_tree.id
         WHERE child.owner_id = ? AND child.deleted_at = ?
       )
       UPDATE documents
       SET deleted_at = NULL,
           version = version + 1,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE owner_id = ? AND deleted_at = ?
         AND id IN (SELECT id FROM restore_tree)
       RETURNING public_id`,
    )
    .bind(ownerId, rootId ?? target.id, batch, ownerId, batch, ownerId, batch)
    .all<{ public_id: PublicId }>();

  const restoredIds = (restored.results ?? []).map((row) => row.public_id);
  if (restoredIds.length === 0) return null;
  // 若父节点仍单独留在回收站（或已不存在），恢复出的子树必须脱离该父节点成为根节点，
  // 否则界面上看似根节点，但以后恢复父节点会把它重新挂回去，永久删除父节点还可能误删活跃子节点。
  await db
    .prepare(
      `UPDATE documents
       SET parent_document_id = NULL
       WHERE owner_id = ? AND id = ? AND parent_document_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM documents parent
           WHERE parent.id = documents.parent_document_id
             AND parent.owner_id = documents.owner_id
             AND parent.deleted_at IS NULL
         )`,
    )
    .bind(ownerId, rootId ?? target.id)
    .run();

  const document = await getDocument(db, ownerId, id);
  return document ? { document, restoredIds } : null;
}

export async function restoreDocument(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
): Promise<DocumentRecord | null> {
  return (await restoreDocumentWithIds(db, ownerId, id))?.document ?? null;
}

interface PermanentDeleteResult {
  deletedAttachmentCount: number;
  deletedIds: PublicId[];
  objectKeys: string[];
}

export async function permanentlyDeleteDocument(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
): Promise<PermanentDeleteResult | null> {
  const document = await db
    .prepare(
      `SELECT id FROM documents
       WHERE public_id = ? AND owner_id = ? AND deleted_at IS NOT NULL`,
    )
    .bind(id, ownerId)
    .first<{ id: number }>();
  if (!document) return null;

  // 永久删除回收站中的父文档时，一并永久删除它下面仍在回收站中的后代，
  // 避免留下 parent_document_id 指向已消失记录的孤儿行。
  const descendants = await db
    .prepare(
      `WITH RECURSIVE subtree(id, public_id) AS (
         SELECT id, public_id FROM documents
         WHERE owner_id = ? AND id = ?
         UNION ALL
         SELECT child.id, child.public_id
         FROM documents child
         JOIN subtree ON child.parent_document_id = subtree.id
         WHERE child.owner_id = ? AND child.deleted_at IS NOT NULL
       )
       SELECT id, public_id FROM subtree`,
    )
    .bind(ownerId, document.id, ownerId)
    .all<{ id: number; public_id: PublicId }>();
  const ids = (descendants.results ?? []).map((row) => row.id);
  if (ids.length === 0) return null;
  const idsJson = JSON.stringify(ids);

  const results = await db.batch([
    db
      .prepare(
        `WITH targets AS (
           SELECT id FROM documents
           WHERE owner_id = ? AND deleted_at IS NOT NULL
             AND id IN (SELECT value FROM json_each(?))
         )
         DELETE FROM document_collaboration_projections
         WHERE document_id IN (SELECT id FROM targets)`,
      )
      .bind(ownerId, idsJson),
    db
      .prepare(
        `WITH targets AS (
           SELECT id FROM documents
           WHERE owner_id = ? AND deleted_at IS NOT NULL
             AND id IN (SELECT value FROM json_each(?))
         )
         DELETE FROM document_versions
         WHERE owner_id = ? AND document_id IN (SELECT id FROM targets)`,
      )
      .bind(ownerId, idsJson, ownerId),
    db
      .prepare(
        `WITH targets AS (
           SELECT id FROM documents
           WHERE owner_id = ? AND deleted_at IS NOT NULL
             AND id IN (SELECT value FROM json_each(?))
         )
         DELETE FROM notifications
         WHERE document_id IN (SELECT id FROM targets)`,
      )
      .bind(ownerId, idsJson),
    db
      .prepare(
        `WITH targets AS (
           SELECT id FROM documents
           WHERE owner_id = ? AND deleted_at IS NOT NULL
             AND id IN (SELECT value FROM json_each(?))
         )
         DELETE FROM document_members
         WHERE document_id IN (SELECT id FROM targets)`,
      )
      .bind(ownerId, idsJson),
    db
      .prepare(
        `WITH targets AS (
           SELECT id FROM documents
           WHERE owner_id = ? AND deleted_at IS NOT NULL
             AND id IN (SELECT value FROM json_each(?))
         )
         DELETE FROM document_comments
         WHERE document_id IN (SELECT id FROM targets)`,
      )
      .bind(ownerId, idsJson),
    db
      .prepare(
        `WITH targets AS (
           SELECT id FROM documents
           WHERE owner_id = ? AND deleted_at IS NOT NULL
             AND id IN (SELECT value FROM json_each(?))
         )
         DELETE FROM collaboration_tickets
         WHERE document_id IN (SELECT id FROM targets)`,
      )
      .bind(ownerId, idsJson),
    db
      .prepare(
        `WITH targets AS (
           SELECT id FROM documents
           WHERE owner_id = ? AND deleted_at IS NOT NULL
             AND id IN (SELECT value FROM json_each(?))
         )
         DELETE FROM document_attachments
         WHERE owner_id = ? AND document_id IN (SELECT id FROM targets)
         RETURNING object_key`,
      )
      .bind(ownerId, idsJson, ownerId),
    db
      .prepare(
        `DELETE FROM documents
         WHERE owner_id = ? AND deleted_at IS NOT NULL
           AND id IN (SELECT value FROM json_each(?))
         RETURNING public_id`,
      )
      .bind(ownerId, idsJson),
  ]);

  const attachmentResult = results[6] as D1Result<{ object_key: string }>;
  const documentResult = results[7] as D1Result<{ public_id: PublicId }>;
  const objectKeys = (attachmentResult.results ?? []).map((row) => row.object_key);
  const actuallyDeletedIds = (documentResult.results ?? []).map((row) => row.public_id);
  if (actuallyDeletedIds.length === 0) return null;
  return {
    deletedAttachmentCount: objectKeys.length,
    deletedIds: actuallyDeletedIds,
    objectKeys,
  };
}
