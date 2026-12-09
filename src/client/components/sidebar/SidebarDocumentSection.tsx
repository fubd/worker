import type { DragEvent as ReactDragEvent, ReactNode } from 'react';
import { Button, type MenuProps } from 'antd';
import {
  ArrowUpToLine,
  ChevronDown,
  Clock3,
  FileText,
  SearchX,
  Star,
  Trash2,
  Users,
} from 'lucide-react';

import { isPublicId, type PublicId } from '@/shared/ids';
import type { DocumentSummary, FolderSummary } from '@/shared/types';
import { buildFolderTree } from '../../folder-utils';
import type { SidebarDragPayload } from '../../sidebar-drag';
import type { DocumentView, FolderScope } from '../../workspace-utils';
import { SidebarListSkeleton } from '../LoadingSkeletons';
import { OverflowText } from '../OverflowText';
import { FolderCreateForm, FolderTreeItem } from '../SidebarFolderTree';

export interface SidebarSectionContext {
  creatingFolder: boolean;
  creatingFolderParentId: PublicId | null;
  documents: DocumentSummary[];
  documentsByFolder: Map<PublicId, DocumentSummary[]>;
  dropTargetId: string | null;
  draggingItem: SidebarDragPayload | null;
  expandedFolderIds: Set<PublicId>;
  folders: FolderSummary[];
  folderDraft: string;
  folderSaving: boolean;
  allowCreate: boolean;
  allowManage: boolean;
  folderScope: FolderScope;
  folderTree: ReturnType<typeof buildFolderTree>;
  hasMore: boolean;
  hasSearch: boolean;
  listLoading: boolean;
  loadingMore: boolean;
  rootDocuments: DocumentSummary[];
  sectionSummary: string | null;
  sectionTitle: string;
  showDocumentTree: boolean;
  view: DocumentView;
  getFolderMenuItems: (folder: FolderSummary) => MenuProps['items'];
  renderDocumentRows: (items: DocumentSummary[], depth?: number) => ReactNode;
  onBeginDrag: (event: ReactDragEvent<HTMLElement>, payload: SidebarDragPayload) => void;
  onCancelFolderCreate: () => void;
  onCreateFolder: (parentId: PublicId | null) => void;
  onDragEnd: () => void;
  onDragLeaveTarget: (targetId: string) => void;
  onDragOverTarget: (targetId: string) => void;
  onDropTarget: (event: ReactDragEvent<HTMLElement>, parentId: PublicId | null) => void;
  onEditFolder: (folder: FolderSummary) => void;
  onFolderCreateDocument: (folder: FolderSummary) => void;
  onFolderDraftChange: (value: string) => void;
  onFolderMenuAction: (folder: FolderSummary, key: string) => void;
  onLoadMore: () => void;
  onSetExpanded: (folderId: PublicId, expanded: boolean) => void;
  onAddExpandedFolder: (folderId: PublicId) => void;
  onSubmitFolderCreate: () => void;
}

