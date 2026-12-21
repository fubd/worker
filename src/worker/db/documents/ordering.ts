import type { D1Queryable } from '../../types';
import type { PublicId } from '../../../shared/ids';
import type { DocumentPlacement, DocumentRecord } from '../../../shared/types';
import { getDocument } from './queries';

interface ReorderDocumentRow {
  id: number;
  public_id: PublicId;
  folder_id: number | null;
  parent_document_id: number | null;
  is_pinned: number;
  is_favorite: number;
}

interface ScopeDocumentRow {
  public_id: PublicId;
  sort_order: number;
}

/**
 * 把文档移动到目标文档前后；跨分组或跨父文档时，位置和顺序在同一次更新中完成。
 * 使用稀疏小数位置；移动带子文档的节点时，子树会一起切换到目标分组。
 */
export async function reorderDocument(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
  targetId: PublicId,
  placement: DocumentPlacement,
): Promise<{ document: DocumentRecord; locationChanged: boolean } | null> {
  if (id === targetId) return null;

  const documents = await db
    .prepare(
      `SELECT id, public_id, folder_id, parent_document_id, is_pinned, is_favorite
       FROM documents
       WHERE owner_id = ? AND deleted_at IS NULL AND public_id IN (?, ?)`,
    )
    .bind(ownerId, id, targetId)
    .all<ReorderDocumentRow>();
  const source = documents.results?.find((document) => document.public_id === id);
  const target = documents.results?.find((document) => document.public_id === targetId);
  if (!source || !target) return null;
  if (source.is_pinned !== target.is_pinned || source.is_favorite !== target.is_favorite) {
    return null;
  }

  if (target.parent_document_id !== null) {
    const cycle = await db
      .prepare(
        `WITH RECURSIVE subtree(id) AS (
           SELECT id FROM documents
           WHERE owner_id = ? AND id = ?
           UNION ALL
           SELECT child.id
           FROM documents child
           JOIN subtree ON child.parent_document_id = subtree.id
           WHERE child.owner_id = ?
         )
         SELECT 1 AS found FROM subtree WHERE id = ? LIMIT 1`,
      )
      .bind(ownerId, source.id, ownerId, target.parent_document_id)
      .first<{ found: number }>();
    if (cycle) return null;
  }

  const scopeConditions = [
    'owner_id = ?',
    'deleted_at IS NULL',
    target.folder_id === null ? 'folder_id IS NULL' : 'folder_id = ?',
    target.parent_document_id === null ? 'parent_document_id IS NULL' : 'parent_document_id = ?',
    'is_pinned = ?',
    'is_favorite = ?',
  ];
  const scopeParams: unknown[] = [ownerId];
  if (target.folder_id !== null) scopeParams.push(target.folder_id);
  if (target.parent_document_id !== null) scopeParams.push(target.parent_document_id);
  scopeParams.push(target.is_pinned, target.is_favorite);

  const scope = await db
    .prepare(
      `SELECT public_id, sort_order
       FROM documents
       WHERE ${scopeConditions.join(' AND ')}
       ORDER BY sort_order ASC, updated_at DESC, id DESC`,
    )
    .bind(...scopeParams)
    .all<ScopeDocumentRow>();
  const siblings = scope.results ?? [];
  const targetIndex = siblings.findIndex((document) => document.public_id === targetId);
  if (targetIndex < 0) return null;

  const remaining = siblings.filter((document) => document.public_id !== id);
  const remainingTargetIndex = remaining.findIndex((document) => document.public_id === targetId);
  // 先摘除源再定位目标：源在目标之前时，目标下标已经左移。
  // 例如 A、C、B 中把 C 放到 A 后面，仍得到 A、C、B，避免按原始下标重复加一。
  const insertionIndex = remainingTargetIndex + (placement === 'after' ? 1 : 0);
  const previous = remaining[insertionIndex - 1];
  const next = remaining[insertionIndex];

  let sortOrder: number;
  if (!previous && !next) {
    sortOrder = 1024;
  } else if (!previous) {
    sortOrder = next.sort_order - 1024;
  } else if (!next) {
    sortOrder = previous.sort_order + 1024;
  } else {
    sortOrder = (previous.sort_order + next.sort_order) / 2;
  }
  if (
    !Number.isFinite(sortOrder) ||
    (previous && sortOrder <= previous.sort_order) ||
    (next && sortOrder >= next.sort_order)
  ) {
    return null;
  }

  const moved = await db
    .prepare(
      `WITH RECURSIVE subtree(id) AS (
         SELECT id FROM documents
         WHERE owner_id = ? AND id = ? AND deleted_at IS NULL
         UNION ALL
         SELECT child.id
         FROM documents child
         JOIN subtree ON child.parent_document_id = subtree.id
         WHERE child.owner_id = ? AND child.deleted_at IS NULL
       )
       UPDATE documents
       SET folder_id = ?,
           parent_document_id = CASE
             WHEN id = ? THEN ?
             ELSE parent_document_id
           END,
           sort_order = CASE
             WHEN id = ? THEN ?
             ELSE sort_order
           END
       WHERE owner_id = ? AND deleted_at IS NULL
         AND id IN (SELECT id FROM subtree)
       RETURNING public_id`,
    )
    .bind(
      ownerId,
      source.id,
      ownerId,
      target.folder_id,
      source.id,
      target.parent_document_id,
      source.id,
      sortOrder,
      ownerId,
    )
    .run();
  if ((moved.meta.changes ?? 0) === 0) return null;
  const document = await getDocument(db, ownerId, id);
  if (!document) return null;
  return {
    document,
    locationChanged:
      source.folder_id !== target.folder_id ||
      source.parent_document_id !== target.parent_document_id,
  };
}
