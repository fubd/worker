import { useEffect, useRef, useState, type DragEvent as ReactDragEvent } from 'react';
import { Dropdown, type MenuProps } from 'antd';
import { ChevronRight, FileText, MoreVertical, Pin, Plus, Star } from 'lucide-react';

import type { PublicId } from '@/shared/ids';
import type { DocumentSummary } from '@/shared/types';
import {
  documentRoleLabel,
  isSharedDocument,
  type DocumentView,
  type SaveState,
} from '../../workspace-utils';
import { isDocumentInSubtree } from '../../workspace/document-utils';
import { documentDropPlacement } from '../../document-drop-zone';
import { documentCreateMenuItems } from './sidebar-menus';
import { OverflowText } from '../OverflowText';
import {
  clearSidebarDragPlaceholder,
  updateSidebarDragPlaceholder,
  type DocumentDropPlacement,
  type SidebarDragPayload,
} from '../../sidebar-drag';

const DOCUMENT_PREFETCH_INTENT_MS = 120;

export interface SidebarRowContext {
  view: DocumentView;
  dropTargetId: string | null;
  activeId: PublicId | null;
  expandedDocumentIds: ReadonlySet<PublicId>;
  saveState: SaveState;
  deletingDocumentId: PublicId | null;
  draggingItem: SidebarDragPayload | null;
  /** 扁平视图（搜索、收藏、最近、共享）里文档的父级/分组位置提示 */
  flatDocumentLocations: ReadonlyMap<PublicId, string>;
  /** 搜索/收藏/最近/共享是扁平结果，不再按 expandedDocumentIds 递归渲染子节点 */
  flat: boolean;
  allowDocumentReorder: boolean;
  documents: DocumentSummary[];
  allChildDocuments: DocumentSummary[];
  documentChildren: Record<PublicId, DocumentSummary[]>;
  getDocumentMenuItems: (document: DocumentSummary) => MenuProps['items'];
  onBeginDrag: (event: ReactDragEvent<HTMLElement>, payload: SidebarDragPayload) => void;
  onDropDocument: (
    event: ReactDragEvent<HTMLElement>,
    target: DocumentSummary,
    placement: DocumentDropPlacement,
  ) => void;
  onDragEnd: () => void;
  onDragOverTarget: (targetId: string) => void;
  onDragLeaveTarget: (targetId?: string) => void;
  onRememberDocumentDrop: (
    target: DocumentSummary,
    placement: DocumentDropPlacement | null,
  ) => void;
  onDeleteDocument: (document: DocumentSummary) => void;
  onRenameDocument: (document: DocumentSummary, title: string) => void;
  onDuplicateDocument: (document: DocumentSummary) => void;
  onOpenMoveDialog: (document: DocumentSummary) => void;
  onExportDocument: (document: DocumentSummary, key: string) => void;
  onCreateChildDocument: (parent: DocumentSummary) => void;
  onImportIntoDocument: (parent: DocumentSummary) => void;
  onCreateFromTemplate: (parent: DocumentSummary, templateId: string) => void;
  onMoveDocumentToParent: (document: DocumentSummary, parentId: PublicId | null) => void;
  onPrefetchDocument: (documentId: PublicId) => void;
  onCancelDocumentPrefetch: (documentId: PublicId) => void;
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
    dropTargetId,
    activeId,
    expandedDocumentIds,
    saveState,
    deletingDocumentId,
    draggingItem,
    flatDocumentLocations,
    flat,
    allowDocumentReorder,
    documents,
    allChildDocuments,
    documentChildren: initialDocumentChildren,
    getDocumentMenuItems,
    onBeginDrag: beginDrag,
    onDropDocument,
    onDragEnd: resetDrag,
    onDragOverTarget: setDragOverTarget,
    onDragLeaveTarget: clearDragOverTarget,
    onRememberDocumentDrop: rememberDocumentDrop,
    onDeleteDocument,
    onRenameDocument,
    onDuplicateDocument,
    onOpenMoveDialog,
    onExportDocument,
    onCreateChildDocument,
    onImportIntoDocument,
    onCreateFromTemplate,
    onPrefetchDocument,
    onCancelDocumentPrefetch,
    onSelect,
    onToggleDocumentExpanded,
    onToggleFavorite,
    onTogglePinned,
  } = ctx;
  const shared = isSharedDocument(document.accessRole);
  const location = flatDocumentLocations.get(document.id);
  const dragging = draggingItem?.kind === 'document' && draggingItem.id === document.id;
  const dragSource =
    draggingItem?.kind === 'document'
      ? [...documents, ...allChildDocuments].find((item) => item.id === draggingItem.id)
      : null;
  const canReorder =
    allowDocumentReorder &&
    Boolean(dragSource) &&
    dragSource?.id !== document.id &&
    // 收藏视图可能同时列出不同层级的文档；在那里拖拽只调整同级顺序，不能改变父子或分组。
    (view !== 'favorites' || dragSource?.parentId === document.parentId) &&
    !isDocumentInSubtree(allChildDocuments, dragSource?.id ?? document.id, document.id) &&
    dragSource?.pinned === document.pinned &&
    dragSource?.favorite === document.favorite;
  const canNest =
    !flat &&
    view === 'documents' &&
    !shared &&
    Boolean(dragSource) &&
    dragSource?.id !== document.id &&
    !isDocumentInSubtree(allChildDocuments, dragSource?.id ?? document.id, document.id);
  const canDropOnDocument = canReorder || canNest;
  const draggingOwnDescendant = Boolean(
    dragSource && isDocumentInSubtree(allChildDocuments, document.id, dragSource.id),
  );
  const canCreateChild = !flat && view === 'documents' && !shared;
  const documentDisabled = saveState === 'saving' || deletingDocumentId === document.id;
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefetchStartedRef = useRef(false);
  const itemRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const expandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draggingItemRef = useRef(draggingItem);
  draggingItemRef.current = draggingItem;
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(document.title);
  const cancelRenameRef = useRef(false);
  const startRename = () => {
    if (documentDisabled) return;
    setRenameDraft(document.title);
    setRenaming(true);
  };
  const finishRename = () => {
    if (!renaming) return;
    if (cancelRenameRef.current) {
      cancelRenameRef.current = false;
      return;
    }
    setRenaming(false);
    if (renameDraft.trim() !== document.title) void onRenameDocument(document, renameDraft);
  };
  const [dropTarget, setDropTarget] = useState<{
    dragId: PublicId;
    placement: DocumentDropPlacement;
  } | null>(null);
  const dropPlacement =
    dropTarget &&
    draggingItem?.kind === 'document' &&
    draggingItem.id === dropTarget.dragId &&
    dropTargetId === `document:${document.id}`
      ? dropTarget.placement
      : null;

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
      if (expandTimerRef.current !== null) clearTimeout(expandTimerRef.current);
      if (prefetchStartedRef.current) onCancelDocumentPrefetch(document.id);
    },
    [document.id, onCancelDocumentPrefetch],
  );

  const clearExpandIntent = () => {
    if (expandTimerRef.current === null) return;
    clearTimeout(expandTimerRef.current);
    expandTimerRef.current = null;
  };

  const placementAt = (
    event: ReactDragEvent<HTMLElement>,
    previous: DocumentDropPlacement | null = null,
  ): DocumentDropPlacement | null => {
    if (!canDropOnDocument) return null;
    const row = rowRef.current?.getBoundingClientRect();
    if (!row) return null;
    const transform = window.getComputedStyle(rowRef.current!).transform;
    const translateY = transform && transform !== 'none' ? new DOMMatrixReadOnly(transform).m42 : 0;
    return documentDropPlacement(
      event.clientY,
      row.top - translateY,
      row.height,
      canReorder,
      canNest,
      previous,
    );
  };

  const updateDropTarget = (placement: DocumentDropPlacement | null, dragId: PublicId) => {
    setDropTarget((previous) => {
      if (!placement) return previous === null ? previous : null;
      if (previous && previous.dragId === dragId && previous.placement === placement) {
        return previous;
      }
      return { dragId, placement };
    });
    if (placement === 'before' || placement === 'after') {
      updateSidebarDragPlaceholder(itemRef.current, placement);
    } else {
      clearSidebarDragPlaceholder();
    }
    if (
      placement === 'inside' &&
      document.childCount > 0 &&
      !expandedDocumentIds.has(document.id) &&
      expandTimerRef.current === null
    ) {
      expandTimerRef.current = setTimeout(() => {
        expandTimerRef.current = null;
        if (
          draggingItemRef.current?.kind === 'document' &&
          !itemRef.current?.classList.contains('is-expanded')
        ) {
          onToggleDocumentExpanded(document.id);
        }
      }, 550);
    } else if (placement !== 'inside') {
      clearExpandIntent();
    }
  };

  const handleRowDrag = (event: ReactDragEvent<HTMLElement>) => {
    if (draggingItem?.kind !== 'document') return;
    event.preventDefault();
    event.stopPropagation();
    if (!canDropOnDocument) {
      event.dataTransfer.dropEffect = 'none';
      setDropTarget((previous) => (previous === null ? previous : null));
      clearExpandIntent();
      clearSidebarDragPlaceholder();
      clearDragOverTarget();
      rememberDocumentDrop(document, null);
      return;
    }
    event.dataTransfer.dropEffect = 'move';
    const placement = placementAt(event, dropPlacement);
    updateDropTarget(placement, draggingItem.id);
    rememberDocumentDrop(document, placement);
    setDragOverTarget(`document:${document.id}`);
  };

  return (
    <div
      ref={itemRef}
      data-document-id={document.id}
      className={[
        'swan-sidebar-doc-item',
        document.childCount > 0 ? 'has-children' : '',
        expandedDocumentIds.has(document.id) ? 'is-expanded' : '',
        dragging ? 'is-dragging' : '',
        dropPlacement === 'inside' ? 'is-drop-inside' : '',
        moreMenuOpen || createMenuOpen ? 'is-menu-open' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {!flat && document.childCount > 0 && (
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
          <ChevronRight aria-hidden="true" size={14} strokeWidth={1.8} />
        </button>
      )}
      <div
        ref={rowRef}
        role="button"
        tabIndex={documentDisabled ? -1 : 0}
        draggable={!shared && !flat && !renaming}
        aria-current={document.id === activeId ? 'page' : undefined}
        aria-disabled={documentDisabled || undefined}
        className={[
          'swan-sidebar-doc',
          document.id === activeId && 'is-selected',
          !shared && 'has-actions',
          canCreateChild && 'has-add-action',
        ]
          .filter(Boolean)
          .join(' ')}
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
        onDragEnter={handleRowDrag}
        onDragOver={handleRowDrag}
        onDragLeave={(event) => {
          if (draggingItem?.kind !== 'document') return;
          if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          ) {
            return;
          }
          if (
            event.relatedTarget instanceof Element &&
            event.relatedTarget.closest('.swan-sidebar-root-documents, .swan-document-children')
          ) {
            return;
          }
          const row = rowRef.current?.getBoundingClientRect();
          if (
            row &&
            event.clientX >= row.left &&
            event.clientX <= row.right &&
            event.clientY >= row.top &&
            event.clientY <= row.bottom
          ) {
            return;
          }
          setDropTarget((previous) => (previous === null ? previous : null));
          clearExpandIntent();
          clearSidebarDragPlaceholder();
          clearDragOverTarget(`document:${document.id}`);
          rememberDocumentDrop(document, null);
        }}
        onDrop={(event) => {
          if (draggingItem?.kind !== 'document') return;
          const placement = placementAt(event, dropPlacement);
          event.preventDefault();
          event.stopPropagation();
          setDropTarget((previous) => (previous === null ? previous : null));
          clearExpandIntent();
          clearDragOverTarget(`document:${document.id}`);
          if (placement) {
            onDropDocument(event, document, placement);
          }
        }}
        onClick={() => {
          if (!documentDisabled && !renaming) onSelect(document.id);
        }}
        onKeyDown={(event) => {
          if (renaming || documentDisabled || (event.key !== 'Enter' && event.key !== ' ')) return;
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
          {renaming ? (
            <input
              className="swan-sidebar-doc-rename"
              aria-label={`重命名 ${document.title}`}
              value={renameDraft}
              autoFocus
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setRenameDraft(event.target.value)}
              onClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
              onBlur={finishRename}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Enter') {
                  event.preventDefault();
                  event.currentTarget.blur();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelRenameRef.current = true;
                  setRenameDraft(document.title);
                  setRenaming(false);
                }
              }}
            />
          ) : (
            <OverflowText text={document.title} className="swan-sidebar-doc-title" />
          )}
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
        {location && (
          <span className="swan-sidebar-doc-location">
            <OverflowText text={location} />
          </span>
        )}
        {shared && (
          <span className="swan-sidebar-doc-shared-meta">
            <span>{document.owner?.name || '协作者'}</span>
            <span>{documentRoleLabel(document.accessRole)}</span>
          </span>
        )}
      </div>
      {dropPlacement && dropPlacement !== 'inside' && (
        <span
          className={
            dropPlacement === 'before'
              ? 'swan-doc-drop-indicator is-before'
              : 'swan-doc-drop-indicator is-after'
          }
          aria-hidden="true"
        >
          {Array.from({ length: depth }).map((_, index) => (
            <span
              className="swan-doc-drop-indent"
              style={{ left: `${-25 * (index + 1)}px` }}
              key={index}
            />
          ))}
          <span className="swan-doc-drop-arrow" />
          <span className="swan-doc-drop-line" />
        </span>
      )}
      {!shared && (
        <div className="swan-sidebar-doc-actions">
          <Dropdown
            trigger={['click']}
            placement="bottomRight"
            overlayClassName="swan-document-menu"
            getPopupContainer={(trigger) => trigger.ownerDocument.body}
            onOpenChange={setMoreMenuOpen}
            menu={{
              items: getDocumentMenuItems(document),
              triggerSubMenuAction: 'click',
              onClick: ({ key }) => {
                if (key === 'rename') {
                  startRename();
                  return;
                }
                if (key === 'duplicate') {
                  onDuplicateDocument(document);
                  return;
                }
                if (key === 'move') {
                  onOpenMoveDialog(document);
                  return;
                }
                if (key === 'export-markdown' || key === 'export-html' || key === 'export-json') {
                  onExportDocument(document, key);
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
                if (key === 'delete') onDeleteDocument(document);
              },
            }}
          >
            <button
              type="button"
              className="swan-sidebar-doc-more"
              aria-label={`更多操作 ${document.title}`}
              title="更多操作"
              disabled={saveState === 'saving' || deletingDocumentId === document.id}
            >
              <MoreVertical aria-hidden="true" size={14} strokeWidth={1.8} />
            </button>
          </Dropdown>
          {canCreateChild && (
            <Dropdown
              trigger={['click']}
              placement="bottomRight"
              overlayClassName="swan-document-menu swan-document-create-menu"
              onOpenChange={setCreateMenuOpen}
              menu={{
                items: documentCreateMenuItems(),
                triggerSubMenuAction: 'click',
                onClick: ({ key }) => {
                  if (key === 'create-child') {
                    onCreateChildDocument(document);
                  } else if (key === 'import-child') {
                    onImportIntoDocument(document);
                  } else if (key.startsWith('template:')) {
                    onCreateFromTemplate(document, key.slice('template:'.length));
                  }
                },
              }}
            >
              <button
                type="button"
                className="swan-sidebar-doc-add"
                aria-label={`新建子文档 ${document.title}`}
                title="新建"
                aria-haspopup="menu"
                disabled={documentDisabled}
              >
                <Plus aria-hidden="true" size={14} strokeWidth={1.9} />
              </button>
            </Dropdown>
          )}
        </div>
      )}
      {!flat && expandedDocumentIds.has(document.id) && (
        <div
          className="swan-document-children"
          // 展开的子行是父节点的一部分：命中期间仍由父节点结算，不能把内部子行误当投放目标。
          onDragOverCapture={(event) => {
            if (!draggingItem || !canDropOnDocument || draggingOwnDescendant) return;
            if (event.target instanceof Node && rowRef.current?.contains(event.target)) return;
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = 'move';
          }}
          onDropCapture={(event) => {
            if (!draggingItem || !canDropOnDocument || draggingOwnDescendant) return;
            if (event.target instanceof Node && rowRef.current?.contains(event.target)) return;
            const placement = placementAt(event);
            if (!placement) return;
            event.preventDefault();
            event.stopPropagation();
            onDropDocument(event, document, placement);
          }}
        >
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
