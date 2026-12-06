import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { App, Alert, Button } from 'antd';
import {
  CircleAlert,
  Clock3,
  FilePlus2,
  FileText,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Star,
  UsersRound,
} from 'lucide-react';
import { Link, Navigate, useLocation, useOutletContext, type LoaderFunction } from 'react-router';

import FolderDialog from '../components/FolderDialog';
import { BrandMark } from '../components/BrandMark';
import { DocumentInfoModal } from '../components/DocumentInfoModal';
import { DocumentLoading, SidebarListSkeleton } from '../components/LoadingSkeletons';
import { WorkspaceSidebar } from '../components/WorkspaceSidebar';
import { WorkspaceTopbar } from '../components/WorkspaceTopbar';
import { getWorkspaceSessionUserId } from '../auth/workspace-session';
import {
  emptyDocsRouteData,
  loadDocsRouteData,
  primeDocsRouteCache,
  type DocsRouteData,
} from '../docs-loader';
import { getFolderAncestors, getFolderPathLabel } from '../folder-utils';
import type { WorkspaceOutletContext } from '../layouts/workspace-context';
import { parseFolderScope, parsePublicId } from '../workspace/document-utils';
import { selectDocumentMode, useWorkspaceStore, workspaceRuntime } from '../workspace/store';
import { canEditDocument, canManageDocumentMembers, parseDocumentView } from '../workspace-utils';
import { useDocumentActions } from '../workspace/useDocumentActions';
import { useWorkspaceRoute } from '../workspace/useWorkspaceRoute';
import {
  clampSidebarWidth,
  DESKTOP_SIDEBAR_MIN_VIEWPORT,
  readSidebarLayout,
  writeSidebarLayout,
  type SidebarLayout,
} from '../sidebar-layout';
import { BRAND } from '@/shared/brand';

const isStaticRender = typeof window === 'undefined';

const ImportDocumentModal = lazy(
  () => import(/* webpackChunkName: "document-import" */ '../components/ImportDocumentModal'),
);
const DocumentAttachmentsModal = lazy(
  () =>
    import(/* webpackChunkName: "document-attachments" */ '../components/DocumentAttachmentsModal'),
);
const DocumentHistoryModal = lazy(() =>
  import(/* webpackChunkName: "document-history" */ '../components/DocumentHistoryModal').then(
    (module) => ({
      default: module.DocumentHistoryModal,
    }),
  ),
);
const DocumentCommentsDrawer = lazy(
  () => import(/* webpackChunkName: "document-comments" */ '../components/DocumentCommentsDrawer'),
);
const DocumentMembersModal = lazy(
  () => import(/* webpackChunkName: "document-members" */ '../components/DocumentMembersModal'),
);
const CollaborationDiagnosticsModal = lazy(() =>
  import(
    /* webpackChunkName: "collaboration-diagnostics" */ '../components/CollaborationDiagnosticsModal'
  ).then((module) => ({
    default: module.CollaborationDiagnosticsModal,
  })),
);
const CommandPalette = lazy(() =>
  import(/* webpackChunkName: "command-palette" */ '../components/CommandPalette').then(
    (module) => ({
      default: module.CommandPalette,
    }),
  ),
);
type DocsEditorRuntimeComponent =
  (typeof import('../components/docs/DocsEditorRuntime'))['default'];
let docsEditorRuntimePromise: Promise<{ default: DocsEditorRuntimeComponent }> | null = null;
const loadDocsEditorRuntime = () =>
  (docsEditorRuntimePromise ??= import(
    /* webpackChunkName: "document-editor" */ '../components/docs/DocsEditorRuntime'
  ));
const EditorRuntime = lazy(loadDocsEditorRuntime);

type HydratingLoader = LoaderFunction & { hydrate?: boolean };

