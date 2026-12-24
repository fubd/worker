import { useEffect, useMemo, useState } from 'react';
import { App } from 'antd';
import { Navigate, useOutletContext } from 'react-router';
import { useShallow } from 'zustand/react/shallow';

import type { DocumentSummary } from '@/shared/types';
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
    requestId: 0,
    selectingDocument: false,
    loadingDocumentId: null,
    collaborationStatus: null,
    collaborationStatusDocumentId: null,
  };
}

function selectPresentationOpen(state: WorkspaceState): boolean {
  return state.presentationOpen;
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
  const presentationOpen = useWorkspaceStore(selectPresentationOpen);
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
    if (!presentationOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') useWorkspaceStore.getState().patch({ presentationOpen: false });
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [presentationOpen]);

  const { requestDeleteDocument, documentActionItems, shareActionItems, runDocumentAction } =
    useDocumentActions({
      onOpenCollaborationDiagnostics: () => setCollaborationDiagnosticsOpen(true),
    });

  const documentTrail = useMemo(() => {
    const activeDocument = workspace.activeDocument;
    if (view !== 'documents' || !activeDocument?.parentId) return [];
    const byId = new Map<string, DocumentSummary>();
    for (const document of [
      ...workspace.documents,
      ...Object.values(workspace.documentChildren).flat(),
    ]) {
      byId.set(document.id, document);
    }
    const trail: DocumentSummary[] = [];
    const visited = new Set<string>();
    let parent = byId.get(activeDocument.parentId);
    while (parent && !visited.has(parent.id)) {
      visited.add(parent.id);
      trail.unshift(parent);
      parent = parent.parentId ? byId.get(parent.parentId) : undefined;
    }
    return trail;
  }, [view, workspace.activeDocument, workspace.documentChildren, workspace.documents]);

  if (isStaticRender) return <DocsHydrateFallback />;
  if (view === 'trash') return <Navigate to="/trash" replace />;
  if (authUnavailable) return <Navigate to="/login" replace />;
  if (!user) return <DocsHydrateFallback />;

  const selectedFolder =
    folderScope === 'all' || folderScope === 'unfiled'
      ? undefined
      : workspace.folders.find((folder) => folder.id === folderScope);
  const activeFolderId =
    view === 'documents'
      ? (selectedFolder?.id ?? workspace.activeDocument?.folderId ?? null)
      : null;
  const breadcrumbFolders = activeFolderId
    ? getFolderAncestors(workspace.folders, activeFolderId)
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
        : view === 'documents' && workspace.activeDocument?.folderId
          ? activeFolderName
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
    presentationOpen && 'is-presenting',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={workspaceClassName} style={workspaceStyle}>
      <WorkspaceSidebar
        activeFolderId={workspace.activeDocument?.folderId ?? null}
        folderScope={folderScope}
        isOpen={workspace.sidebarOpen}
        searchValue={workspace.searchDraft}
        sidebarCollapsed={sidebarLayout.collapsed}
        sidebarWidth={sidebarLayout.width}
        user={user}
        view={view}
        onDeleteDocument={requestDeleteDocument}
        onSignOut={() => void signOut()}
        onSidebarWidthChange={changeSidebarWidth}
        onSidebarWidthCommit={commitSidebarWidth}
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
          documentTrail,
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
