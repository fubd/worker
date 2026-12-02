import type { DragEvent as ReactDragEvent, ReactNode } from 'react';
import { Button, Dropdown, Tooltip, type MenuProps } from 'antd';
import {
  CheckSquare,
  ChevronDown,
  Clock3,
  FileText,
  FileUp,
  FolderPlus,
  MoreVertical,
  Plus,
  SearchX,
  Star,
  Trash2,
  X,
} from 'lucide-react';

import { isPublicId, type PublicId } from '@/shared/ids';
import type { DocumentSummary, FolderSummary } from '@/shared/types';
import { buildFolderTree } from '../../folder-utils';
import type { SidebarDragPayload } from '../../sidebar-drag';
import type { DocumentView, FolderScope, SaveState } from '../../workspace-utils';
import { SidebarListSkeleton } from '../LoadingSkeletons';
import { OverflowText } from '../OverflowText';
import { FolderCreateForm, FolderTreeItem } from '../SidebarFolderTree';

export interface SidebarSectionContext {
  activeDocument: DocumentSummary | null;
  allSelected: boolean;
  allSelectedFavorite: boolean;
  batchBusy: boolean;
  batchMenuItems: MenuProps['items'];
  creating: boolean;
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
  folderScope: FolderScope;
  folderTree: ReturnType<typeof buildFolderTree>;
  hasMore: boolean;
  hasSearch: boolean;
  listLoading: boolean;
  loadingMore: boolean;
  rootDocuments: DocumentSummary[];
  saveState: SaveState;
  sectionSummary: string | null;
  sectionTitle: string;
  selectedCount: number;
  selectedIds: PublicId[];
  selectionMode: boolean;
  showDocumentTree: boolean;
  view: DocumentView;
  getFolderMenuItems: (folder: FolderSummary) => MenuProps['items'];
  renderDocumentRows: (items: DocumentSummary[], depth?: number) => ReactNode;
  onBeginDrag: (event: ReactDragEvent<HTMLElement>, payload: SidebarDragPayload) => void;
  onBatchDelete: (ids: PublicId[]) => void;
  onBatchExport: (ids: PublicId[]) => void;
  onBatchFavorite: (ids: PublicId[], favorite: boolean) => void;
  onCancelFolderCreate: () => void;
  onClearSelection: () => void;
  onCreate: () => void;
  onCreateChildDocument: (parent: DocumentSummary) => void;
  onCreateFolder: (parentId: PublicId | null) => void;
  onDragEnd: () => void;
  onDragLeaveTarget: (targetId: string) => void;
  onDragOverTarget: (targetId: string) => void;
  onDropTarget: (event: ReactDragEvent<HTMLElement>, parentId: PublicId | null) => void;
  onEditFolder: (folder: FolderSummary) => void;
  onFolderCreateDocument: (folder: FolderSummary) => void;
  onFolderDraftChange: (value: string) => void;
  onFolderMenuAction: (folder: FolderSummary, key: string) => void;
  onImport: () => void;
  onLoadMore: () => void;
  onSetExpanded: (folderId: PublicId, expanded: boolean) => void;
  onAddExpandedFolder: (folderId: PublicId) => void;
  onSubmitFolderCreate: () => void;
  onToggleSelectAll: (selected: boolean) => void;
  onToggleSelectionMode: () => void;
}

