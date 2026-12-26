import type { PublicId } from '@/shared/ids';
import type { DocumentPlacement, DocumentSummary } from '@/shared/types';
import { compareManualDocuments, insertDocumentInManualOrder } from '../document-utils';

/**
 * 侧栏文档树缓存的纯函数层。
 *
 * 不变量：
 * 1. documents 是当前列表的顶层节点（搜索/收藏等扁平视图除外）；
 * 2. documentChildren[parentId] 只保存已加载的某父节点的直接子节点，undefined 表示尚未加载；
 * 3. 任意节点的 childCount 在 documents 与所有 documentChildren 列表中保持一致；
 * 4. 移动/删除同时影响旧父与新父，不能只改被操作节点所在的列表。
 */
export interface DocumentTreeCache {
  documents: DocumentSummary[];
  documentChildren: Record<PublicId, DocumentSummary[]>;
}

export function findDocumentSummary(
  state: DocumentTreeCache,
  id: PublicId,
): DocumentSummary | null {
  return (
    state.documents.find((item) => item.id === id) ??
    Object.values(state.documentChildren)
      .flat()
      .find((item) => item.id === id) ??
    null
  );
}

export function findParentId(state: DocumentTreeCache, id: PublicId): PublicId | null {
  if (state.documents.some((item) => item.id === id)) return null;
  for (const [parentId, items] of Object.entries(state.documentChildren)) {
    if (items.some((item) => item.id === id)) return parentId as PublicId;
  }
  return null;
}

function adjustItemsChildCount(
  items: DocumentSummary[],
  id: PublicId,
  delta: number,
): DocumentSummary[] {
  return items.map((item) =>
    item.id === id ? { ...item, childCount: Math.max(0, item.childCount + delta) } : item,
  );
}

/** 在所有已缓存列表里同步某个父节点的 childCount。 */
export function adjustChildCount(
  state: DocumentTreeCache,
  parentId: PublicId,
  delta: number,
): DocumentTreeCache {
  if (delta === 0) return { documents: state.documents, documentChildren: state.documentChildren };
  return {
    documents: adjustItemsChildCount(state.documents, parentId, delta),
    documentChildren: Object.fromEntries(
      Object.entries(state.documentChildren).map(([key, items]) => [
        key,
        adjustItemsChildCount(items, parentId, delta),
      ]),
    ),
  };
}

/** 新建/导入/副本成功后，把新节点放进正确父级并同步父节点 childCount。 */
export function addSummaryToTree(
  state: DocumentTreeCache,
  summary: DocumentSummary,
  parentId: PublicId | null,
): DocumentTreeCache {
  if (parentId === null) {
    return {
      documents: insertDocumentInManualOrder(state.documents, summary),
      documentChildren: state.documentChildren,
    };
  }
  const adjusted = adjustChildCount(state, parentId, 1);
  return {
    documents: adjusted.documents,
    documentChildren: {
      ...adjusted.documentChildren,
      [parentId]: insertDocumentInManualOrder(adjusted.documentChildren[parentId] ?? [], summary),
    },
  };
}

/** 移动：从旧父（或根）移除，插入新父（或根），同步旧/新父 childCount。 */
export function moveSummaryInTree(
  state: DocumentTreeCache,
  summary: DocumentSummary,
  parentId: PublicId | null,
): DocumentTreeCache {
  const previousParentId = findParentId(state, summary.id);
  let next: DocumentTreeCache = {
    documents: state.documents.filter((item) => item.id !== summary.id),
    documentChildren: Object.fromEntries(
      Object.entries(state.documentChildren).map(([key, items]) => [
        key,
        items.filter((item) => item.id !== summary.id),
      ]),
    ),
  };
  if (previousParentId !== parentId) {
    if (previousParentId) next = adjustChildCount(next, previousParentId, -1);
    if (parentId) next = adjustChildCount(next, parentId, 1);
  }
  if (parentId === null) {
    return {
      documents: [...next.documents, summary].sort(compareManualDocuments),
      documentChildren: next.documentChildren,
    };
  }
  return {
    documents: next.documents,
    documentChildren: {
      ...next.documentChildren,
      [parentId]: insertDocumentInManualOrder(next.documentChildren[parentId] ?? [], summary),
    },
  };
}

