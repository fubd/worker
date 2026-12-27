import type { PublicId } from '@/shared/ids';
import type { DocumentPlacement, DocumentSummary } from '@/shared/types';
import { isDocumentInSubtree } from './workspace/document-utils';

export type DocumentDropPlacement = DocumentPlacement | 'inside';

export interface DocumentDropRow {
  id: PublicId;
  top: number;
  height: number;
}

export type SidebarDropTarget =
  | {
      kind: 'document';
      documentId: PublicId;
      placement: DocumentDropPlacement;
    }
  | {
      kind: 'root';
      edge: DocumentPlacement;
    };

export type SidebarDropAction =
  | {
      kind: 'move';
      documentId: PublicId;
      parentId: PublicId | null;
    }
  | {
      kind: 'reorder';
      documentId: PublicId;
      targetId: PublicId;
      placement: DocumentPlacement;
    };

export interface SidebarDropResolution {
  target: SidebarDropTarget;
  action: SidebarDropAction;
}

export interface DocumentDropRules {
  allowReorder: boolean;
  allowNest: boolean;
  allowRoot: boolean;
  sameParentOnly: boolean;
}

export function documentDropPlacement(
  clientY: number,
  top: number,
  height: number,
  canReorder: boolean,
  canNest: boolean,
  previous: DocumentDropPlacement | null = null,
): DocumentDropPlacement | null {
  if (!canReorder) return canNest ? 'inside' : null;
  if (height <= 0) return null;
  const ratio = (clientY - top) / height;
  if (!canNest) {
    if (previous === 'before') return ratio > 0.56 ? 'after' : 'before';
    if (previous === 'after') return ratio < 0.44 ? 'before' : 'after';
    return clientY <= top + height / 2 ? 'before' : 'after';
  }
  // 已进入某个落点区域后扩大保持范围，避免鼠标在 30%/70% 分界线附近轻微抖动时指示器反复切换。
  if (previous === 'before') {
    if (ratio < 0.36) return 'before';
    return ratio > 0.7 ? 'after' : 'inside';
  }
  if (previous === 'inside') {
    if (ratio < 0.24) return 'before';
    return ratio > 0.76 ? 'after' : 'inside';
  }
  if (previous === 'after') {
    if (ratio > 0.64) return 'after';
    return ratio < 0.3 ? 'before' : 'inside';
  }
  if (ratio < 0.3) return 'before';
  if (ratio > 0.7) return 'after';
  return 'inside';
}

export function documentDropRowAt<T extends DocumentDropRow>(
  rows: readonly T[],
  pointerY: number,
  previousId: PublicId | null = null,
): T | null {
  const exact = rows.find((row) => pointerY >= row.top && pointerY <= row.top + row.height);
  if (exact) return exact;

  // 行间只有几像素空隙时保留上一个目标，避免占位让位后落点在两个位置间抖动。
  const previous = previousId ? rows.find((row) => row.id === previousId) : undefined;
  if (previous && pointerY >= previous.top - 8 && pointerY <= previous.top + previous.height + 8) {
    return previous;
  }

  let nearest: T | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    const bottom = row.top + row.height;
    const distance =
      pointerY < row.top ? row.top - pointerY : pointerY > bottom ? pointerY - bottom : 0;
    if (distance < nearestDistance) {
      nearest = row;
      nearestDistance = distance;
    }
  }
  return nearestDistance <= 8 ? nearest : null;
}

export function resolveDocumentDropOnRow({
  source,
  target,
  allDocuments,
  pointerY,
  targetTop,
  targetHeight,
  previousPlacement,
  rules,
}: {
  source: DocumentSummary;
  target: DocumentSummary;
  allDocuments: readonly DocumentSummary[] | ReadonlyMap<PublicId, DocumentSummary>;
  pointerY: number;
  targetTop: number;
  targetHeight: number;
  previousPlacement: DocumentDropPlacement | null;
  rules: DocumentDropRules;
}): SidebarDropResolution | null {
  if (source.id === target.id) return null;
  const targetIsDescendant = isDocumentInSubtree(allDocuments, source.id, target.id);
  const canReorder =
    rules.allowReorder &&
    !targetIsDescendant &&
    source.pinned === target.pinned &&
    source.favorite === target.favorite &&
    (!rules.sameParentOnly || source.parentId === target.parentId);
  const canNest = rules.allowNest && !targetIsDescendant && source.parentId !== target.id;
  if (!canReorder && !canNest) return null;

  const placement = documentDropPlacement(
    pointerY,
    targetTop,
    targetHeight,
    canReorder,
    canNest,
    previousPlacement,
  );
  if (!placement) return null;

  if (placement === 'inside') {
    return {
      target: { kind: 'document', documentId: target.id, placement },
      action: { kind: 'move', documentId: source.id, parentId: target.id },
    };
  }
  return {
    target: { kind: 'document', documentId: target.id, placement },
    action: {
      kind: 'reorder',
      documentId: source.id,
      targetId: target.id,
      placement,
    },
  };
}

export function resolveDocumentDropAtRoot(
  source: DocumentSummary,
  edge: DocumentPlacement,
  allowRoot: boolean,
): SidebarDropResolution | null {
  if (!allowRoot || source.parentId === null) return null;
  return {
    target: { kind: 'root', edge },
    action: { kind: 'move', documentId: source.id, parentId: null },
  };
}
