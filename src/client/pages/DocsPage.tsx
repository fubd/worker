import { useEffect, useMemo, useState } from 'react';
import { App } from 'antd';
import { Navigate, useOutletContext } from 'react-router';
import { useShallow } from 'zustand/react/shallow';

import { WorkspaceSidebar } from '../components/WorkspaceSidebar';
import { getFolderAncestors, getFolderPathLabel } from '../folder-utils';
import type { WorkspaceOutletContext } from '../layouts/workspace-context';
import { useWorkspaceStore } from '../workspace/store';
import type { WorkspaceState } from '../workspace/store/types';
import { useDocumentActions } from '../workspace/useDocumentActions';
import { useWorkspaceRoute } from '../workspace/useWorkspaceRoute';
import { DocsHydrateFallback } from './docs/DocsHydrateFallback';
import { DocsWorkspaceMain } from './docs/DocsWorkspaceMain';
import { DocsWorkspaceModals } from './docs/DocsWorkspaceModals';
import { useDocsSidebarLayout } from './docs/useDocsSidebarLayout';

export { loader, shouldRevalidate } from './docs/docs-route';
export { DocsHydrateFallback as HydrateFallback } from './docs/DocsHydrateFallback';

const isStaticRender = typeof window === 'undefined';

// 这些字段只供保存逻辑或独立订阅者使用。固定其快照，避免每次输入时触发整个工作区重渲染。
function selectDocsPageWorkspace(state: WorkspaceState): WorkspaceState {
  return {
    ...state,
    revision: 0,
    savedRevision: 0,
    saveQueued: false,
    listRevision: 0,
    requestId: 0,
    selectingDocument: false,
    loadingDocumentId: null,
    collaborationStatus: null,
    collaborationStatusDocumentId: null,
  };
}

export default function DocsPage() {
  return (
    <App>
      <DocsPageContent />
    </App>
  );
}

