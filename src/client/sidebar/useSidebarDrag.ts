import { useEffect, useState, type DragEvent as ReactDragEvent } from 'react';
import { flushSync } from 'react-dom';

import type { PublicId } from '@/shared/ids';
import type { DocumentPlacement, DocumentSummary, FolderSummary } from '@/shared/types';
import { isFolderInSubtree } from '../folder-utils';
import { isDocumentInSubtree } from '../workspace/document-utils';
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
  const allDocuments = [...documents, ...Object.values(documentChildren).flat()];
  const findDocument = (id: PublicId) => allDocuments.find((document) => document.id === id);

  useEffect(() => {
    if (!draggingItem) return;
    let pointerX = 0;
    let pointerY = 0;
    const trackPointer = (event: DragEvent) => {
      pointerX = event.clientX;
      pointerY = event.clientY;
    };
    let frame = 0;
    const tick = () => {
      const scroller = document.querySelector<HTMLElement>('.swan-sidebar-scroll');
      if (scroller && pointerX >= 0) {
        const rect = scroller.getBoundingClientRect();
        if (
          pointerX >= rect.left &&
          pointerX <= rect.right &&
          pointerY >= rect.top &&
          pointerY <= rect.bottom
        ) {
          const edge = Math.min(48, rect.height / 4);
          let delta = 0;
          if (pointerY < rect.top + edge) {
            delta = -Math.ceil(((rect.top + edge - pointerY) / edge) * 10);
          } else if (pointerY > rect.bottom - edge) {
            delta = Math.ceil(((pointerY - (rect.bottom - edge)) / edge) * 10);
          }
          if (delta !== 0) {
            const maxScroll = scroller.scrollHeight - scroller.clientHeight;
            const next = Math.min(Math.max(scroller.scrollTop + delta, 0), maxScroll);
            if (next !== scroller.scrollTop) scroller.scrollTop = next;
          }
        }
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    window.addEventListener('dragover', trackPointer, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('dragover', trackPointer, true);
    };
  }, [draggingItem]);

  const beginDrag = (event: ReactDragEvent<HTMLElement>, payload: SidebarDragPayload) => {
    flushSync(() => setDraggingItem(payload));
    beginSidebarDrag(event, payload);
  };

  const resetDrag = () => {
    setDraggingItem(null);
    setDropTargetId(null);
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
    if (dropTargetId !== targetId) setDropTargetId(targetId);
  };

  const handleDragLeaveTarget = (targetId: string) => {
    setDropTargetId((current) => (current === targetId ? null : current));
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
      if (isDocumentInSubtree(allDocuments, source.id, target.id)) {
        return;
      }
      onMoveDocumentToParent(source, target.folderId, target.id);
      return;
    }
    if (
      isDocumentInSubtree(allDocuments, source.id, target.id) ||
      source.pinned !== target.pinned ||
      source.favorite !== target.favorite
    ) {
      return;
    }
    onReorderDocument(source, target, placement);
  };

  return {
    beginDrag,
    draggingItem,
    dropTargetId,
    finishDocumentDrop,
    finishDrop,
    handleDragLeaveTarget,
    handleDragOverTarget,
    resetDrag,
  };
}
