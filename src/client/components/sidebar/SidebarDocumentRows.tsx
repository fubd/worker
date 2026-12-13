import { useEffect, useRef, type CSSProperties, type DragEvent as ReactDragEvent } from 'react';
import { Button, Dropdown, type MenuProps } from 'antd';
import { ChevronRight, FileText, MoreVertical, Pin, RotateCcw, Star, Trash2 } from 'lucide-react';

import { isPublicId, type PublicId } from '@/shared/ids';
import type { DocumentSummary } from '@/shared/types';
import {
  documentRoleLabel,
  formatUpdatedAt,
  isSharedDocument,
  type DocumentView,
  type SaveState,
} from '../../workspace-utils';
import { OverflowText } from '../OverflowText';
import type { DocumentDropPlacement, SidebarDragPayload } from '../../sidebar-drag';

const DOCUMENT_PREFETCH_INTENT_MS = 120;

function isDocumentDescendant(
  candidateId: PublicId,
  ancestorId: PublicId,
  documents: DocumentSummary[],
): boolean {
  let current = documents.find((document) => document.id === candidateId);
  const visited = new Set<PublicId>();
  while (current?.parentId && !visited.has(current.id)) {
    visited.add(current.id);
    if (current.parentId === ancestorId) return true;
    current = documents.find((document) => document.id === current?.parentId);
  }
  return false;
}

