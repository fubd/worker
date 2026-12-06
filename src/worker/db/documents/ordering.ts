import type { D1Queryable } from '../../types';
import type { PublicId } from '../../../shared/ids';
import type { DocumentPlacement } from '../../../shared/types';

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
 * 只在同一可见顺序范围内重排：同分组、同父文档、同置顶和收藏状态。
 * 使用稀疏小数位置，一次拖动只更新源文档，避免每次重排整段列表。
 */
export async function reorderDocument(
  db: D1Queryable,
  ownerId: number,
  id: PublicId,
  targetId: PublicId,
  placement: DocumentPlacement,
): Promise<boolean> {
  if (id === targetId) return false;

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
  if (!source || !target) return false;
  if (
    source.folder_id !== target.folder_id ||
    source.parent_document_id !== target.parent_document_id ||
    source.is_pinned !== target.is_pinned ||
    source.is_favorite !== target.is_favorite
  ) {
    return false;
  }

  const scopeConditions = [
    'owner_id = ?',
    'deleted_at IS NULL',
    source.folder_id === null ? 'folder_id IS NULL' : 'folder_id = ?',
    source.parent_document_id === null ? 'parent_document_id IS NULL' : 'parent_document_id = ?',
    'is_pinned = ?',
    'is_favorite = ?',
  ];
  const scopeParams: unknown[] = [ownerId];
  if (source.folder_id !== null) scopeParams.push(source.folder_id);
  if (source.parent_document_id !== null) scopeParams.push(source.parent_document_id);
  scopeParams.push(source.is_pinned, source.is_favorite);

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
  if (targetIndex < 0) return false;

  const remaining = siblings.filter((document) => document.public_id !== id);
  const remainingTargetIndex = remaining.findIndex((document) => document.public_id === targetId);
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
    return false;
  }

  const result = await db
    .prepare(
      `UPDATE documents
       SET sort_order = ?
       WHERE ${scopeConditions.join(' AND ')} AND public_id = ?`,
    )
    .bind(sortOrder, ...scopeParams, id)
    .run();
  return (result.meta.changes ?? 0) > 0;
}