function workspaceSnapshot(request: Request): DocsRouteData | null {
  if (typeof window === 'undefined') return null;

  const url = new URL(request.url);
  const view = parseDocumentView(url.searchParams.get('view'));
  const folderScope = parseFolderScope(url.searchParams.get('folder'));
  const searchQuery = url.searchParams.get('q')?.trim() ?? '';
  const activeId =
    view === 'trash' ? null : parsePublicId(url.pathname.match(/^\/docs\/([^/]+)\/?$/)?.[1]);
  const state = useWorkspaceStore.getState();
  const route = workspaceRuntime.route;
  const currentUserId = getWorkspaceSessionUserId();

  if (
    currentUserId === null ||
    workspaceRuntime.userId !== currentUserId ||
    state.listLoading ||
    state.loadError ||
    route.view !== view ||
    route.folderScope !== folderScope ||
    route.searchQuery !== searchQuery ||
    activeId !== state.activeId
  ) {
    return null;
  }

  const document =
    activeId === state.activeDocument?.id
      ? state.activeDocument
      : activeId === state.hydratedDocument?.id
        ? state.hydratedDocument.data
        : null;

  return {
    activeId,
    document,
    documentChildren: state.documentChildren,
    documents: state.documents,
    error: null,
    folders: state.folders,
    nextCursor: state.nextCursor,
    reuseStore: true,
    unauthorized: false,
    user: null,
    view,
  };
}

export const loader: HydratingLoader = async ({ request }) => {
  if (typeof window === 'undefined') return emptyDocsRouteData(request);

  const snapshot = workspaceSnapshot(request);
  if (snapshot) {
    primeDocsRouteCache(request, snapshot);
    return snapshot;
  }

  void loadDocsEditorRuntime().catch((error: unknown) => {
    console.error('[docs] editor runtime preload failed', error);
  });
  void loadDocsRouteData(request, { cache: true }).catch((error: unknown) => {
    console.error('[docs] workspace data preload failed', error);
  });
  return emptyDocsRouteData(request);
};
loader.hydrate = true;

export function shouldRevalidate({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
  formMethod,
}: {
  currentUrl: URL;
  nextUrl: URL;
  defaultShouldRevalidate: boolean;
  formMethod?: string;
}) {
  if (formMethod) return defaultShouldRevalidate;
  const currentPath = currentUrl.pathname.replace(/^\/docs\/[^/]+\/?$/, '/docs');
  const nextPath = nextUrl.pathname.replace(/^\/docs\/[^/]+\/?$/, '/docs');
  if (currentPath === nextPath && currentUrl.search === nextUrl.search) return false;
  return defaultShouldRevalidate;
}

