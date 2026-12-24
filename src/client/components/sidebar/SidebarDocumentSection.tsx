import { useState, type DragEvent as ReactDragEvent, type ReactNode } from 'react';
import { Button } from 'antd';
import { ChevronDown, Clock3, FileText, SearchX, Star, Users } from 'lucide-react';

import type { DocumentSummary } from '@/shared/types';
import type { SidebarDragPayload } from '../../sidebar-drag';
import { clearSidebarDragPlaceholder } from '../../sidebar-drag';
import type { DocumentView } from '../../workspace-utils';
import { SidebarListSkeleton } from '../LoadingSkeletons';
import { OverflowText } from '../OverflowText';

export interface SidebarSectionContext {
  documents: DocumentSummary[];
  dropTargetId: string | null;
  draggingItem: SidebarDragPayload | null;
  hasMore: boolean;
  hasSearch: boolean;
  listLoading: boolean;
  loadingMore: boolean;
  rootDocuments: DocumentSummary[];
  sectionSummary: string | null;
  sectionTitle: string;
  showDocumentTree: boolean;
  view: DocumentView;
  renderDocumentRows: (items: DocumentSummary[], depth?: number) => ReactNode;
  onBeginDrag: (event: ReactDragEvent<HTMLElement>, payload: SidebarDragPayload) => void;
  onDragEnd: () => void;
  onDragLeaveTarget: (targetId?: string) => void;
  onDragOverTarget: (targetId: string) => void;
  onDropTarget: (event: ReactDragEvent<HTMLElement>, parentId: null) => void;
  hasPendingDocumentDrop: () => boolean;
  onFinishPendingDocumentDrop: (event: ReactDragEvent<HTMLElement>) => void;
  onLoadMore: () => void;
}

