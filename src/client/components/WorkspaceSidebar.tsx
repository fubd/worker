import { useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';

import { isPublicId, type PublicId } from '@/shared/ids';
import type { AuthUser, DocumentPlacement, DocumentSummary, FolderSummary } from '@/shared/types';
import { api } from '../api/client';
import { buildFlatDocumentLocations, buildSidebarData } from '../sidebar/sidebar-data';
import { useSidebarDrag } from '../sidebar/useSidebarDrag';
import { useSidebarResize } from '../sidebar/useSidebarResize';
import { SidebarDocumentRows, type SidebarRowContext } from './sidebar/SidebarDocumentRows';
import type { SidebarSectionContext } from './sidebar/SidebarDocumentSection';
import { documentMenuItems, folderMenuItems } from './sidebar/sidebar-menus';
import { useSidebarFolders } from './sidebar/useSidebarFolders';
import { WorkspaceSidebarPanel } from './sidebar/WorkspaceSidebarPanel';
import { WorkspaceSidebarRail } from './sidebar/WorkspaceSidebarRail';
import { type DocumentView, type FolderScope } from '../workspace-utils';
import { useWorkspaceStore } from '../workspace/store';

interface WorkspaceSidebarProps {
  activeFolderId: PublicId | null;
  folderScope: FolderScope;
  isOpen: boolean;
  searchValue: string;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  user: AuthUser;
  view: DocumentView;
  onDeleteDocument: (document: DocumentSummary) => void;
  onSignOut: () => void;
  onSidebarWidthChange: (width: number) => void;
  onSidebarWidthCommit: () => void;
  onToggleSidebar: () => void;
}

export function WorkspaceSidebar({
  activeFolderId,
  folderScope,
  isOpen,
  searchValue,
  sidebarCollapsed,
  sidebarWidth,
  user,
  view,
  onDeleteDocument,
  onSignOut,
  onSidebarWidthChange,
  onSidebarWidthCommit,
  onToggleSidebar,
}: WorkspaceSidebarProps) {
  'use no memo';

  const {
    activeId,
    cancelCreateFolder,
    cancelDocumentPrefetch,
    changeSearch,
    createDocument,
    createFolder,
    creating,
    creatingFolder,
    creatingFolderParentId,
    deletingDocumentId,
    documentChildren,
    documents,
    expandedDocumentIds,
    folderName: folderDraft,
    folderSaving,
    folders,
    listLoading,
    loadMoreDocuments,
    loadingMore,
    moveDocument,
    moveFolder,
    nextCursor,
    openCreateFolder,
    openEditFolder,
    patch,
    prefetchDocument,
    reorderDocument,
    requestDeleteFolder,
    saveState,
    selectDocument,
    toggleDocumentExpanded,
    toggleFavorite,
    togglePinned,
  } = useWorkspaceStore(
    useShallow((state) => ({
      activeId: state.activeId,
      cancelCreateFolder: state.cancelCreateFolder,
      cancelDocumentPrefetch: state.cancelDocumentPrefetch,
      changeSearch: state.changeSearch,
      createDocument: state.createDocument,
      createFolder: state.createFolder,
      creating: state.creating,
      creatingFolder: state.creatingFolder,
      creatingFolderParentId: state.creatingFolderParentId,
      deletingDocumentId: state.deletingDocumentId,
      documentChildren: state.documentChildren,
      documents: state.documents,
      expandedDocumentIds: state.expandedDocumentIds,
      folderName: state.folderName,
      folderSaving: state.folderSaving,
      folders: state.folders,
      listLoading: state.listLoading,
      loadMoreDocuments: state.loadMoreDocuments,
      loadingMore: state.loadingMore,
      moveDocument: state.moveDocument,
      moveFolder: state.moveFolder,
      nextCursor: state.nextCursor,
      openCreateFolder: state.openCreateFolder,
      openEditFolder: state.openEditFolder,
      patch: state.patch,
      prefetchDocument: state.prefetchDocument,
      reorderDocument: state.reorderDocument,
      requestDeleteFolder: state.requestDeleteFolder,
      saveState: state.saveState,
      selectDocument: state.selectDocument,
      toggleDocumentExpanded: state.toggleDocumentExpanded,
      toggleFavorite: state.toggleFavorite,
      togglePinned: state.togglePinned,
    })),
  );

  const hasMore = nextCursor !== null;
  const closeSidebar = () => patch({ sidebarOpen: false });
  const onCreate = () => {
    closeSidebar();
    void createDocument();
  };
  const onCreateChildDocument = (parent: DocumentSummary) => {
    closeSidebar();
    void createDocument(parent);
  };
  const onFolderCreateDocument = (folder: FolderSummary) => {
    closeSidebar();
    void createDocument(null, folder.id);
  };
  const onImport = () => patch({ sidebarOpen: false, importOpen: true });
  const onNavigate = closeSidebar;
  const onSelect = (id: PublicId) => {
    closeSidebar();
    void selectDocument(id);
  };
  const onShareFolder = (folder: FolderSummary) => patch({ folderMembersOpen: folder });
  const onFolderDraftChange = (value: string) => patch({ folderName: value });
  const onCreateFolder = (parentId: PublicId | null) => openCreateFolder(parentId);
  const onCancelFolderCreate = cancelCreateFolder;
  const onDeleteFolder = requestDeleteFolder;
  const onEditFolder = openEditFolder;
  const onSubmitFolderCreate = () => void createFolder();
  const onLoadMore = () => void loadMoreDocuments();
  const onMoveDocument = (document: DocumentSummary, folderId: PublicId | null) =>
    void moveDocument(document, folderId);
  const onMoveDocumentToParent = (
    document: DocumentSummary,
    folderId: PublicId | null,
    parentId: PublicId | null,
  ) => moveDocument(document, folderId, parentId);
  const onMoveFolder = (folder: FolderSummary, parentId: PublicId | null) =>
    void moveFolder(folder, parentId);
  const onReorderDocument = (
    document: DocumentSummary,
    target: DocumentSummary,
    placement: DocumentPlacement,
  ) => reorderDocument(document, target, placement);
  const onSearchChange = changeSearch;
  const onPrefetchDocument = prefetchDocument;
  const onCancelDocumentPrefetch = cancelDocumentPrefetch;
  const onToggleFavorite = (document: DocumentSummary) => void toggleFavorite(document);
  const onToggleDocumentExpanded = (documentId: PublicId) =>
    void toggleDocumentExpanded(documentId);
  const onTogglePinned = (document: DocumentSummary) => void togglePinned(document);

  const hasSearch = searchValue.trim().length > 0;
  const [notificationUnread, setNotificationUnread] = useState(0);
  const [moveTargets, setMoveTargets] = useState<DocumentSummary[] | null>(null);
  const moveTargetsLoadingRef = useRef(false);
  const loadDocumentMoveTargets = () => {
    if (moveTargetsLoadingRef.current) return;
    moveTargetsLoadingRef.current = true;
    void api
      .listDocumentMoveTargets()
      .then(({ items }) => setMoveTargets(items))
      .catch(() => {
        // 请求失败时继续使用已加载的文档作为可选目标，下次打开菜单会重试。
      })
      .finally(() => {
        moveTargetsLoadingRef.current = false;
      });
  };
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { expandedFolderIds, setExpandedFolderIds, setFolderExpanded } = useSidebarFolders({
    activeFolderId,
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
  const flatDocumentLocations =
    hasSearch || view !== 'documents'
      ? buildFlatDocumentLocations(documents, folders)
      : new Map<PublicId, string>();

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
    dropTargetId: drag.dropTargetId,
    activeId,
    expandedDocumentIds,
    saveState,
    deletingDocumentId,
    draggingItem: drag.draggingItem,
    flatDocumentLocations,
    flat: hasSearch || view !== 'documents',
    moveTargets,
    onLoadDocumentMoveTargets: loadDocumentMoveTargets,
    allowDocumentReorder: !hasSearch && (view === 'documents' || view === 'favorites'),
    documents,
    allChildDocuments: sidebarData.allChildDocuments,
    documentChildren,
    getDocumentMenuItems: (document) =>
      documentMenuItems(folders, documents, sidebarData.allChildDocuments, document, moveTargets),
    onBeginDrag: drag.beginDrag,
    onDropDocument: drag.finishDocumentDrop,
    onDragEnd: drag.handleDragEnd,
    onDragOverTarget: drag.handleDragOverTarget,
    onDragLeaveTarget: drag.handleDragLeaveTarget,
    onRememberDocumentDrop: drag.rememberDocumentDrop,
    onDeleteDocument,
    onCreateChildDocument,
    onMoveDocument,
    onMoveDocumentToParent,
    onPrefetchDocument,
    onCancelDocumentPrefetch,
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
    onDragEnd: drag.handleDragEnd,
    onDragLeaveTarget: drag.handleDragLeaveTarget,
    onDragOverTarget: drag.handleDragOverTarget,
    onDropTarget: drag.finishDrop,
    hasPendingDocumentDrop: drag.hasPendingDocumentDrop,
    onFinishPendingDocumentDrop: drag.finishPendingDocumentDrop,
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