export function HydrateFallback() {
  const location = useLocation();
  const view = parseDocumentView(new URLSearchParams(location.search).get('view'));
  const viewLabel =
    view === 'favorites'
      ? '收藏'
      : view === 'recent'
        ? '最近浏览'
        : view === 'shared'
          ? '共享给我'
          : '全部文档';

  return (
    <div className="swan-workspace swan-workspace-is-loading">
      <aside className="swan-sidebar swan-sidebar-bootstrap">
        <div className="swan-navigation-rail">
          <div className="swan-sidebar-brand" title={BRAND.name}>
            <span className="swan-sidebar-brand-mark">
              <BrandMark size={30} />
            </span>
          </div>
          <span className="swan-sidebar-search-trigger" aria-hidden="true">
            <Search size={18} strokeWidth={1.8} />
          </span>
          <span className="swan-sidebar-create-control" aria-hidden="true">
            <span className="swan-sidebar-create-main">
              <Plus className="swan-sidebar-create-icon" size={16} strokeWidth={1.8} />
              <span className="swan-sidebar-create-label">新建</span>
            </span>
          </span>
          <nav className="swan-sidebar-nav" aria-label="文档视图">
            <Link
              className={view === 'documents' ? 'is-selected' : undefined}
              to="/docs"
              replace
              aria-current={view === 'documents' ? 'page' : undefined}
              aria-label="全部文档"
            >
              <FileText className="swan-nav-icon is-documents" aria-hidden="true" size={18} />
              <span>全部文档</span>
            </Link>
            <Link
              className={view === 'recent' ? 'is-selected' : undefined}
              to="/docs?view=recent"
              replace
              aria-current={view === 'recent' ? 'page' : undefined}
              aria-label="最近浏览"
            >
              <Clock3 className="swan-nav-icon is-recent" aria-hidden="true" size={18} />
              <span>最近浏览</span>
            </Link>
            <Link
              className={view === 'favorites' ? 'is-selected' : undefined}
              to="/docs?view=favorites"
              replace
              aria-current={view === 'favorites' ? 'page' : undefined}
              aria-label="收藏"
            >
              <Star className="swan-nav-icon is-favorites" aria-hidden="true" size={18} />
              <span>收藏</span>
            </Link>
            <Link
              className={view === 'shared' ? 'is-selected' : undefined}
              to="/docs?view=shared"
              replace
              aria-current={view === 'shared' ? 'page' : undefined}
              aria-label="共享给我"
            >
              <UsersRound className="swan-nav-icon is-shared" aria-hidden="true" size={18} />
              <span>共享给我</span>
            </Link>
          </nav>
          <div className="swan-navigation-rail-spacer" />
          <div className="swan-sidebar-footer">
            <span className="swan-sidebar-user-avatar-placeholder" />
          </div>
        </div>
        <div className="swan-documents-panel">
          <div className="swan-sidebar-search" aria-hidden="true">
            <Search size={15} strokeWidth={1.8} />
            <span>搜索标题和正文</span>
            <kbd>⌘K</kbd>
          </div>
          <SidebarListSkeleton label="正在读取文档列表" />
        </div>
        <span className="swan-sidebar-layout-toggle" aria-hidden="true">
          <PanelLeftOpen aria-hidden="true" size={16} strokeWidth={1.9} />
        </span>
      </aside>
      <main className="swan-workspace-main">
        <header className="swan-workspace-topbar">
          <div className="swan-workspace-location">
            <strong>{viewLabel}</strong>
          </div>
        </header>
        <DocumentLoading label="正在打开文档" />
      </main>
    </div>
  );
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
  const {
    user: authUser,
    bindProvider,
    openPasswordSettings,
    signOut,
  } = useOutletContext<WorkspaceOutletContext>();
  const user = authUser ?? routeUser;
  const ws = useWorkspaceStore();
  const [sidebarLayout, setSidebarLayout] = useState<SidebarLayout>(() => readSidebarLayout());
  const [collaborationDiagnosticsOpen, setCollaborationDiagnosticsOpen] = useState(false);
  const sidebarLayoutRef = useRef(sidebarLayout);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < DESKTOP_SIDEBAR_MIN_VIEWPORT) return;
      const current = sidebarLayoutRef.current;
      const width = clampSidebarWidth(current.width, window.innerWidth);
      if (width === current.width) return;

      const next = { ...current, width };
      sidebarLayoutRef.current = next;
      setSidebarLayout(next);
      writeSidebarLayout(next);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const {
    activeDocument,
    activeId,
    creating,
    creatingFolder,
    creatingFolderParentId,
    deletingDocumentId,
    editor,
    editorLoading,
    editorTitle,
    expandedDocumentIds,
    folders,
    folderDialog,
    folderName,
    folderSaving,
    listLoading,
    loadingMore,
    loadError,
    nextCursor,
    documentChildren,
    documents,
    pendingContent,
    presentationOpen,
    purgingId,
    restoringId,
    saveState,
    searchDraft,
    sidebarOpen,
  } = ws;

  const documentMode = selectDocumentMode(ws);
  const documentPending =
    !loadError &&
    (listLoading ||
      (pendingContent !== null && activeId !== null
        ? pendingContent.docId !== activeId
        : activeId === null
          ? activeDocument !== null || (!searchQuery && documents.length > 0)
          : activeDocument?.id !== activeId));
  const topbarDocument = useMemo(() => {
    if (!activeId) return null;
    if (activeDocument?.id === activeId) return activeDocument;
    const listed = documents.find((document) => document.id === activeId);
    if (listed) return listed;
    for (const items of Object.values(documentChildren)) {
      const child = items.find((document) => document.id === activeId);
      if (child) return child;
    }
    return null;
  }, [activeDocument, activeId, documentChildren, documents]);

  const reloadingActiveDocument = editorLoading && activeDocument?.id === activeId;
  const documentWaiting = !loadError && (documentPending || reloadingActiveDocument);

  useEffect(() => {
    if (!presentationOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') ws.patch({ presentationOpen: false });
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [presentationOpen, ws.patch]);

  const {
    requestDeleteDocument,
    requestPermanentDelete,
    documentActionItems,
    shareActionItems,
    runDocumentAction,
  } = useDocumentActions({
    onOpenCollaborationDiagnostics: () => setCollaborationDiagnosticsOpen(true),
  });

  if (isStaticRender) return <HydrateFallback />;

  if (view === 'trash') return <Navigate to="/trash" replace />;
  if (authUnavailable) return <Navigate to="/login" replace />;
  if (!user) return <HydrateFallback />;

  const selectedFolder =
    folderScope === 'all' || folderScope === 'unfiled'
      ? undefined
      : folders.find((folder) => folder.id === folderScope);
  const breadcrumbFolders = selectedFolder ? getFolderAncestors(folders, selectedFolder.id) : [];
  const activeFolderName =
    view === 'shared'
      ? '共享文档'
      : activeDocument?.folderId == null
        ? '根目录'
        : getFolderPathLabel(folders, activeDocument.folderId);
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
  const closeSidebar = () => ws.patch({ sidebarOpen: false });
  const updateSidebarLayout = (next: SidebarLayout) => {
    sidebarLayoutRef.current = next;
    setSidebarLayout(next);
  };
  const toggleSidebarLayout = () => {
    const current = sidebarLayoutRef.current;
    const next = { ...current, collapsed: !current.collapsed };
    updateSidebarLayout(next);
    writeSidebarLayout(next);
  };
  const changeSidebarWidth = (width: number) => {
    const current = sidebarLayoutRef.current;
    updateSidebarLayout({
      ...current,
      width: clampSidebarWidth(width, window.innerWidth),
    });
  };
  const commitSidebarWidth = () => writeSidebarLayout(sidebarLayoutRef.current);
  const workspaceStyle = {
    '--swan-sidebar-width': `${sidebarLayout.width}px`,
  } as CSSProperties;
  const workspaceClassName = [
    'swan-workspace',
    sidebarOpen && 'is-sidebar-open',
    sidebarLayout.collapsed && 'is-sidebar-collapsed',
    presentationOpen && 'is-presenting',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={workspaceClassName} style={workspaceStyle}>
      <WorkspaceSidebar
        activeId={activeId}
        creating={creating}
        creatingFolder={creatingFolder}
        creatingFolderParentId={creatingFolderParentId}
        deletingDocumentId={deletingDocumentId}
        documents={documents}
        documentChildren={documentChildren}
        expandedDocumentIds={expandedDocumentIds}
        folderDraft={folderName}
        folderScope={folderScope}
        folderSaving={folderSaving}
        folders={folders}
        isOpen={sidebarOpen}
        listLoading={listLoading}
        loadingMore={loadingMore}
        hasMore={nextCursor !== null}
        purgingId={purgingId}
        restoringId={restoringId}
        saveState={saveState}
        searchValue={searchDraft}
        sidebarCollapsed={sidebarLayout.collapsed}
        sidebarWidth={sidebarLayout.width}
        user={user}
        view={view}
        onBindProvider={bindProvider}
        onCancelFolderCreate={ws.cancelCreateFolder}
        onCreate={() => {
          closeSidebar();
          void ws.createDocument();
        }}
        onCreateChildDocument={(parent) => {
          closeSidebar();
          void ws.createDocument(parent);
        }}
        onCreateFolder={ws.openCreateFolder}
        onDeleteDocument={requestDeleteDocument}
        onDeleteFolder={ws.requestDeleteFolder}
        onEditFolder={ws.openEditFolder}
        onFolderCreateDocument={(folder) => {
          closeSidebar();
          void ws.createDocument(null, folder.id);
        }}
        onFolderDraftChange={(value) => ws.patch({ folderName: value })}
        onShareFolder={(folder) => ws.patch({ folderMembersOpen: folder })}
        onImport={() => {
          ws.patch({ sidebarOpen: false, importOpen: true });
        }}
        onLoadMore={() => void ws.loadMoreDocuments()}
        onMoveDocument={(document, folderId) => void ws.moveDocument(document, folderId)}
        onMoveDocumentToParent={(document, folderId, parentId) =>
          void ws.moveDocument(document, folderId, parentId)
        }
        onMoveFolder={(folder, parentId) => void ws.moveFolder(folder, parentId)}
        onReorderDocument={(document, target, placement) =>
          void ws.reorderDocument(document, target, placement)
        }
        onNavigate={closeSidebar}
        onOpenPasswordSettings={openPasswordSettings}
        onPermanentlyDelete={requestPermanentDelete}
        onRestore={(document) => void ws.restoreDocument(document)}
        onSearchChange={(value) => {
          ws.changeSearch(value);
        }}
        onSelect={(id) => {
          closeSidebar();
          void ws.selectDocument(id);
        }}
        onSignOut={() => void signOut()}
        onSubmitFolderCreate={() => void ws.createFolder()}
        onSidebarWidthChange={changeSidebarWidth}
        onSidebarWidthCommit={commitSidebarWidth}
        onToggleFavorite={(document) => void ws.toggleFavorite(document)}
        onToggleDocumentExpanded={(id) => void ws.toggleDocumentExpanded(id)}
        onTogglePinned={(document) => void ws.togglePinned(document)}
        onToggleSidebar={toggleSidebarLayout}
      />

      {sidebarOpen && (
        <button
          type="button"
          className="swan-sidebar-scrim"
          aria-label="关闭菜单"
          onClick={closeSidebar}
        />
      )}

      <main className="swan-workspace-main">
        <WorkspaceTopbar
          view={view}
          folderScope={folderScope}
          searchQuery={searchQuery}
          breadcrumbFolders={breadcrumbFolders}
          mobileLocationLabel={mobileLocationLabel}
          activeDocument={topbarDocument}
          documentPending={documentPending}
          reloadingActiveDocument={reloadingActiveDocument}
          actionItems={documentActionItems}
          shareActionItems={shareActionItems}
          onRunAction={(key) => void runDocumentAction(key)}
          onEnterPresentation={() => ws.patch({ presentationOpen: true })}
          onExitPresentation={() => ws.patch({ presentationOpen: false })}
        />

        {(loadError || saveState === 'conflict') && (
          <div className="swan-workspace-notices">
            {loadError && (
              <Alert
                type="error"
                showIcon
                title={loadError}
                closable
                onClose={() => ws.patch({ loadError: null })}
              />
            )}
            {saveState === 'conflict' && (
              <Alert
                type="warning"
                showIcon
                title="这篇文档已在其他页面更新"
                description="当前编辑内容仍保留在页面上。重新加载会使用云端最新版本。"
                action={
                  <Button
                    size="small"
                    icon={
                      <RefreshCw
                        className="swan-icon-tone-blue"
                        aria-hidden="true"
                        size={14}
                        strokeWidth={1.8}
                      />
                    }
                    onClick={() => void ws.reloadActiveDocument()}
                  >
                    重新加载
                  </Button>
                }
              />
            )}
          </div>
        )}

        {documentWaiting ? (
          <DocumentLoading />
        ) : loadError ? (
          <div className="swan-workspace-empty">
            <div className="swan-empty-state">
              <span className="swan-empty-state-icon is-trash">
                <CircleAlert aria-hidden="true" size={22} strokeWidth={1.7} />
              </span>
              <strong>编辑器暂时无法打开</strong>
              <span>{loadError}</span>
            </div>
          </div>
        ) : !activeDocument ? (
          <div className="swan-workspace-empty">
            <div className="swan-empty-state">
              {view === 'favorites' ? (
                <>
                  <span className="swan-empty-state-icon is-favorite">
                    <Star aria-hidden="true" size={22} strokeWidth={1.7} />
                  </span>
                  <strong>还没有收藏</strong>
                  <span>在文档右上角点击星标，收藏的文档会置顶并集中显示在这里。</span>
                </>
              ) : view === 'recent' ? (
                <>
                  <span className="swan-empty-state-icon is-recent">
                    <Clock3 aria-hidden="true" size={22} strokeWidth={1.7} />
                  </span>
                  <strong>还没有浏览记录</strong>
                  <span>打开一篇文档后，它会出现在这里。</span>
                </>
              ) : view === 'shared' ? (
                <>
                  <span className="swan-empty-state-icon is-shared">
                    <UsersRound aria-hidden="true" size={22} strokeWidth={1.7} />
                  </span>
                  <strong>还没有共享文档</strong>
                  <span>其他账号把文档共享给你后，会集中显示在这里。</span>
                </>
              ) : (
                <>
                  <span className="swan-empty-state-icon">
                    <FilePlus2 aria-hidden="true" size={22} strokeWidth={1.7} />
                  </span>
                  <strong>从一张空白纸开始</strong>
                  <span>新建一篇文档，开始让文字飞起来。</span>
                  <Button
                    type="primary"
                    icon={<Plus aria-hidden="true" size={16} strokeWidth={1.8} />}
                    onClick={() => void ws.createDocument()}
                  >
                    新建文档
                  </Button>
                </>
              )}
            </div>
          </div>
        ) : (
          <Suspense fallback={<DocumentLoading label="正在准备编辑器" />}>
            <EditorRuntime
              key={activeDocument.id}
              activeDocument={activeDocument}
              activeFolderName={activeFolderName}
              autoFocusTitle={ws.createdDocumentId === activeDocument.id}
              content={pendingContent?.content ?? null}
              currentUser={user}
              documentMode={presentationOpen ? 'read' : documentMode}
              documentPending={documentPending}
              editorTitle={editorTitle}
              reloadingActiveDocument={reloadingActiveDocument}
              onEditorReady={ws.setEditor}
              onOpenAttachments={() => ws.patch({ attachmentsOpen: true })}
              onTitleChange={ws.changeTitle}
              onUpdate={ws.markDirty}
            />
          </Suspense>
        )}
      </main>

      {activeDocument && (
        <DocumentInfoModal
          activeDocument={activeDocument}
          activeFolderName={activeFolderName}
          editor={editor}
        />
      )}

      {activeDocument && ws.historyOpen && (
        <Suspense fallback={null}>
          <DocumentHistoryModal
            documentId={activeDocument.id}
            currentVersion={activeDocument.version}
            canCreateCheckpoint={canEditDocument(activeDocument.accessRole)}
            canRestore={canManageDocumentMembers(activeDocument.accessRole)}
            open={ws.historyOpen}
            onClose={() => ws.patch({ historyOpen: false })}
            onCreateCheckpoint={ws.createCheckpoint}
            onRestore={ws.restoreVersion}
          />
        </Suspense>
      )}

      {activeDocument && ws.commentsOpen && (
        <Suspense fallback={null}>
          <DocumentCommentsDrawer
            documentId={activeDocument.id}
            focusCommentId={ws.commentsFocusId}
            open={ws.commentsOpen}
            onClose={() => ws.patch({ commentsOpen: false, commentsFocusId: null })}
          />
        </Suspense>
      )}

      {activeDocument && ws.membersOpen && (
        <Suspense fallback={null}>
          <DocumentMembersModal
            target={{
              kind: 'document',
              id: activeDocument.id,
              name: activeDocument.title,
            }}
            open={ws.membersOpen}
            onClose={() => ws.patch({ membersOpen: false })}
          />
        </Suspense>
      )}

      {activeDocument && collaborationDiagnosticsOpen && (
        <Suspense fallback={null}>
          <CollaborationDiagnosticsModal
            documentId={activeDocument.id}
            open={collaborationDiagnosticsOpen}
            onClose={() => setCollaborationDiagnosticsOpen(false)}
          />
        </Suspense>
      )}

      {ws.folderMembersOpen && (
        <Suspense fallback={null}>
          <DocumentMembersModal
            target={{
              kind: 'folder',
              id: ws.folderMembersOpen.id,
              name: ws.folderMembersOpen.name,
            }}
            open
            onClose={() => ws.patch({ folderMembersOpen: null })}
          />
        </Suspense>
      )}

      {ws.commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            open={ws.commandPaletteOpen}
            onClose={() => ws.patch({ commandPaletteOpen: false })}
            onCreateDocument={() => void ws.createFromCommandPalette()}
            onNavigate={(path) => void ws.navigateFromCommandPalette(path)}
            onOpenDocument={(id) => {
              ws.patch({ commandPaletteOpen: false });
              void ws.selectDocument(id);
            }}
          />
        </Suspense>
      )}

      {ws.importOpen && (
        <Suspense fallback={null}>
          <ImportDocumentModal
            open={ws.importOpen}
            onClose={() => ws.patch({ importOpen: false })}
            onImport={ws.importDocument}
          />
        </Suspense>
      )}

      {ws.attachmentsOpen && (
        <Suspense fallback={null}>
          <DocumentAttachmentsModal
            documentId={activeId!}
            canManage={canEditDocument(activeDocument?.accessRole)}
            onClose={() => ws.patch({ attachmentsOpen: false })}
          />
        </Suspense>
      )}

      {folderDialog && (
        <FolderDialog
          key={`rename-${folderDialog.folder.id}`}
          name={folderName}
          saving={folderSaving}
          onChange={(value) => ws.patch({ folderName: value })}
          onClose={() => {
            if (!folderSaving) ws.patch({ folderDialog: null });
          }}
          onSubmit={() => void ws.renameFolder()}
        />
      )}
    </div>
  );
}
