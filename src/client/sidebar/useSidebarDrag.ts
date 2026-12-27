import { useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent } from 'react';
import { flushSync } from 'react-dom';

import type { PublicId } from '@/shared/ids';
import type { DocumentSummary } from '@/shared/types';
import {
  documentDropRowAt,
  resolveDocumentDropAtRoot,
  resolveDocumentDropOnRow,
  type DocumentDropRow,
  type DocumentDropRules,
  type SidebarDropResolution,
  type SidebarDropTarget,
} from '../document-drop-zone';
import {
  beginSidebarDrag,
  type SidebarDragLayer,
  type SidebarDragPayload,
  type SidebarDragRect,
} from '../sidebar-drag';
import type { DocumentView } from '../workspace-utils';

const EXPAND_INTENT_MS = 320;
const PREPARE_CHILDREN_INTENT_MS = 100;
const ROOT_BOTTOM_GAP = 4;

interface SidebarDragOptions {
  view: DocumentView;
  hasSearch: boolean;
  documentChildren: Record<PublicId, DocumentSummary[]>;
  documents: DocumentSummary[];
  expandedDocumentIds: ReadonlySet<PublicId>;
  onMoveDocumentToParent: (
    document: DocumentSummary,
    parentId: PublicId | null,
  ) => Promise<void> | void;
  onReorderDocument: (
    document: DocumentSummary,
    target: DocumentSummary,
    placement: 'before' | 'after',
  ) => Promise<void> | void;
  onToggleDocumentExpanded: (documentId: PublicId) => void;
  onPrepareDocumentChildren: (documentId: PublicId) => void;
}

interface DragRowLayout extends DocumentDropRow {
  element: HTMLElement;
  left: number;
  width: number;
}

interface DragLayout {
  scroller: HTMLElement;
  viewport: SidebarDragRect;
  headerHeight: number;
  rootBottom: number;
  rows: DragRowLayout[];
}

interface SidebarDragSession {
  payload: SidebarDragPayload;
  layer: SidebarDragLayer;
  layout: DragLayout;
  pointer: { clientX: number; clientY: number } | null;
  target: SidebarDropResolution | null;
  prepareTimer: number | null;
  prepareTargetId: PublicId | null;
  expandTimer: number | null;
  expandTargetId: PublicId | null;
}

interface DragState {
  draggingItem: SidebarDragPayload | null;
  dropTarget: SidebarDropTarget | null;
}

const EMPTY_DRAG_STATE: DragState = {
  draggingItem: null,
  dropTarget: null,
};

function collectDocuments(
  documents: readonly DocumentSummary[],
  documentChildren: Record<PublicId, DocumentSummary[]>,
): Map<PublicId, DocumentSummary> {
  const byId = new Map<PublicId, DocumentSummary>();
  for (const item of documents) byId.set(item.id, item);
  for (const items of Object.values(documentChildren)) {
    for (const item of items) byId.set(item.id, item);
  }
  return byId;
}

function dropRules(options: SidebarDragOptions): DocumentDropRules {
  const allowReorder =
    !options.hasSearch && (options.view === 'documents' || options.view === 'favorites');
  return {
    allowReorder,
    allowNest: !options.hasSearch && options.view === 'documents',
    allowRoot: !options.hasSearch && options.view === 'documents',
    sameParentOnly: options.view === 'favorites',
  };
}

function getUntransformedRect(element: HTMLElement): SidebarDragRect {
  const rect = element.getBoundingClientRect();
  const transform = window.getComputedStyle(element).transform;
  const translateY = transform && transform !== 'none' ? new DOMMatrixReadOnly(transform).m42 : 0;
  return {
    left: rect.left,
    top: rect.top - translateY,
    width: rect.width,
    height: rect.height,
  };
}

function captureSidebarDragLayout(scroller: HTMLElement): DragLayout | null {
  const viewport = scroller.getBoundingClientRect();
  const header = scroller.querySelector<HTMLElement>(':scope > .swan-sidebar-section-head');
  const root = scroller.querySelector<HTMLElement>('.swan-sidebar-root-documents');
  if (!header || !root) return null;

  const scrollTop = scroller.scrollTop;
  const rows = [...root.querySelectorAll<HTMLElement>('.swan-sidebar-doc-item[data-document-id]')]
    .map((element): DragRowLayout | null => {
      const id = element.dataset.documentId as PublicId | undefined;
      if (!id) return null;
      const row = element.querySelector<HTMLElement>(':scope > .swan-sidebar-doc') ?? element;
      const rect = getUntransformedRect(row);
      return {
        id,
        top: rect.top + scrollTop,
        height: rect.height,
        left: rect.left,
        width: rect.width,
        element,
      };
    })
    .filter((row): row is DragRowLayout => row !== null)
    .sort((left, right) => left.top - right.top);
  if (rows.length === 0) return null;

  return {
    scroller,
    viewport: {
      left: viewport.left,
      top: viewport.top,
      width: viewport.width,
      height: viewport.height,
    },
    headerHeight: header.getBoundingClientRect().height,
    rootBottom: rows.reduce((bottom, row) => Math.max(bottom, row.top + row.height), -Infinity),
    rows,
  };
}

