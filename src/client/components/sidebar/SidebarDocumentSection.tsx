import type { ReactNode } from 'react';
import { Button } from 'antd';
import { ChevronDown, Clock3, FileText, SearchX, Star, Users } from 'lucide-react';

import type { DocumentSummary } from '@/shared/types';
import type { SidebarDropTarget } from '../../document-drop-zone';
import type { DocumentView } from '../../workspace-utils';
import { SidebarListSkeleton } from '../LoadingSkeletons';
import { OverflowText } from '../OverflowText';

export interface SidebarSectionContext {
  documents: DocumentSummary[];
  dropTarget: SidebarDropTarget | null;
  headerAction: ReactNode;
  hasMore: boolean;
  hasSearch: boolean;
  listLoading: boolean;
  loadingMore: boolean;
  rootDocuments: DocumentSummary[];
  sectionTitle: string;
  showDocumentTree: boolean;
  view: DocumentView;
  renderDocumentRows: (items: DocumentSummary[], depth?: number) => ReactNode;
  onLoadMore: () => void;
}

export function SidebarDocumentSection({ ctx }: { ctx: SidebarSectionContext }) {
  const {
    documents,
    dropTarget,
    headerAction,
    hasMore,
    hasSearch,
    listLoading,
    loadingMore,
    rootDocuments,
    sectionTitle,
    showDocumentTree,
    view,
    renderDocumentRows,
    onLoadMore,
  } = ctx;
  const rootDropEdge = dropTarget?.kind === 'root' ? dropTarget.edge : null;
  const rootIsDropTarget = rootDropEdge !== null;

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
      >
        <span className="swan-sidebar-section-copy">
          <OverflowText text={sectionTitle} className="swan-sidebar-section-title" />
        </span>
        {headerAction}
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
            >
              {renderDocumentRows(rootDocuments)}
              {rootIsDropTarget && (
                <span
                  className={
                    rootDropEdge === 'before'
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
