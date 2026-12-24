import { useEffect, useRef, useState, type DragEvent as ReactDragEvent } from 'react';
import { flushSync } from 'react-dom';

import type { PublicId } from '@/shared/ids';
import type { DocumentPlacement, DocumentSummary, FolderSummary } from '@/shared/types';
import { isFolderInSubtree } from '../folder-utils';
import { isDocumentInSubtree } from '../workspace/document-utils';
import {
  beginSidebarDrag,
  getSidebarDragGapRect,
  readSidebarDrag,
  removeSidebarDragLayer,
  settleSidebarDrag,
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
  ) => Promise<void> | void;
  onMoveFolder: (folder: FolderSummary, parentId: PublicId | null) => Promise<void> | void;
  onReorderDocument: (
    document: DocumentSummary,
    target: DocumentSummary,
    placement: DocumentPlacement,
  ) => Promise<void> | void;
}

interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

function documentRowRect(id: PublicId): RectLike | null {
  const item = document.querySelector<HTMLElement>(`[data-document-id="${id}"]`);
  const row = item?.querySelector<HTMLElement>(':scope > .swan-sidebar-doc') ?? item;
  return row?.getBoundingClientRect() ?? null;
}

function folderRowRect(id: PublicId): RectLike | null {
  const item = document.querySelector<HTMLElement>(`[data-folder-id="${id}"]`);
  const row = item?.querySelector<HTMLElement>('.swan-folder-row') ?? item;
  return row?.getBoundingClientRect() ?? null;
}

function rootDropRect(): RectLike | null {
  const indicator = document.querySelector<HTMLElement>('.swan-root-drop-indicator');
  if (indicator) return indicator.getBoundingClientRect();
  const root = document.querySelector<HTMLElement>('.swan-sidebar-root-documents');
  if (!root) return null;
  const rect = root.getBoundingClientRect();
  return { left: rect.left, top: rect.bottom, width: rect.width, height: 0 };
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
  const droppingRef = useRef(false);
  const pendingDocumentDropRef = useRef<{
    target: DocumentSummary;
    placement: DocumentDropPlacement;
  } | null>(null);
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
    droppingRef.current = false;
    pendingDocumentDropRef.current = null;
    flushSync(() => setDraggingItem(payload));
    beginSidebarDrag(event, payload);
  };

  const resetDrag = () => {
    pendingDocumentDropRef.current = null;
    setDraggingItem(null);
    setDropTargetId(null);
  };

  const handleDragEnd = () => {
    if (droppingRef.current) return;
    removeSidebarDragLayer();
    resetDrag();
  };

  const finishDrop = async (event: ReactDragEvent<HTMLElement>, parentId: PublicId | null) => {
    const drag = readSidebarDrag(event) ?? draggingItem;
    if (!drag) {
      handleDragEnd();
      return;
    }

    if (drag.kind === 'document') {
      const document = findDocument(drag.id);
      if (!document || (document.folderId === parentId && document.parentId === null)) {
        handleDragEnd();
        return;
      }
      droppingRef.current = true;
      await settleSidebarDrag(rootDropRect());
      const action = Promise.resolve(onMoveDocumentToParent(document, parentId, null));
      removeSidebarDragLayer();
      resetDrag();
      droppingRef.current = false;
      await action;
      return;
    }

    const folder = folders.find((item) => item.id === drag.id);
    if (
      !folder ||
      folder.parentId === parentId ||
      (parentId !== null &&
        (parentId === folder.id || isFolderInSubtree(folders, parentId, folder.id)))
    ) {
      handleDragEnd();
      return;
    }
    droppingRef.current = true;
    await settleSidebarDrag(parentId ? folderRowRect(parentId) : rootDropRect());
    const action = Promise.resolve(onMoveFolder(folder, parentId));
    removeSidebarDragLayer();
    resetDrag();
    droppingRef.current = false;
    await action;
  };

  const handleDragOverTarget = (targetId: string) => {
    if (dropTargetId !== targetId) setDropTargetId(targetId);
  };

  const rememberDocumentDrop = (
    target: DocumentSummary,
    placement: DocumentDropPlacement | null,
  ) => {
    pendingDocumentDropRef.current = placement ? { target, placement } : null;
  };

  const handleDragLeaveTarget = (targetId?: string) => {
    setDropTargetId((current) => (targetId === undefined || current === targetId ? null : current));
  };

  const finishDocumentDrop = async (
    event: ReactDragEvent<HTMLElement>,
    target: DocumentSummary,
    placement: DocumentDropPlacement,
  ) => {
    const drag = readSidebarDrag(event) ?? draggingItem;
    if (drag?.kind !== 'document' || drag.id === target.id) {
      handleDragEnd();
      return;
    }
    const source = findDocument(drag.id);
    if (!source) {
      handleDragEnd();
      return;
    }
    let settleRect: RectLike | null;
    let action: () => Promise<void> | void;
    if (placement === 'inside') {
      if (isDocumentInSubtree(allDocuments, source.id, target.id)) {
        handleDragEnd();
        return;
      }
      settleRect = documentRowRect(target.id);
      action = () => onMoveDocumentToParent(source, target.folderId, target.id);
    } else {
      if (
        isDocumentInSubtree(allDocuments, source.id, target.id) ||
        source.pinned !== target.pinned ||
        source.favorite !== target.favorite
      ) {
        handleDragEnd();
        return;
      }
      settleRect = getSidebarDragGapRect() ?? documentRowRect(target.id);
      action = () => onReorderDocument(source, target, placement);
    }
    droppingRef.current = true;
    await settleSidebarDrag(settleRect);
    const actionPromise = Promise.resolve(action());
    removeSidebarDragLayer();
    resetDrag();
    droppingRef.current = false;
    await actionPromise;
  };

  const finishPendingDocumentDrop = (event: ReactDragEvent<HTMLElement>) => {
    const pending = pendingDocumentDropRef.current;
    if (!pending) {
      handleDragEnd();
      return Promise.resolve();
    }
    return finishDocumentDrop(event, pending.target, pending.placement);
  };

  return {
    beginDrag,
    draggingItem,
    dropTargetId,
    finishDocumentDrop,
    finishDrop,
    finishPendingDocumentDrop,
    hasPendingDocumentDrop: () => pendingDocumentDropRef.current !== null,
    handleDragLeaveTarget,
    handleDragOverTarget,
    handleDragEnd,
    rememberDocumentDrop,
  };
}