function sameDropTarget(left: SidebarDropTarget | null, right: SidebarDropTarget | null) {
  if (!left || !right) return left === right;
  if (left.kind !== right.kind) return false;
  if (left.kind === 'root' && right.kind === 'root') return left.edge === right.edge;
  return (
    left.kind === 'document' &&
    right.kind === 'document' &&
    left.documentId === right.documentId &&
    left.placement === right.placement
  );
}

function clearExpandTimer(session: SidebarDragSession) {
  session.expandTargetId = null;
  if (session.expandTimer === null) return;
  window.clearTimeout(session.expandTimer);
  session.expandTimer = null;
}

function clearPrepareTimer(session: SidebarDragSession) {
  session.prepareTargetId = null;
  if (session.prepareTimer === null) return;
  window.clearTimeout(session.prepareTimer);
  session.prepareTimer = null;
}

function resolveTargetAtPointer(
  session: SidebarDragSession,
  options: SidebarDragOptions,
  allDocuments: ReadonlyMap<PublicId, DocumentSummary>,
  clientX: number,
  clientY: number,
): SidebarDropResolution | null {
  const { viewport, scroller } = session.layout;
  if (
    clientX < viewport.left ||
    clientX > viewport.left + viewport.width ||
    clientY < viewport.top ||
    clientY > viewport.top + viewport.height
  ) {
    return null;
  }

  const source = allDocuments.get(session.payload.id);
  if (!source) return null;
  const rules = dropRules(options);

  if (clientY <= viewport.top + session.layout.headerHeight) {
    return resolveDocumentDropAtRoot(source, 'before', rules.allowRoot);
  }

  const contentY = clientY + scroller.scrollTop;
  if (contentY >= session.layout.rootBottom + ROOT_BOTTOM_GAP) {
    return resolveDocumentDropAtRoot(source, 'after', rules.allowRoot);
  }

  const previousTarget = session.target?.target;
  const previousDocument = previousTarget?.kind === 'document' ? previousTarget.documentId : null;
  const row = documentDropRowAt(session.layout.rows, contentY, previousDocument);
  if (!row) return null;
  const target = allDocuments.get(row.id);
  if (!target) return null;

  const previousPlacement =
    previousTarget?.kind === 'document' && previousTarget.documentId === row.id
      ? previousTarget.placement
      : null;
  return resolveDocumentDropOnRow({
    source,
    target,
    allDocuments,
    pointerY: contentY,
    targetTop: row.top,
    targetHeight: row.height,
    previousPlacement,
    rules,
  });
}

function rowRect(session: SidebarDragSession, row: DragRowLayout): SidebarDragRect {
  return {
    left: row.left,
    top: row.top - session.layout.scroller.scrollTop,
    width: row.width,
    height: row.height,
  };
}

function rootDropRect(
  session: SidebarDragSession,
  edge: 'before' | 'after',
): SidebarDragRect | null {
  const indicator = session.layout.scroller.querySelector<HTMLElement>('.swan-root-drop-indicator');
  if (indicator) return indicator.getBoundingClientRect();
  const root = session.layout.scroller.querySelector<HTMLElement>('.swan-sidebar-root-documents');
  if (!root) return null;
  const rect = root.getBoundingClientRect();
  return edge === 'before'
    ? { left: rect.left, top: rect.top, width: rect.width, height: 0 }
    : { left: rect.left, top: rect.bottom, width: rect.width, height: 0 };
}

function settleRectFor(
  session: SidebarDragSession,
  resolution: SidebarDropResolution,
): SidebarDragRect | null {
  if (resolution.target.kind === 'root') {
    return rootDropRect(session, resolution.target.edge);
  }
  const documentId = resolution.target.documentId;
  const row = session.layout.rows.find((candidate) => candidate.id === documentId);
  if (!row) return null;
  if (resolution.target.placement === 'inside') return rowRect(session, row);
  return session.layer.getGapRect() ?? rowRect(session, row);
}

