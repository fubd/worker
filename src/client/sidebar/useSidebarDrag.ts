import { useState, type DragEvent as ReactDragEvent } from 'react';
import { flushSync } from 'react-dom';

import type { PublicId } from '@/shared/ids';
import type { DocumentPlacement, DocumentSummary, FolderSummary } from '@/shared/types';
import { isFolderInSubtree } from '../folder-utils';
import {
  beginSidebarDrag,
  readSidebarDrag,
  type DocumentDropPlacement,
  type SidebarDragPayload,
} from '../sidebar-drag';

interface SidebarDragOptions {
  documentChildren: Record<PublicId, DocumentSummary[]>;
  documents: DocumentSummary[];
  folders: FolderSummary[];
  onMoveDocumentToParent: (
    document: DocumentSummary,
    folderId: PublicId | null,
    parentId: PublicId | null,
  ) => void;
  onMoveFolder: (folder: FolderSummary, parentId: PublicId | null) => void;
  onReorderDocument: (
    document: DocumentSummary,
    target: DocumentSummary,
    placement: DocumentPlacement,
  ) => void;
}

export function useSidebarDrag({
  documentChildren,
  documents,
  folders,
  onMoveDocumentToParent,
  onMoveFolder,
  onReorderDocument,
}: SidebarDragOptions) {
  const [draggingItem, setDraggingItem] = useState<SidebarDragPayload | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [documentDropTarget, setDocumentDropTarget] = useState<{
    documentId: PublicId;
    placement: DocumentDropPlacement;
  } | null>(null);
  const findDocument = (id: PublicId) =>
    [...documents, ...Object.values(documentChildren).flat()].find(
      (document) => document.id === id,
    );
  const isDocumentInSubtree = (rootId: PublicId, candidateId: PublicId) => {
    const pending = [rootId];
    const visited = new Set<PublicId>();
    while (pending.length > 0) {
      const current = pending.pop();
      if (!current || visited.has(current)) continue;
      if (current === candidateId) return true;
      visited.add(current);
      pending.push(...(documentChildren[current] ?? []).map((document) => document.id));
    }
    return false;
  };

  const beginDrag = (event: ReactDragEvent<HTMLElement>, payload: SidebarDragPayload) => {
    flushSync(() => setDraggingItem(payload));
    beginSidebarDrag(event, payload);
  };

  const resetDrag = () => {
    setDraggingItem(null);
    setDropTargetId(null);
    setDocumentDropTarget(null);
  };

  const finishDrop = (event: ReactDragEvent<HTMLElement>, parentId: PublicId | null) => {
    const drag = readSidebarDrag(event) ?? draggingItem;
    resetDrag();
    if (!drag) return;

    if (drag.kind === 'document') {
      const document = findDocument(drag.id);
      if (document && (document.folderId !== parentId || document.parentId !== null)) {
        onMoveDocumentToParent(document, parentId, null);
      }
      return;
    }

    const folder = folders.find((item) => item.id === drag.id);
    if (
      !folder ||
      folder.parentId === parentId ||
      (parentId !== null &&
        (parentId === folder.id || isFolderInSubtree(folders, parentId, folder.id)))
    ) {
      return;
    }
    onMoveFolder(folder, parentId);
  };

  const handleDragOverTarget = (targetId: string) => {
    setDocumentDropTarget(null);
    if (dropTargetId !== targetId) setDropTargetId(targetId);
  };

  const handleDragLeaveTarget = (targetId: string) => {
    setDropTargetId((current) => (current === targetId ? null : current));
  };

  const handleDocumentDragOver = (documentId: PublicId, placement: DocumentDropPlacement) => {
    setDropTargetId(null);
    setDocumentDropTarget((current) =>
      current?.documentId === documentId && current.placement === placement
        ? current
        : { documentId, placement },
    );
  };

  const handleDocumentDragLeave = (documentId: PublicId) => {
    setDocumentDropTarget((current) => (current?.documentId === documentId ? null : current));
  };

  const finishDocumentDrop = (
    event: ReactDragEvent<HTMLElement>,
    target: DocumentSummary,
    placement: DocumentDropPlacement,
  ) => {
    const drag = readSidebarDrag(event) ?? draggingItem;
    resetDrag();
    if (drag?.kind !== 'document' || drag.id === target.id) return;
    const source = findDocument(drag.id);
    if (!source) return;
    if (placement === 'inside') {
      if (isDocumentInSubtree(source.id, target.id)) return;
      onMoveDocumentToParent(source, target.folderId, target.id);
      return;
    }
    if (
      source.folderId !== target.folderId ||
      source.parentId !== target.parentId ||
      source.pinned !== target.pinned ||
      source.favorite !== target.favorite
    ) {
      return;
    }
    onReorderDocument(source, target, placement);
  };

  return {
    beginDrag,
    documentDropTarget,
    draggingItem,
    dropTargetId,
    finishDocumentDrop,
    finishDrop,
    handleDocumentDragLeave,
    handleDocumentDragOver,
    handleDragLeaveTarget,
    handleDragOverTarget,
    resetDrag,
  };
}