/** 同级排序或跨父级插入到目标前/后，保持 sibling 手动顺序并同步旧/新父 childCount。 */
export function reorderSummaryInTree(
  state: DocumentTreeCache,
  summary: DocumentSummary,
  targetId: PublicId,
  placement: DocumentPlacement,
  parentId: PublicId | null,
): DocumentTreeCache {
  const previousParentId = findParentId(state, summary.id);
  const moveWithin = (items: DocumentSummary[]) => {
    const targetIndex = items.findIndex((item) => item.id === targetId);
    if (targetIndex < 0) {
      return items.some((item) => item.id === summary.id)
        ? items.filter((item) => item.id !== summary.id)
        : items;
    }
    const next = items.filter((item) => item.id !== summary.id);
    const nextTargetIndex = next.findIndex((item) => item.id === targetId);
    next.splice(nextTargetIndex + (placement === 'after' ? 1 : 0), 0, summary);
    return next;
  };
  let next: DocumentTreeCache = {
    documents: moveWithin(state.documents),
    documentChildren: Object.fromEntries(
      Object.entries(state.documentChildren).map(([key, items]) => [key, moveWithin(items)]),
    ),
  };
  if (parentId) {
    next = {
      documents: next.documents,
      documentChildren: {
        ...next.documentChildren,
        [parentId]: moveWithin(next.documentChildren[parentId] ?? []),
      },
    };
  }
  if (previousParentId !== parentId) {
    if (previousParentId) next = adjustChildCount(next, previousParentId, -1);
    if (parentId) next = adjustChildCount(next, parentId, 1);
  }
  return next;
}

/** 删除（含级联 deletedIds）：移除节点与对应子树缓存，并同步各父节点 childCount。 */
export function removeSummariesFromTree(
  state: DocumentTreeCache,
  deletedIds: ReadonlySet<PublicId>,
): DocumentTreeCache {
  const allBefore = new Map<PublicId, DocumentSummary>();
  for (const item of state.documents) allBefore.set(item.id, item);
  for (const items of Object.values(state.documentChildren)) {
    for (const item of items) allBefore.set(item.id, item);
  }
  const removedByParent = new Map<PublicId, number>();
  for (const id of deletedIds) {
    const parentId = allBefore.get(id)?.parentId;
    if (!parentId) continue;
    removedByParent.set(parentId, (removedByParent.get(parentId) ?? 0) + 1);
  }
  const decrement = (items: DocumentSummary[]) =>
    items.map((item) => {
      const removed = removedByParent.get(item.id) ?? 0;
      return removed > 0 && item.childCount > 0
        ? { ...item, childCount: Math.max(0, item.childCount - removed) }
        : item;
    });
  const documentChildren = Object.fromEntries(
    Object.entries(state.documentChildren)
      .filter(([parentId]) => !deletedIds.has(parentId as PublicId))
      .map(([parentId, items]) => [
        parentId,
        decrement(items.filter((item) => !deletedIds.has(item.id))),
      ]),
  );
  return {
    documents: decrement(state.documents.filter((item) => !deletedIds.has(item.id))),
    documentChildren,
  };
}

/**
 * 合并 workspace 刷新的部分树：
 * - 服务端返回的父级键权威覆盖旧缓存（包括空数组）；
 * - 响应未覆盖的其他展开分支保留缓存，避免删除非活动分支子文档时整棵树瞬间消失；
 * - 根分支已不存在的缓存与展开状态被清理。
 */
export function mergeWorkspaceTree(
  state: DocumentTreeCache,
  incomingDocuments: DocumentSummary[],
  incomingChildren: Record<PublicId, DocumentSummary[]>,
): DocumentTreeCache {
  const documentChildren: Record<PublicId, DocumentSummary[]> = { ...state.documentChildren };
  for (const [parentId, items] of Object.entries(incomingChildren)) {
    documentChildren[parentId as PublicId] = items;
  }
  const rootIds = new Set(incomingDocuments.map((document) => document.id));
  const parentByChild = new Map<PublicId, PublicId>();
  for (const [parentId, items] of Object.entries(state.documentChildren)) {
    for (const item of items) parentByChild.set(item.id, parentId as PublicId);
  }
  for (const key of Object.keys(documentChildren)) {
    if (Object.hasOwn(incomingChildren, key) || rootIds.has(key as PublicId)) continue;
    let current: PublicId | undefined = key as PublicId;
    const visited = new Set<PublicId>();
    let hasLiveRoot = false;
    while (current && !visited.has(current)) {
      visited.add(current);
      const parentId = parentByChild.get(current);
      if (!parentId) break;
      if (rootIds.has(parentId)) {
        hasLiveRoot = true;
        break;
      }
      current = parentId;
    }
    if (!hasLiveRoot) delete documentChildren[key as PublicId];
  }
  return { documents: incomingDocuments, documentChildren };
}
