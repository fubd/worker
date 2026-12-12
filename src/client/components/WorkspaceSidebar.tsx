import { useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

import { isPublicId, type PublicId } from '@/shared/ids';
import type { AuthUser, DocumentPlacement, DocumentSummary, FolderSummary } from '@/shared/types';
import { buildSidebarData } from '../sidebar/sidebar-data';
import { useSidebarDrag } from '../sidebar/useSidebarDrag';
import { useSidebarResize } from '../sidebar/useSidebarResize';
import { SidebarDocumentRows, type SidebarRowContext } from './sidebar/SidebarDocumentRows';
import type { SidebarSectionContext } from './sidebar/SidebarDocumentSection';
import { documentMenuItems, folderMenuItems } from './sidebar/sidebar-menus';
import { useSidebarFolders } from './sidebar/useSidebarFolders';
import { WorkspaceSidebarPanel } from './sidebar/WorkspaceSidebarPanel';
import { WorkspaceSidebarRail } from './sidebar/WorkspaceSidebarRail';
import { type DocumentView, type FolderScope, type SaveState } from '../workspace-utils';

interface WorkspaceSidebarProps {
  activeId: PublicId | null;
  creating: boolean;
  creatingFolder: boolean;
  creatingFolderParentId: PublicId | null;
  deletingDocumentId: PublicId | null;
  documents: DocumentSummary[];
  documentChildren: Record<PublicId, DocumentSummary[]>;
  expandedDocumentIds: ReadonlySet<PublicId>;
  folderDraft: string;
  folderScope: FolderScope;
  folderSaving: boolean;
  folders: FolderSummary[];
  hasMore: boolean;
  isOpen: boolean;
  listLoading: boolean;
  loadingMore: boolean;
  purgingId: PublicId | null;
  restoringId: PublicId | null;
  saveState: SaveState;
  searchValue: string;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  user: AuthUser;
  view: DocumentView;
  onCancelFolderCreate: () => void;
  onCreate: () => void;
  onCreateFolder: (parentId: PublicId | null) => void;
  onDeleteDocument: (document: DocumentSummary) => void;
  onDeleteFolder: (folder: FolderSummary) => void;
  onEditFolder: (folder: FolderSummary) => void;
  onFolderCreateDocument: (folder: FolderSummary) => void;
  onFolderDraftChange: (value: string) => void;
  onShareFolder: (folder: FolderSummary) => void;
  onImport: () => void;
  onLoadMore: () => void;
  onMoveDocument: (document: DocumentSummary, folderId: PublicId | null) => void;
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
  onNavigate: () => void;
  onPermanentlyDelete: (document: DocumentSummary) => void;
  onPrefetchDocument: (documentId: PublicId) => void;
  onCancelDocumentPrefetch: (documentId: PublicId) => void;
  onRestore: (document: DocumentSummary) => void;
  onSearchChange: (value: string) => void;
  onSelect: (id: PublicId) => void;
  onCreateChildDocument: (parent: DocumentSummary) => void;
  onSignOut: () => void;
  onSidebarWidthChange: (width: number) => void;
  onSidebarWidthCommit: () => void;
  onSubmitFolderCreate: () => void;
  onToggleFavorite: (document: DocumentSummary) => void;
  onToggleDocumentExpanded: (documentId: PublicId) => void;
  onTogglePinned: (document: DocumentSummary) => void;
  onToggleSidebar: () => void;
}

export function WorkspaceSidebar({
  activeId,
  creating,
  creatingFolder,
  creatingFolderParentId,
  deletingDocumentId,
  documents,
  documentChildren,
  expandedDocumentIds,
  folderDraft,
  folderScope,
  folderSaving,
  folders,
  hasMore,
  isOpen,
  listLoading,
  loadingMore,
  purgingId,
  restoringId,
  saveState,
  searchValue,
  sidebarCollapsed,
  sidebarWidth,
  user,
  view,
  onCancelFolderCreate,
  onCreate,
  onCreateFolder,
  onDeleteDocument,
  onDeleteFolder,
  onEditFolder,
  onFolderCreateDocument,
  onFolderDraftChange,
  onShareFolder,
  onImport,
  onLoadMore,
  onMoveDocument,
  onMoveDocumentToParent,
  onMoveFolder,
  onReorderDocument,
  onNavigate,
  onPermanentlyDelete,
  onPrefetchDocument,
  onCancelDocumentPrefetch,
  onRestore,
  onSearchChange,
  onSelect,
  onCreateChildDocument,
  onSignOut,
  onSidebarWidthChange,
  onSidebarWidthCommit,
  onSubmitFolderCreate,
  onToggleFavorite,
  onToggleDocumentExpanded,
  onTogglePinned,
  onToggleSidebar,
}: WorkspaceSidebarProps) {
  'use no memo';

  const hasSearch = searchValue.trim().length > 0;
  const [notificationUnread, setNotificationUnread] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { expandedFolderIds, setExpandedFolderIds, setFolderExpanded } = useSidebarFolders({
    activeId,
    documents,
    folderScope,
    folders,
    searchValue,
    view,
  });
  const drag = useSidebarDrag({
    documentChildren,
    documents,
    folders,
    onMoveDocumentToParent,
    onMoveFolder,
    onReorderDocument,
  });
  const resize = useSidebarResize({
    onSidebarWidthChange,
    onSidebarWidthCommit,
    sidebarCollapsed,
    sidebarWidth,
  });
  const sidebarData = buildSidebarData({
    documentChildren,
    documents,
    folderScope,
    folders,
    hasSearch,
    view,
  });

  const toggleSidebar = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.currentTarget.blur();
    onToggleSidebar();
  };
  const focusSearch = () => {
    if (sidebarCollapsed) onToggleSidebar();
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    });
  };
  const getFolderMenuItems = (folder: FolderSummary) => folderMenuItems(folders, folder);
  const handleFolderMenuAction = (folder: FolderSummary, key: string) => {
    if (key === 'create-child') {
      onCreateFolder(folder.id);
      return;
    }
    if (key === 'share') {
      onShareFolder(folder);
      return;
    }
    if (key === 'rename') {
      onEditFolder(folder);
      return;
    }
    if (key === 'delete') {
      onDeleteFolder(folder);
      return;
    }
    if (!key.startsWith('move:')) return;

    const target = key.slice('move:'.length);
    if (target === 'none') {
      onMoveFolder(folder, null);
    } else if (isPublicId(target)) {
      onMoveFolder(folder, target);
    }
  };

  const rowContext: SidebarRowContext = {
    view,
    activeId,
    expandedDocumentIds,
    saveState,
    deletingDocumentId,
    restoringId,
    purgingId,
    draggingItem: drag.draggingItem,
    documentDropTarget: drag.documentDropTarget,
    allowDocumentReorder: !hasSearch && (view === 'documents' || view === 'favorites'),
    documents,
    allChildDocuments: sidebarData.allChildDocuments,
    documentChildren,
    getDocumentMenuItems: (document) =>
      documentMenuItems(folders, documents, sidebarData.allChildDocuments, document),
    onBeginDrag: drag.beginDrag,
    onDocumentDragLeave: drag.handleDocumentDragLeave,
    onDocumentDragOver: drag.handleDocumentDragOver,
    onDragOverRoot: () => drag.handleDragOverTarget('folder-root'),
    onDropDocument: drag.finishDocumentDrop,
    onDropRoot: (event) => drag.finishDrop(event, null),
    onDragEnd: drag.resetDrag,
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
  };
  const renderDocumentRows = (items: DocumentSummary[], depth = 0) => (
    <SidebarDocumentRows items={items} depth={depth} ctx={rowContext} />
  );
  const sectionContext: SidebarSectionContext = {
    creatingFolder,
    creatingFolderParentId,
    documents,
    documentsByFolder: sidebarData.documentsByFolder,
    dropTargetId: drag.dropTargetId,
    draggingItem: drag.draggingItem,
    expandedFolderIds,
    folders,
    folderDraft,
    folderSaving,
    allowCreate: view === 'documents' || view === 'shared',
    allowManage: view === 'documents',
    folderScope,
    folderTree: sidebarData.folderTree,
    hasMore,
    hasSearch,
    listLoading,
    loadingMore,
    rootDocuments: sidebarData.rootDocuments,
    sectionSummary: sidebarData.sectionSummary,
    sectionTitle: sidebarData.sectionTitle,
    showDocumentTree: sidebarData.showDocumentTree,
    view,
    getFolderMenuItems,
    renderDocumentRows,
    onBeginDrag: drag.beginDrag,
    onCancelFolderCreate,
    onCreateFolder,
    onDragEnd: drag.resetDrag,
    onDragLeaveTarget: drag.handleDragLeaveTarget,
    onDragOverTarget: drag.handleDragOverTarget,
    onDropTarget: drag.finishDrop,
    onEditFolder,
    onFolderCreateDocument,
    onFolderDraftChange,
    onFolderMenuAction: handleFolderMenuAction,
    onLoadMore,
    onSetExpanded: setFolderExpanded,
    onAddExpandedFolder: (folderId) =>
      setExpandedFolderIds((current) => new Set(current).add(folderId)),
    onSubmitFolderCreate,
  };

  return (
    <aside
      id="swan-workspace-sidebar"
      className={['swan-sidebar', isOpen && 'is-open', sidebarCollapsed && 'is-collapsed']
        .filter(Boolean)
        .join(' ')}
    >
      <WorkspaceSidebarRail
        activeId={activeId}
        creating={creating}
        documents={documents}
        folderScope={folderScope}
        notificationUnread={notificationUnread}
        onCreate={onCreate}
        onCreateFolder={() => onCreateFolder(null)}
        onImport={onImport}
        onNavigate={onNavigate}
        onNotificationUnreadChange={setNotificationUnread}
        onSearchTrigger={focusSearch}
        onSignOut={onSignOut}
        saveState={saveState}
        searchValue={searchValue}
        user={user}
        view={view}
      />
      <WorkspaceSidebarPanel
        maxSidebarWidth={resize.maxSidebarWidth}
        onResizeEnd={resize.handleResizeEnd}
        onResizeKeyDown={resize.handleResizeKeyDown}
        onResizeMove={resize.handleResizeMove}
        onResizeStart={resize.handleResizeStart}
        onResizeToDefault={() => {
          resize.resizeSidebar(300);
          onSidebarWidthCommit();
        }}
        onSearchChange={onSearchChange}
        onSidebarWidthCommit={resize.finishSidebarResize}
        searchInputRef={searchInputRef}
        searchValue={searchValue}
        sectionContext={sectionContext}
        sidebarCollapsed={sidebarCollapsed}
        sidebarWidth={sidebarWidth}
      />
      <button
        type="button"
        className="swan-sidebar-layout-toggle"
        aria-controls="swan-documents-panel"
        aria-expanded={!sidebarCollapsed}
        aria-label={sidebarCollapsed ? '展开文档列表' : '收起文档列表'}
        title={sidebarCollapsed ? '展开文档列表' : '收起文档列表'}
        onClick={toggleSidebar}
      >
        {sidebarCollapsed ? (
          <PanelLeftOpen aria-hidden="true" size={16} strokeWidth={1.9} />
        ) : (
          <PanelLeftClose aria-hidden="true" size={16} strokeWidth={1.9} />
        )}
      </button>
    </aside>
  );
}