export function SidebarDocumentSection({ ctx }: { ctx: SidebarSectionContext }) {
  const {
    documents,
    dropTargetId,
    draggingItem,
    hasMore,
    hasSearch,
    listLoading,
    loadingMore,
    rootDocuments,
    sectionSummary,
    sectionTitle,
    showDocumentTree,
    view,
    renderDocumentRows,
    onDragLeaveTarget,
    onDragOverTarget,
    onDropTarget,
    hasPendingDocumentDrop,
    onFinishPendingDocumentDrop,
    onLoadMore,
  } = ctx;
  const [rootDropEdge, setRootDropEdge] = useState<'top' | 'bottom'>('bottom');
  const draggingDocument = draggingItem?.kind === 'document';
  const canDropToRoot =
    draggingDocument && !rootDocuments.some((document) => document.id === draggingItem?.id);
  const rootIsDropTarget = dropTargetId === 'root' && canDropToRoot;

  const inRootGap = (event: ReactDragEvent<HTMLElement>) => {
    if (
      !draggingDocument ||
      !event.currentTarget.classList.contains('swan-sidebar-root-documents') ||
      event.target !== event.currentTarget
    ) {
      return false;
    }
    const items = event.currentTarget.querySelectorAll<HTMLElement>(
      ':scope > .swan-sidebar-doc-item',
    );
    const lastItem = items[items.length - 1];
    return Boolean(lastItem && event.clientY < lastItem.getBoundingClientRect().bottom + 4);
  };

  const handleRootDragOver = (event: ReactDragEvent<HTMLElement>) => {
    if (!draggingDocument) return;
    if (inRootGap(event)) {
      if (dropTargetId?.startsWith('document:') && hasPendingDocumentDrop()) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        return;
      }
      onDragLeaveTarget('root');
      return;
    }
    if (!canDropToRoot) return;
    let edge: 'top' | 'bottom' = 'bottom';
    if (event.currentTarget.classList.contains('swan-sidebar-section-head')) {
      edge = 'top';
    } else if (event.currentTarget.classList.contains('swan-sidebar-root-documents')) {
      const firstItem = event.currentTarget.querySelector<HTMLElement>(
        ':scope > .swan-sidebar-doc-item',
      );
      const firstRect = firstItem?.getBoundingClientRect();
      if (firstRect && event.clientY < firstRect.top + firstRect.height / 2) edge = 'top';
    }
    if (rootDropEdge !== edge) setRootDropEdge(edge);
    event.preventDefault();
    clearSidebarDragPlaceholder();
    event.dataTransfer.dropEffect = 'move';
    onDragOverTarget('root');
  };

  const handleRootDrop = (event: ReactDragEvent<HTMLElement>) => {
    if (!draggingDocument) return;
    if (
      event.currentTarget.classList.contains('swan-sidebar-root-documents') &&
      event.target instanceof Element &&
      event.target.closest('.swan-document-children') &&
      dropTargetId?.startsWith('document:') &&
      hasPendingDocumentDrop()
    ) {
      event.preventDefault();
      onFinishPendingDocumentDrop(event);
      return;
    }
    if (inRootGap(event) && dropTargetId?.startsWith('document:') && hasPendingDocumentDrop()) {
      event.preventDefault();
      onFinishPendingDocumentDrop(event);
      return;
    }
    if (!canDropToRoot) return;
    event.preventDefault();
    onDropTarget(event, null);
  };

  const emptyState =
    view === 'favorites'
      ? {
          label: hasSearch ? '收藏中没有匹配的文档' : '还没有收藏文档',
          icon: <Star aria-hidden="true" size={20} strokeWidth={1.7} />,
          tone: 'is-favorite',
        }
      : view === 'recent'
        ? {
            label: hasSearch ? '最近浏览中没有匹配的文档' : '还没有浏览记录',
            icon: <Clock3 aria-hidden="true" size={20} strokeWidth={1.7} />,
            tone: 'is-recent',
          }
        : view === 'shared'
          ? {
              label: hasSearch ? '共享文档中没有匹配项' : '还没有人向你共享文档',
              icon: <Users aria-hidden="true" size={20} strokeWidth={1.7} />,
              tone: 'is-shared',
            }
          : hasSearch
            ? {
                label: '没有匹配的文档',
                icon: <SearchX aria-hidden="true" size={20} strokeWidth={1.7} />,
                tone: 'is-search',
              }
            : {
                label: '这里还没有文档',
                icon: <FileText aria-hidden="true" size={20} strokeWidth={1.7} />,
                tone: 'is-document',
              };

  return (
    <div className="swan-sidebar-scroll">
      <div
        className={['swan-sidebar-section-head', rootIsDropTarget ? 'is-drop-target' : '']
          .filter(Boolean)
          .join(' ')}
        onDragOver={handleRootDragOver}
        onDrop={handleRootDrop}
      >
        <span className="swan-sidebar-section-copy">
          <OverflowText text={sectionTitle} className="swan-sidebar-section-title" />
          {sectionSummary && <small>{sectionSummary}</small>}
        </span>
      </div>

      <div className={showDocumentTree ? 'swan-sidebar-doc-list is-tree' : 'swan-sidebar-doc-list'}>
        {listLoading && documents.length === 0 ? (
          <SidebarListSkeleton />
        ) : showDocumentTree ? (
          <div className="swan-sidebar-tree">
            <div
              className={
                rootIsDropTarget
                  ? 'swan-sidebar-root-documents is-drop-target'
                  : 'swan-sidebar-root-documents'
              }
              onDragOver={handleRootDragOver}
              onDrop={handleRootDrop}
            >
              {renderDocumentRows(rootDocuments)}
              {rootIsDropTarget && (
                <span
                  className={
                    rootDropEdge === 'top'
                      ? 'swan-doc-drop-indicator is-before swan-root-drop-indicator is-top'
                      : 'swan-doc-drop-indicator is-after swan-root-drop-indicator'
                  }
                  aria-hidden="true"
                >
                  <span className="swan-doc-drop-arrow" />
                  <span className="swan-doc-drop-line" />
                </span>
              )}
            </div>
            {documents.length === 0 && (
              <div className="swan-sidebar-empty">
                <span className={`swan-sidebar-empty-icon ${emptyState.tone}`}>
                  {emptyState.icon}
                </span>
                <span>{emptyState.label}</span>
              </div>
            )}
          </div>
        ) : !listLoading && documents.length === 0 ? (
          <div className="swan-sidebar-empty">
            <span className={`swan-sidebar-empty-icon ${emptyState.tone}`}>{emptyState.icon}</span>
            <span>{emptyState.label}</span>
          </div>
        ) : (
          renderDocumentRows(documents)
        )}
        {!listLoading && hasMore && (
          <Button
            className="swan-sidebar-load-more"
            type="text"
            size="small"
            icon={
              loadingMore ? undefined : (
                <ChevronDown
                  className="swan-icon-tone-slate"
                  aria-hidden="true"
                  size={14}
                  strokeWidth={1.8}
                />
              )
            }
            loading={loadingMore}
            onClick={onLoadMore}
          >
            {loadingMore ? '正在载入…' : '载入更多文档'}
          </Button>
        )}
      </div>
    </div>
  );
}