export function SidebarDocumentSection({ ctx }: { ctx: SidebarSectionContext }) {
  const {
    creatingFolder,
    creatingFolderParentId,
    documents,
    documentsByFolder,
    dropTargetId,
    draggingItem,
    expandedFolderIds,
    folders,
    folderDraft,
    folderSaving,
    allowCreate,
    allowManage,
    folderScope,
    folderTree,
    hasMore,
    hasSearch,
    listLoading,
    loadingMore,
    rootDocuments,
    sectionSummary,
    sectionTitle,
    showDocumentTree,
    view,
    getFolderMenuItems,
    renderDocumentRows,
    onBeginDrag,
    onCancelFolderCreate,
    onCreateFolder,
    onDragEnd,
    onDragLeaveTarget,
    onDragOverTarget,
    onDropTarget,
    onEditFolder,
    onFolderCreateDocument,
    onFolderDraftChange,
    onFolderMenuAction,
    onLoadMore,
    onSetExpanded,
    onSubmitFolderCreate,
    onAddExpandedFolder,
  } = ctx;
  const draggingToRoot = Boolean(draggingItem) && view === 'documents';
  const rootIsDropTarget = dropTargetId === 'folder-root';
  const handleRootDragOver = (event: ReactDragEvent<HTMLElement>) => {
    if (!draggingToRoot) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    onDragOverTarget('folder-root');
  };
  const handleRootDrop = (event: ReactDragEvent<HTMLElement>) => {
    if (!draggingToRoot) return;
    event.preventDefault();
    onDropTarget(event, null);
  };
  const emptyState =
    view === 'trash'
      ? {
          label: '回收站是空的',
          icon: <Trash2 aria-hidden="true" size={20} strokeWidth={1.7} />,
          tone: 'is-trash',
        }
      : view === 'favorites'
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
        className={[
          'swan-sidebar-section-head',
          draggingToRoot ? 'is-drag-active' : '',
          rootIsDropTarget ? 'is-drop-target' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onDragOver={handleRootDragOver}
        onDrop={handleRootDrop}
      >
        {draggingToRoot ? (
          <span className="swan-sidebar-root-drop">
            <ArrowUpToLine
              className="swan-icon-tone-blue"
              aria-hidden="true"
              size={15}
              strokeWidth={1.8}
            />
            <span>移到顶层</span>
            <small>松开后与一级内容同级</small>
          </span>
        ) : (
          <span className="swan-sidebar-section-copy">
            <OverflowText text={sectionTitle} className="swan-sidebar-section-title" />
            {sectionSummary && <small>{sectionSummary}</small>}
          </span>
        )}
      </div>

      <div className={showDocumentTree ? 'swan-sidebar-doc-list is-tree' : 'swan-sidebar-doc-list'}>
        {listLoading && documents.length === 0 ? (
          <SidebarListSkeleton />
        ) : showDocumentTree ? (
          <div className="swan-sidebar-tree">
            {view === 'documents' && creatingFolder && creatingFolderParentId === null && (
              <FolderCreateForm
                draft={folderDraft}
                saving={folderSaving}
                onCancel={onCancelFolderCreate}
                onChange={onFolderDraftChange}
                onSubmit={onSubmitFolderCreate}
              />
            )}

            <div
              className={
                rootIsDropTarget
                  ? 'swan-sidebar-root-documents is-drop-target'
                  : 'swan-sidebar-root-documents'
              }
              onDragOver={handleRootDragOver}
              onDrop={handleRootDrop}
            >
              {draggingItem?.kind === 'folder' && (
                <div
                  className={
                    rootIsDropTarget
                      ? 'swan-sidebar-root-drop-surface is-drop-target'
                      : 'swan-sidebar-root-drop-surface'
                  }
                  aria-hidden="true"
                  onDragOver={(event) => {
                    event.stopPropagation();
                    handleRootDragOver(event);
                  }}
                  onDrop={(event) => {
                    event.stopPropagation();
                    handleRootDrop(event);
                  }}
                />
              )}
              {renderDocumentRows(rootDocuments)}
            </div>

            {folderTree.map((node) => (
              <FolderTreeItem
                key={node.folder.id}
                activeFolderId={isPublicId(folderScope) ? folderScope : null}
                creatingFolder={creatingFolder}
                creatingFolderParentId={creatingFolderParentId}
                documentsByFolder={documentsByFolder}
                draggingItem={draggingItem}
                dropTargetId={dropTargetId}
                expandedFolderIds={expandedFolderIds}
                folders={folders}
                folderDraft={folderDraft}
                folderSaving={folderSaving}
                allowCreate={allowCreate}
                allowManage={allowManage}
                getFolderMenuItems={getFolderMenuItems}
                node={node}
                rootLevel
                onBeginDrag={onBeginDrag}
                onCancelFolderCreate={onCancelFolderCreate}
                onDragEnd={onDragEnd}
                onDragLeaveTarget={onDragLeaveTarget}
                onDragOverTarget={onDragOverTarget}
                onDropTarget={onDropTarget}
                onEditFolder={onEditFolder}
                onFolderCreateChild={(folder) => {
                  onAddExpandedFolder(folder.id);
                  onCreateFolder(folder.id);
                }}
                onFolderCreateDocument={(folder) => onFolderCreateDocument(folder)}
                onFolderMenuAction={onFolderMenuAction}
                onFolderDraftChange={onFolderDraftChange}
                onSubmitFolderCreate={onSubmitFolderCreate}
                onSetExpanded={onSetExpanded}
                renderDocuments={renderDocumentRows}
              />
            ))}

            {documents.length === 0 && folders.length === 0 && (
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