export function useSidebarDrag(options: SidebarDragOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const allDocuments = useMemo(
    () => collectDocuments(options.documents, options.documentChildren),
    [options.documents, options.documentChildren],
  );
  const allDocumentsRef = useRef(allDocuments);
  allDocumentsRef.current = allDocuments;
  const [dragState, setDragState] = useState<DragState>(EMPTY_DRAG_STATE);
  const sessionRef = useRef<SidebarDragSession | null>(null);
  const droppingRef = useRef(false);
  const refreshLayoutRef = useRef<(session: SidebarDragSession) => void>(() => {});
  const updateTargetFromPointerRef = useRef<
    (session: SidebarDragSession, clientX: number, clientY: number) => SidebarDropResolution | null
  >(() => null);

  const refreshLayout = (session: SidebarDragSession) => {
    const layout = captureSidebarDragLayout(session.layout.scroller);
    if (!layout) return;
    session.layout = layout;
    if (session.pointer) {
      updateTargetFromPointer(session, session.pointer.clientX, session.pointer.clientY);
    }
  };

  const applyTarget = (session: SidebarDragSession, resolution: SidebarDropResolution | null) => {
    const target = resolution?.target ?? null;
    const changed = !sameDropTarget(session.target?.target ?? null, target);
    session.target = resolution;

    if (target?.kind === 'document' && target.placement !== 'inside') {
      const row = session.layout.rows.find((candidate) => candidate.id === target.documentId);
      if (row) session.layer.updatePlaceholder(row.element, target.placement);
      else session.layer.clearPlaceholder();
    } else {
      session.layer.clearPlaceholder();
    }

    const expanded = optionsRef.current.expandedDocumentIds;
    const insideId =
      target?.kind === 'document' && target.placement === 'inside' ? target.documentId : null;
    const insideTarget = insideId ? allDocumentsRef.current.get(insideId) : null;
    const shouldExpand =
      insideId && insideTarget && insideTarget.childCount > 0 && !expanded.has(insideId);
    const expandTargetId = shouldExpand ? insideId : null;
    if (session.expandTargetId !== expandTargetId) {
      clearExpandTimer(session);
      clearPrepareTimer(session);
      session.expandTargetId = expandTargetId;
      if (expandTargetId) {
        if (optionsRef.current.documentChildren[expandTargetId] === undefined) {
          session.prepareTargetId = expandTargetId;
          session.prepareTimer = window.setTimeout(() => {
            session.prepareTimer = null;
            if (sessionRef.current !== session || session.prepareTargetId !== expandTargetId) {
              return;
            }
            const current = session.target?.target;
            if (
              current?.kind !== 'document' ||
              current.documentId !== expandTargetId ||
              current.placement !== 'inside'
            ) {
              return;
            }
            optionsRef.current.onPrepareDocumentChildren(expandTargetId);
          }, PREPARE_CHILDREN_INTENT_MS);
        }
        session.expandTimer = window.setTimeout(() => {
          session.expandTimer = null;
          if (sessionRef.current !== session) return;
          const current = session.target?.target;
          if (
            current?.kind !== 'document' ||
            current.documentId !== expandTargetId ||
            current.placement !== 'inside'
          ) {
            return;
          }
          flushSync(() => optionsRef.current.onToggleDocumentExpanded(expandTargetId));
          refreshLayout(session);
        }, EXPAND_INTENT_MS);
      }
    }

    if (changed) {
      setDragState((current) =>
        current.draggingItem ? { ...current, dropTarget: target } : current,
      );
    }
  };

  const updateTargetFromPointer = (
    session: SidebarDragSession,
    clientX: number,
    clientY: number,
  ) => {
    session.pointer = { clientX, clientY };
    const resolution = resolveTargetAtPointer(
      session,
      optionsRef.current,
      allDocumentsRef.current,
      clientX,
      clientY,
    );
    applyTarget(session, resolution);
    return resolution;
  };
  refreshLayoutRef.current = refreshLayout;
  updateTargetFromPointerRef.current = updateTargetFromPointer;

  useEffect(() => {
    if (!dragState.draggingItem) return;
    let frame = 0;
    const tick = () => {
      const session = sessionRef.current;
      if (session?.pointer) {
        const { scroller, viewport } = session.layout;
        const edge = Math.min(48, viewport.height / 4);
        let delta = 0;
        if (session.pointer.clientY < viewport.top + edge) {
          delta = -Math.ceil(((viewport.top + edge - session.pointer.clientY) / edge) * 10);
        } else if (session.pointer.clientY > viewport.top + viewport.height - edge) {
          delta = Math.ceil(
            ((session.pointer.clientY - (viewport.top + viewport.height - edge)) / edge) * 10,
          );
        }
        if (delta !== 0) {
          const maxScroll = scroller.scrollHeight - scroller.clientHeight;
          const next = Math.min(Math.max(scroller.scrollTop + delta, 0), maxScroll);
          if (next !== scroller.scrollTop) {
            scroller.scrollTop = next;
            updateTargetFromPointerRef.current(
              session,
              session.pointer.clientX,
              session.pointer.clientY,
            );
          }
        }
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [dragState.draggingItem]);

  useEffect(() => {
    const session = sessionRef.current;
    if (!session) return;
    const frame = window.requestAnimationFrame(() => {
      if (sessionRef.current === session) refreshLayoutRef.current(session);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [options.documentChildren]);

  useEffect(
    () => () => {
      const session = sessionRef.current;
      if (!session) return;
      clearExpandTimer(session);
      clearPrepareTimer(session);
      session.layer.remove();
      sessionRef.current = null;
    },
    [],
  );

  const handleDragStart = (event: ReactDragEvent<HTMLElement>) => {
    if (sessionRef.current) return;
    const row =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('.swan-sidebar-doc[draggable="true"]')
        : null;
    if (!row || !event.currentTarget.contains(row)) return;
    const item = row.closest<HTMLElement>('[data-document-id]');
    const id = item?.dataset.documentId as PublicId | undefined;
    if (!id) return;
    const source = allDocumentsRef.current.get(id);
    const scroller = row.closest<HTMLElement>('.swan-sidebar-scroll');
    if (!source || !scroller) return;
    const layout = captureSidebarDragLayout(scroller);
    if (!layout) return;

    const payload: SidebarDragPayload = { kind: 'document', id };
    const layer = beginSidebarDrag(event, payload, row);
    const session: SidebarDragSession = {
      payload,
      layer,
      layout,
      pointer: { clientX: event.clientX, clientY: event.clientY },
      target: null,
      prepareTimer: null,
      prepareTargetId: null,
      expandTimer: null,
      expandTargetId: null,
    };
    sessionRef.current = session;
    flushSync(() => setDragState({ draggingItem: payload, dropTarget: null }));
  };

  const handleDragOver = (event: ReactDragEvent<HTMLElement>) => {
    const session = sessionRef.current;
    if (!session) return;
    const resolution = updateTargetFromPointer(session, event.clientX, event.clientY);
    if (!resolution) {
      event.dataTransfer.dropEffect = 'none';
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  };

  const handleDragEnd = () => {
    if (droppingRef.current) return;
    const session = sessionRef.current;
    if (session) {
      clearExpandTimer(session);
      clearPrepareTimer(session);
      session.layer.remove();
      sessionRef.current = null;
    }
    setDragState(EMPTY_DRAG_STATE);
  };

  const handleDrop = async (event: ReactDragEvent<HTMLElement>) => {
    const session = sessionRef.current;
    if (!session) return;
    const resolution = updateTargetFromPointer(session, event.clientX, event.clientY);
    if (!resolution) {
      handleDragEnd();
      return;
    }
    event.preventDefault();

    const allDocuments = allDocumentsRef.current;
    const source = allDocuments.get(resolution.action.documentId);
    const reorderTargetId =
      resolution.action.kind === 'reorder' ? resolution.action.targetId : null;
    const targetDocument = reorderTargetId === null ? null : allDocuments.get(reorderTargetId);
    if (!source || (reorderTargetId !== null && !targetDocument)) {
      handleDragEnd();
      return;
    }

    const settleRect = settleRectFor(session, resolution);
    const action = resolution.action;
    const actionPromise = Promise.resolve().then(async () => {
      if (action.kind === 'move') {
        await optionsRef.current.onMoveDocumentToParent(source, action.parentId);
      } else if (targetDocument) {
        await optionsRef.current.onReorderDocument(source, targetDocument, action.placement);
      }
    });

    droppingRef.current = true;
    clearExpandTimer(session);
    clearPrepareTimer(session);
    session.layer.settle(settleRect);
    session.layer.remove();
    sessionRef.current = null;
    setDragState(EMPTY_DRAG_STATE);
    droppingRef.current = false;
    await actionPromise;
  };

  return {
    draggingItem: dragState.draggingItem,
    dropTarget: dragState.dropTarget,
    handleDragStart,
    handleDragOver,
    handleDrop,
    handleDragEnd,
  };
}