function DocsPageContent() {
  const { view, folderScope, searchQuery, authUnavailable, routeUser } = useWorkspaceRoute();
  const { user: authUser, signOut } = useOutletContext<WorkspaceOutletContext>();
  const user = authUser ?? routeUser;
  const workspace = useWorkspaceStore(useShallow(selectDocsPageWorkspace));
  const [collaborationDiagnosticsOpen, setCollaborationDiagnosticsOpen] = useState(false);
  const {
    changeSidebarWidth,
    commitSidebarWidth,
    sidebarLayout,
    toggleSidebarLayout,
    workspaceStyle,
  } = useDocsSidebarLayout();

  const documentPending =
    !workspace.loadError &&
    (workspace.listLoading ||
      (workspace.pendingContent !== null && workspace.activeId !== null
        ? workspace.pendingContent.docId !== workspace.activeId
        : workspace.activeId === null
          ? workspace.activeDocument !== null || (!searchQuery && workspace.documents.length > 0)
          : workspace.activeDocument?.id !== workspace.activeId));
  const topbarDocument = useMemo(() => {
    if (!workspace.activeId) return null;
    if (workspace.activeDocument?.id === workspace.activeId) return workspace.activeDocument;
    const listed = workspace.documents.find((document) => document.id === workspace.activeId);
    if (listed) return listed;
    for (const items of Object.values(workspace.documentChildren)) {
      const child = items.find((document) => document.id === workspace.activeId);
      if (child) return child;
    }
    return null;
  }, [
    workspace.activeDocument,
    workspace.activeId,
    workspace.documentChildren,
    workspace.documents,
  ]);
  const reloadingActiveDocument =
    workspace.editorLoading && workspace.activeDocument?.id === workspace.activeId;
  const documentWaiting = !workspace.loadError && (documentPending || reloadingActiveDocument);

  useEffect(() => {
    if (!workspace.presentationOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') workspace.patch({ presentationOpen: false });
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [workspace.presentationOpen, workspace.patch]);

  const {
    requestDeleteDocument,
    requestPermanentDelete,
    documentActionItems,
    shareActionItems,
    runDocumentAction,
  } = useDocumentActions({
    onOpenCollaborationDiagnostics: () => setCollaborationDiagnosticsOpen(true),
  });

  if (isStaticRender) return <DocsHydrateFallback />;
  if (view === 'trash') return <Navigate to="/trash" replace />;
  if (authUnavailable) return <Navigate to="/login" replace />;
  if (!user) return <DocsHydrateFallback />;

  const selectedFolder =
    folderScope === 'all' || folderScope === 'unfiled'
      ? undefined
      : workspace.folders.find((folder) => folder.id === folderScope);
  const breadcrumbFolders = selectedFolder
    ? getFolderAncestors(workspace.folders, selectedFolder.id)
    : [];
  const activeFolderName =
    view === 'shared'
      ? '共享文档'
      : workspace.activeDocument?.folderId == null
        ? '根目录'
        : getFolderPathLabel(workspace.folders, workspace.activeDocument.folderId);
  const mobileLocationLabel = searchQuery
    ? `搜索：${searchQuery}`
    : (selectedFolder?.name ??
      (folderScope === 'unfiled'
        ? '根目录'
        : view === 'favorites'
          ? '收藏'
          : view === 'recent'
            ? '最近浏览'
            : view === 'shared'
              ? '共享给我'
              : '全部文档'));
  const closeSidebar = () => workspace.patch({ sidebarOpen: false });
  const workspaceClassName = [
    'swan-workspace',
    workspace.sidebarOpen && 'is-sidebar-open',
    sidebarLayout.collapsed && 'is-sidebar-collapsed',
    workspace.presentationOpen && 'is-presenting',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={workspaceClassName} style={workspaceStyle}>
      <WorkspaceSidebar
        activeId={workspace.activeId}
        creating={workspace.creating}
        creatingFolder={workspace.creatingFolder}
        creatingFolderParentId={workspace.creatingFolderParentId}
        deletingDocumentId={workspace.deletingDocumentId}
        documents={workspace.documents}
        documentChildren={workspace.documentChildren}
        expandedDocumentIds={workspace.expandedDocumentIds}
        folderDraft={workspace.folderName}
        folderScope={folderScope}
        folderSaving={workspace.folderSaving}
        folders={workspace.folders}
        isOpen={workspace.sidebarOpen}
        listLoading={workspace.listLoading}
        loadingMore={workspace.loadingMore}
        hasMore={workspace.nextCursor !== null}
        purgingId={workspace.purgingId}
        restoringId={workspace.restoringId}
        saveState={workspace.saveState}
        searchValue={workspace.searchDraft}
        sidebarCollapsed={sidebarLayout.collapsed}
        sidebarWidth={sidebarLayout.width}
        user={user}
        view={view}
        onCancelFolderCreate={workspace.cancelCreateFolder}
        onCreate={() => {
          closeSidebar();
          void workspace.createDocument();
        }}
        onCreateChildDocument={(parent) => {
          closeSidebar();
          void workspace.createDocument(parent);
        }}
        onCreateFolder={workspace.openCreateFolder}
        onDeleteDocument={requestDeleteDocument}
        onDeleteFolder={workspace.requestDeleteFolder}
        onEditFolder={workspace.openEditFolder}
        onFolderCreateDocument={(folder) => {
          closeSidebar();
          void workspace.createDocument(null, folder.id);
        }}
        onFolderDraftChange={(value) => workspace.patch({ folderName: value })}
        onShareFolder={(folder) => workspace.patch({ folderMembersOpen: folder })}
        onImport={() => {
          workspace.patch({ sidebarOpen: false, importOpen: true });
        }}
        onLoadMore={() => void workspace.loadMoreDocuments()}
        onMoveDocument={(document, folderId) => void workspace.moveDocument(document, folderId)}
        onMoveDocumentToParent={(document, folderId, parentId) =>
          void workspace.moveDocument(document, folderId, parentId)
        }
        onMoveFolder={(folder, parentId) => void workspace.moveFolder(folder, parentId)}
        onReorderDocument={(document, target, placement) =>
          void workspace.reorderDocument(document, target, placement)
        }
        onNavigate={closeSidebar}
        onPermanentlyDelete={requestPermanentDelete}
        onPrefetchDocument={workspace.prefetchDocument}
        onCancelDocumentPrefetch={workspace.cancelDocumentPrefetch}
        onRestore={(document) => void workspace.restoreDocument(document)}
        onSearchChange={(value) => workspace.changeSearch(value)}
        onSelect={(id) => {
          closeSidebar();
          void workspace.selectDocument(id);
        }}
        onSignOut={() => void signOut()}
        onSubmitFolderCreate={() => void workspace.createFolder()}
        onSidebarWidthChange={changeSidebarWidth}
        onSidebarWidthCommit={commitSidebarWidth}
        onToggleFavorite={(document) => void workspace.toggleFavorite(document)}
        onToggleDocumentExpanded={(id) => workspace.toggleDocumentExpanded(id)}
        onTogglePinned={(document) => void workspace.togglePinned(document)}
        onToggleSidebar={toggleSidebarLayout}
      />

      {workspace.sidebarOpen && (
        <button
          type="button"
          className="swan-sidebar-scrim"
          aria-label="关闭菜单"
          onClick={closeSidebar}
        />
      )}

      <DocsWorkspaceMain
        activeFolderName={activeFolderName}
        documentWaiting={documentWaiting}
        user={user}
        view={view}
        workspace={workspace}
        onRunDocumentAction={(key) => void runDocumentAction(key)}
        topbar={{
          view,
          folderScope,
          searchQuery,
          breadcrumbFolders,
          mobileLocationLabel,
          activeDocument: topbarDocument,
          documentPending,
          reloadingActiveDocument,
          actionItems: documentActionItems,
          shareActionItems,
        }}
      />

      <DocsWorkspaceModals
        activeDocument={workspace.activeDocument}
        activeFolderName={activeFolderName}
        activeId={workspace.activeId}
        collaborationDiagnosticsOpen={collaborationDiagnosticsOpen}
        onCloseCollaborationDiagnostics={() => setCollaborationDiagnosticsOpen(false)}
        workspace={workspace}
      />
    </div>
  );
}