export interface SidebarRowContext {
  view: DocumentView;
  activeId: PublicId | null;
  expandedDocumentIds: ReadonlySet<PublicId>;
  saveState: SaveState;
  deletingDocumentId: PublicId | null;
  restoringId: PublicId | null;
  purgingId: PublicId | null;
  draggingItem: SidebarDragPayload | null;
  documentDropTarget: {
    documentId: PublicId;
    placement: DocumentDropPlacement;
  } | null;
  allowDocumentReorder: boolean;
  documents: DocumentSummary[];
  allChildDocuments: DocumentSummary[];
  documentChildren: Record<PublicId, DocumentSummary[]>;
  getDocumentMenuItems: (document: DocumentSummary) => MenuProps['items'];
  onBeginDrag: (event: ReactDragEvent<HTMLElement>, payload: SidebarDragPayload) => void;
  onDocumentDragLeave: (documentId: PublicId) => void;
  onDocumentDragOver: (documentId: PublicId, placement: DocumentDropPlacement) => void;
  onDragOverRoot: () => void;
  onDropDocument: (
    event: ReactDragEvent<HTMLElement>,
    target: DocumentSummary,
    placement: DocumentDropPlacement,
  ) => void;
  onDropRoot: (event: ReactDragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onDeleteDocument: (document: DocumentSummary) => void;
  onCreateChildDocument: (parent: DocumentSummary) => void;
  onMoveDocument: (document: DocumentSummary, folderId: PublicId | null) => void;
  onMoveDocumentToParent: (
    document: DocumentSummary,
    folderId: PublicId | null,
    parentId: PublicId | null,
  ) => void;
  onPermanentlyDelete: (document: DocumentSummary) => void;
  onPrefetchDocument: (documentId: PublicId) => void;
  onCancelDocumentPrefetch: (documentId: PublicId) => void;
  onRestore: (document: DocumentSummary) => void;
  onSelect: (id: PublicId) => void;
  onToggleDocumentExpanded: (documentId: PublicId) => void;
  onToggleFavorite: (document: DocumentSummary) => void;
  onTogglePinned: (document: DocumentSummary) => void;
}

function SidebarDocumentRow({
  document,
  depth,
  ctx,
}: {
  document: DocumentSummary;
  depth: number;
  ctx: SidebarRowContext;
}) {
  const {
    view,
    activeId,
    expandedDocumentIds,
    saveState,
    deletingDocumentId,
    restoringId,
    purgingId,
    draggingItem,
    documentDropTarget,
    allowDocumentReorder,
    documents,
    allChildDocuments,
    documentChildren: initialDocumentChildren,
    getDocumentMenuItems,
    onBeginDrag: beginDrag,
    onDocumentDragLeave,
    onDocumentDragOver,
    onDragOverRoot,
    onDropDocument,
    onDropRoot,
    onDragEnd: resetDrag,
    onDeleteDocument,
    onCreateChildDocument,
    onMoveDocument,
    onMoveDocumentToParent,
    onPermanentlyDelete,
    onPrefetchDocument,
    onCancelDocumentPrefetch,
    onRestore,
    onSelect,
    onToggleDocumentExpanded,
    onToggleFavorite,
    onTogglePinned,
  } = ctx;
  const shared = isSharedDocument(document.accessRole);
  const dragging = draggingItem?.kind === 'document' && draggingItem.id === document.id;
  const dragSource =
    draggingItem?.kind === 'document'
      ? [...documents, ...allChildDocuments].find((item) => item.id === draggingItem.id)
      : null;
  const canReorder =
    allowDocumentReorder &&
    Boolean(dragSource) &&
    dragSource?.id !== document.id &&
    dragSource?.folderId === document.folderId &&
    dragSource?.parentId === document.parentId &&
    dragSource?.pinned === document.pinned &&
    dragSource?.favorite === document.favorite;
  const canNest =
    view === 'documents' &&
    !shared &&
    Boolean(dragSource) &&
    dragSource?.id !== document.id &&
    !isDocumentDescendant(document.id, dragSource?.id ?? document.id, allChildDocuments);
  const canDropOnDocument = canReorder || canNest;
  const dropPlacement =
    documentDropTarget?.documentId === document.id ? documentDropTarget.placement : null;
  const documentDisabled = saveState === 'saving' || deletingDocumentId === document.id;
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefetchStartedRef = useRef(false);

  const cancelPrefetchIntent = () => {
    if (prefetchTimerRef.current !== null) {
      clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
    if (!prefetchStartedRef.current) return;
    prefetchStartedRef.current = false;
    onCancelDocumentPrefetch(document.id);
  };

  const schedulePrefetchIntent = () => {
    if (
      draggingItem ||
      documentDisabled ||
      document.id === activeId ||
      prefetchStartedRef.current ||
      prefetchTimerRef.current !== null
    ) {
      return;
    }
    prefetchTimerRef.current = setTimeout(() => {
      prefetchTimerRef.current = null;
      prefetchStartedRef.current = true;
      onPrefetchDocument(document.id);
    }, DOCUMENT_PREFETCH_INTENT_MS);
  };

  useEffect(
    () => () => {
      if (prefetchTimerRef.current !== null) clearTimeout(prefetchTimerRef.current);
      if (prefetchStartedRef.current) onCancelDocumentPrefetch(document.id);
    },
    [document.id, onCancelDocumentPrefetch],
  );

  const placementAt = (event: ReactDragEvent<HTMLElement>): DocumentDropPlacement | null => {
    if (!canDropOnDocument) return null;
    if (!canReorder) return 'inside';
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientY - bounds.top) / bounds.height;
    if (ratio < 0.3) return 'before';
    if (ratio > 0.7) return 'after';
    return canNest ? 'inside' : ratio < 0.5 ? 'before' : 'after';
  };

  if (view === 'trash') {
    return (
      <div className="swan-sidebar-doc is-trash">
        <OverflowText text={document.title} className="swan-sidebar-doc-title" />
        <span className="swan-sidebar-doc-excerpt">{document.excerpt || '空白文档'}</span>
        <span className="swan-sidebar-doc-time">
          删除于 {formatUpdatedAt(document.deletedAt ?? document.updatedAt)}
        </span>
        <div className="swan-sidebar-trash-actions">
          <Button
            size="small"
            icon={
              <RotateCcw
                className="swan-icon-tone-success"
                aria-hidden="true"
                size={13}
                strokeWidth={1.8}
              />
            }
            loading={restoringId === document.id}
            disabled={purgingId === document.id}
            onClick={() => onRestore(document)}
          >
            恢复
          </Button>
          <Button
            size="small"
            type="text"
            danger
            icon={
              <Trash2
                className="swan-icon-tone-danger"
                aria-hidden="true"
                size={13}
                strokeWidth={1.8}
              />
            }
            loading={purgingId === document.id}
            disabled={restoringId === document.id}
            aria-label={`永久删除 ${document.title}`}
            onClick={() => onPermanentlyDelete(document)}
          >
            永久删除
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={[
        'swan-sidebar-doc-item',
        document.childCount > 0 ? 'has-children' : '',
        expandedDocumentIds.has(document.id) ? 'is-expanded' : '',
        dragging ? 'is-dragging' : '',
        dropPlacement === 'before' ? 'is-drop-before' : '',
        dropPlacement === 'inside' ? 'is-drop-inside' : '',
        dropPlacement === 'after' ? 'is-drop-after' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={depth ? ({ '--swan-doc-depth': depth } as CSSProperties) : undefined}
    >
      {document.childCount > 0 && (
        <button
          type="button"
          className={
            expandedDocumentIds.has(document.id)
              ? 'swan-document-toggle is-expanded'
              : 'swan-document-toggle'
          }
          aria-label={expandedDocumentIds.has(document.id) ? '收起子文档' : '展开子文档'}
          aria-expanded={expandedDocumentIds.has(document.id)}
          onClick={() => onToggleDocumentExpanded(document.id)}
        >
          <ChevronRight
            className="swan-icon-tone-slate"
            aria-hidden="true"
            size={12}
            strokeWidth={1.8}
          />
        </button>
      )}
      <div
        role="button"
        tabIndex={documentDisabled ? -1 : 0}
        draggable={!shared}
        aria-current={document.id === activeId ? 'page' : undefined}
        aria-disabled={documentDisabled || undefined}
        className={document.id === activeId ? 'swan-sidebar-doc is-selected' : 'swan-sidebar-doc'}
        onDragStart={(event) => {
          if (shared) {
            event.preventDefault();
            return;
          }
          cancelPrefetchIntent();
          event.stopPropagation();
          beginDrag(event, { kind: 'document', id: document.id, label: document.title });
        }}
        onDragEnd={resetDrag}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') schedulePrefetchIntent();
        }}
        onPointerLeave={cancelPrefetchIntent}
        onPointerCancel={cancelPrefetchIntent}
        onFocus={schedulePrefetchIntent}
        onBlur={cancelPrefetchIntent}
        onDragOver={(event) => {
          const placement = placementAt(event);
          if (!placement) {
            if (depth === 0 && draggingItem) {
              event.preventDefault();
              event.stopPropagation();
              event.dataTransfer.dropEffect = 'move';
              onDragOverRoot();
            }
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = 'move';
          onDocumentDragOver(document.id, placement);
        }}
        onDragLeave={(event) => {
          if (!canDropOnDocument) return;
          const next = event.relatedTarget;
          if (next instanceof Node && event.currentTarget.contains(next)) return;
          onDocumentDragLeave(document.id);
        }}
        onDrop={(event) => {
          const placement = placementAt(event);
          if (!placement) {
            if (depth === 0 && draggingItem) {
              event.preventDefault();
              event.stopPropagation();
              onDropRoot(event);
            }
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          onDropDocument(event, document, placement);
        }}
        onClick={() => {
          if (!documentDisabled) onSelect(document.id);
        }}
        onKeyDown={(event) => {
          if (documentDisabled || (event.key !== 'Enter' && event.key !== ' ')) return;
          event.preventDefault();
          onSelect(document.id);
        }}
      >
        <span className="swan-sidebar-doc-title-row">
          <FileText
            className="swan-sidebar-doc-icon swan-icon-tone-blue"
            aria-hidden="true"
            size={14}
            strokeWidth={1.7}
          />
          <OverflowText text={document.title} className="swan-sidebar-doc-title" />
          {(document.favorite || document.pinned) && (
            <span className="swan-sidebar-doc-markers">
              {document.favorite && (
                <Star
                  className="swan-sidebar-doc-favorite swan-icon-tone-amber"
                  aria-label="已收藏"
                  size={11}
                  strokeWidth={1.8}
                  fill="currentColor"
                />
              )}
              {document.pinned && (
                <Pin
                  className="swan-sidebar-doc-pinned swan-icon-tone-blue"
                  aria-label="已置顶"
                  size={10}
                  strokeWidth={1.8}
                  fill="currentColor"
                />
              )}
            </span>
          )}
        </span>
        {shared ? (
          <span className="swan-sidebar-doc-shared-meta">
            <span>{document.owner?.name || '协作者'}</span>
            <span>{documentRoleLabel(document.accessRole)}</span>
          </span>
        ) : (
          <span className="swan-sidebar-doc-excerpt">{document.excerpt || '空白文档'}</span>
        )}
      </div>
      {!shared && (
        <div className="swan-sidebar-doc-actions">
          {document.childCount > 0 && <span aria-hidden="true" />}
          <Dropdown
            trigger={['click']}
            placement="bottomRight"
            menu={{
              items: getDocumentMenuItems(document),
              onClick: ({ key }) => {
                if (key === 'create-child') {
                  onCreateChildDocument(document);
                  return;
                }
                if (key === 'pin') {
                  onTogglePinned(document);
                  return;
                }
                if (key === 'favorite') {
                  onToggleFavorite(document);
                  return;
                }
                if (key === 'delete') {
                  onDeleteDocument(document);
                  return;
                }
                if (!key.startsWith('move:')) return;
                const target = key.slice('move:'.length);
                if (target === 'none') {
                  onMoveDocument(document, null);
                } else if (target.startsWith('folder:')) {
                  const folderId = target.slice('folder:'.length);
                  if (isPublicId(folderId)) onMoveDocument(document, folderId);
                } else if (target.startsWith('document:')) {
                  const parentId = target.slice('document:'.length);
                  const parent = [...documents, ...allChildDocuments].find(
                    (item) => item.id === parentId,
                  );
                  if (parent) onMoveDocumentToParent(document, parent.folderId, parent.id);
                }
              },
            }}
          >
            <button
              type="button"
              className="swan-sidebar-doc-more"
              aria-label={`更多操作 ${document.title}`}
              disabled={saveState === 'saving' || deletingDocumentId === document.id}
            >
              <MoreVertical
                className="swan-icon-tone-slate"
                aria-hidden="true"
                size={16}
                strokeWidth={1.8}
              />
            </button>
          </Dropdown>
        </div>
      )}
      {expandedDocumentIds.has(document.id) && (
        <div className="swan-document-children">
          {(initialDocumentChildren[document.id] ?? [])
            .filter((child) => child.parentId === document.id)
            .map((child) => (
              <SidebarDocumentRow key={child.id} document={child} depth={depth + 1} ctx={ctx} />
            ))}
        </div>
      )}
    </div>
  );
}

export function SidebarDocumentRows({
  items,
  depth = 0,
  ctx,
}: {
  items: DocumentSummary[];
  depth?: number;
  ctx: SidebarRowContext;
}) {
  return (
    <>
      {items.map((document) => (
        <SidebarDocumentRow key={document.id} document={document} depth={depth} ctx={ctx} />
      ))}
    </>
  );
}