export function SidebarDocumentSection({ ctx }: { ctx: SidebarSectionContext }) {
  const {
    activeDocument,
    allSelected,
    allSelectedFavorite,
    batchBusy,
    batchMenuItems,
    creating,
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
    folderScope,
    folderTree,
    hasMore,
    hasSearch,
    listLoading,
    loadingMore,
    rootDocuments,
    saveState,
    sectionSummary,
    sectionTitle,
    selectedCount,
    selectedIds,
    selectionMode,
    showDocumentTree,
    view,
    getFolderMenuItems,
    renderDocumentRows,
    onBeginDrag,
    onBatchDelete,
    onBatchExport,
    onBatchFavorite,
    onCancelFolderCreate,
    onClearSelection,
    onCreate,
    onCreateChildDocument,
    onCreateFolder,
    onDragEnd,
    onDragLeaveTarget,
    onDragOverTarget,
    onDropTarget,
    onEditFolder,
    onFolderCreateDocument,
    onFolderDraftChange,
    onFolderMenuAction,
    onImport,
    onLoadMore,
    onSetExpanded,
    onSubmitFolderCreate,
    onToggleSelectAll,
    onToggleSelectionMode,
    onAddExpandedFolder,
  } = ctx;
  const createMenuItems: MenuProps['items'] = [
    {
      key: 'document',
      label: '新建文档',
      icon: (
        <FileText
          className="swan-menu-icon is-document swan-icon-tone-blue"
          aria-hidden="true"
          size={17}
          strokeWidth={1.8}
        />
      ),
      disabled: creating || saveState === 'conflict',
    },
    ...(activeDocument
      ? [
          {
            key: 'child-document',
            label: '新建子文档',
            icon: (
              <FileText
                className="swan-menu-icon is-child-document swan-icon-tone-violet"
                aria-hidden="true"
                size={17}
                strokeWidth={1.8}
              />
            ),
            disabled: creating || saveState === 'conflict',
          },
        ]
      : []),
    {
      key: 'folder',
      label: '新建分组',
      icon: (
        <FolderPlus
          className="swan-menu-icon is-folder swan-icon-tone-amber"
          aria-hidden="true"
          size={17}
          strokeWidth={1.8}
        />
      ),
    },
    {
      key: 'import',
      label: '导入文档',
      icon: (
        <FileUp
          className="swan-menu-icon is-import swan-icon-tone-teal"
          aria-hidden="true"
          size={17}
          strokeWidth={1.8}
        />
      ),
      disabled: creating || saveState === 'conflict',
    },
    { type: 'divider' },
    {
      key: 'select',
      label: '批量选择',
      icon: (
        <CheckSquare
          className="swan-icon-tone-violet"
          aria-hidden="true"
          size={17}
          strokeWidth={1.8}
        />
      ),
      disabled: listLoading || documents.length === 0,
    },
  ];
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
        className={
          dropTargetId === 'folder-root'
            ? 'swan-sidebar-section-head is-drop-target'
            : 'swan-sidebar-section-head'
        }
        onDragOver={(event) => {
          if (!draggingItem || view !== 'documents') return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          onDragOverTarget('folder-root');
        }}
        onDragLeave={(event) => {
          if (view !== 'documents') return;
          event.stopPropagation();
          onDragLeaveTarget('folder-root');
        }}
        onDrop={(event) => {
          if (view !== 'documents') return;
          event.preventDefault();
          onDropTarget(event, null);
        }}
      >
        {selectionMode ? (
          <span className="swan-sidebar-section-copy swan-sidebar-selection-copy">
            <button
              type="button"
              className="swan-sidebar-select-all"
              aria-pressed={allSelected}
              disabled={batchBusy || documents.length === 0}
              onClick={() => onToggleSelectAll(!allSelected)}
            >
              {allSelected ? '取消全选' : '全选'}
            </button>
            <small>
              已选 {selectedCount} 篇，共 {documents.length} 篇
            </small>
          </span>
        ) : (
          <span className="swan-sidebar-section-copy">
            <OverflowText text={sectionTitle} className="swan-sidebar-section-title" />
            {sectionSummary && <small>{sectionSummary}</small>}
          </span>
        )}
        <span className="swan-sidebar-section-actions">
          {selectionMode ? (
            <Tooltip title="退出批量选择">
              <button
                type="button"
                className="swan-sidebar-add"
                aria-label="退出批量选择"
                disabled={batchBusy}
                onClick={onClearSelection}
              >
                <X
                  className="swan-icon-tone-slate"
                  aria-hidden="true"
                  size={15}
                  strokeWidth={1.8}
                />
              </button>
            </Tooltip>
          ) : (
            <>
              {!sectionSummary && !showDocumentTree && (
                <span className="swan-sidebar-count">
                  {String(documents.length).padStart(2, '0')}
                </span>
              )}
              {view === 'documents' && (
                <Dropdown
                  trigger={['click']}
                  placement="bottomRight"
                  destroyOnHidden
                  overlayClassName="swan-create-menu"
                  menu={{
                    items: createMenuItems,
                    onClick: ({ key }) => {
                      if (key === 'document') onCreate();
                      if (key === 'child-document' && activeDocument) {
                        onCreateChildDocument(activeDocument);
                      }
                      if (key === 'folder') onCreateFolder(null);
                      if (key === 'import') onImport();
                      if (key === 'select') onToggleSelectionMode();
                    },
                  }}
                >
                  <button
                    type="button"
                    className="swan-sidebar-create"
                    aria-label="新建"
                    aria-haspopup="menu"
                  >
                    <Plus aria-hidden="true" size={15} strokeWidth={2} />
                    <span>新建</span>
                    <ChevronDown
                      className="swan-sidebar-create-chevron"
                      aria-hidden="true"
                      size={12}
                      strokeWidth={2}
                    />
                  </button>
                </Dropdown>
              )}
            </>
          )}
        </span>
      </div>

      {selectionMode && (
        <div
          className="swan-sidebar-batch-actions"
          aria-label="批量文档操作"
          aria-busy={batchBusy || undefined}
        >
          <Dropdown
            trigger={['click']}
            placement="bottomLeft"
            destroyOnHidden
            disabled={batchBusy || selectedCount === 0}
            menu={{
              items: batchMenuItems,
              onClick: ({ key }) => {
                if (key === 'favorite') {
                  onBatchFavorite(selectedIds, !allSelectedFavorite);
                }
                if (key === 'export') onBatchExport(selectedIds);
                if (key === 'delete') onBatchDelete(selectedIds);
              },
            }}
          >
            <Button
              className="swan-sidebar-batch-more"
              type="text"
              icon={<MoreVertical aria-hidden="true" size={16} strokeWidth={1.8} />}
              aria-label="所选文档操作"
              disabled={batchBusy || selectedCount === 0}
            />
          </Dropdown>
          <span className="swan-sidebar-batch-status" aria-live="polite">
            {batchBusy ? '处理中…' : `已选 ${selectedCount} 项`}
          </span>
        </div>
      )}

      <div className={showDocumentTree ? 'swan-sidebar-doc-list is-tree' : 'swan-sidebar-doc-list'}>
        {listLoading && documents.length === 0 ? (
          <SidebarListSkeleton />
        ) : showDocumentTree ? (
          <div className="swan-sidebar-tree">
            {creatingFolder && creatingFolderParentId === null && (
              <FolderCreateForm
                draft={folderDraft}
                saving={folderSaving}
                onCancel={onCancelFolderCreate}
                onChange={onFolderDraftChange}
                onSubmit={onSubmitFolderCreate}
              />
            )}

            <div className="swan-sidebar-root-documents">{renderDocumentRows(rootDocuments)}</div>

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
