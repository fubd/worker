import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { App, Alert, Button } from 'antd';
import {
  CircleAlert,
  Clock3,
  FilePlus2,
  FileText,
  Plus,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react';
import { Link, Navigate, useNavigate, useOutletContext, type LoaderFunction } from 'react-router';

import { BrandMark } from '../components/BrandMark';
import FolderDialog from '../components/FolderDialog';
import { DocumentInfoModal } from '../components/DocumentInfoModal';
import { DocumentLoading } from '../components/docs/DocsEditor';
import { WorkspaceSidebar } from '../components/WorkspaceSidebar';
import { WorkspaceTopbar } from '../components/WorkspaceTopbar';
import { getWorkspaceSessionUserId } from '../auth/workspace-session';
import { emptyDocsRouteData, loadDocsRouteData, type DocsRouteData } from '../docs-loader';
import { getFolderAncestors, getFolderPathLabel } from '../folder-utils';
import type { WorkspaceOutletContext } from '../layouts/workspace-context';
import { docsRoute, parseFolderScope, parsePublicId } from '../workspace/document-utils';
import { selectDocumentMode, useWorkspaceStore, workspaceRuntime } from '../workspace/store';
import { parseDocumentView } from '../workspace-utils';
import { useDocumentActions } from '../workspace/useDocumentActions';
import { useWorkspaceRoute } from '../workspace/useWorkspaceRoute';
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
  if (snapshot) return snapshot;

  const pathname = new URL(request.url).pathname;
  if (!/^\/docs\/[^/]+\/?$/.test(pathname)) return loadDocsRouteData(request);

  const [data] = await Promise.all([
    loadDocsRouteData(request),
    loadDocsEditorRuntime().catch((error: unknown) => {
      console.error('[docs] editor runtime preload failed', error);
    }),
  ]);
  return data;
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
  return (
    <div className="swan-workspace swan-workspace-is-loading">
      <aside className="swan-sidebar">
        <div className="swan-sidebar-brand">
          <span className="swan-sidebar-brand-mark">
            <BrandMark size={34} />
          </span>
          <span className="swan-sidebar-brand-copy">
            <strong>{BRAND.name}</strong>
            <small>{BRAND.tagline}</small>
          </span>
        </div>
        <nav className="swan-sidebar-nav" aria-label="文档视图">
          <Link className="is-selected" to="/docs" replace>
            <FileText
              className="swan-nav-icon is-documents"
              aria-hidden="true"
              size={16}
              strokeWidth={1.8}
            />
            <span>全部文档</span>
          </Link>
          <Link to="/docs?view=favorites" replace>
            <Star
              className="swan-nav-icon is-favorites"
              aria-hidden="true"
              size={16}
              strokeWidth={1.8}
            />
            <span>收藏</span>
          </Link>
          <Link to="/docs?view=recent" replace>
            <Clock3
              className="swan-nav-icon is-recent"
              aria-hidden="true"
              size={16}
              strokeWidth={1.8}
            />
            <span>最近浏览</span>
          </Link>
        </nav>
        <div className="swan-sidebar-loading-note is-page">
          <span>正在读取文档列表</span>
        </div>
        <div className="swan-sidebar-footer">
          <nav className="swan-sidebar-footer-tools" aria-label="数据工具">
            <Link to="/docs?view=trash" replace>
              <Trash2
                className="swan-nav-icon is-trash"
                aria-hidden="true"
                size={16}
                strokeWidth={1.8}
              />
              <span>回收站</span>
            </Link>
          </nav>
          <div className="swan-sidebar-footer-divider" />
          <div className="swan-sidebar-user is-static">
            <span className="swan-sidebar-user-avatar-placeholder" aria-hidden="true" />
            <span className="swan-sidebar-user-copy">
              <strong>正在读取账号</strong>
              <small>登录状态确认中</small>
            </span>
          </div>
        </div>
      </aside>
      <main className="swan-workspace-main">
        <header className="swan-workspace-topbar">
          <div className="swan-workspace-location">
            <strong>全部文档</strong>
          </div>
        </header>
        <DocumentLoading label="正在打开工作区" />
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
  const { view, folderScope, searchQuery, searchParams, authUnavailable } = useWorkspaceRoute();
  const { user, bindProvider, openPasswordSettings, signOut } =
    useOutletContext<WorkspaceOutletContext>();
  const navigate = useNavigate();
  const ws = useWorkspaceStore();
  const {
    activeDocument,
    activeId,
    batchBusy,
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
    purgingId,
    restoringId,
    saveState,
    searchDraft,
    selectionMode,
    sidebarOpen,
  } = ws;
  const [showDocumentLoading, setShowDocumentLoading] = useState(false);
  const [EditorRuntime, setEditorRuntime] = useState<DocsEditorRuntimeComponent | null>(null);
  const initialShellRef = useRef(true);

  // 选中的文档可能已被移出当前列表，展示与批量操作都用过滤后的集合
  const selectedDocumentIds = useMemo(() => {
    const availableIds = new Set(documents.map((document) => document.id));
    const retained = [...ws.selectedDocumentIds].filter((id) => availableIds.has(id));
    return retained.length === ws.selectedDocumentIds.size
      ? ws.selectedDocumentIds
      : new Set(retained);
  }, [documents, ws.selectedDocumentIds]);

  const documentMode = selectDocumentMode(ws);
  const documentPending =
    !loadError &&
    (pendingContent !== null && activeId !== null
      ? pendingContent.docId !== activeId
      : activeId === null
        ? activeDocument !== null || (!searchQuery && (listLoading || documents.length > 0))
        : activeDocument?.id !== activeId);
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

  useEffect(() => {
    if (!documentPending || activeDocument !== null) {
      setShowDocumentLoading(false);
      return;
    }

    const timer = window.setTimeout(() => setShowDocumentLoading(true), 80);
    return () => window.clearTimeout(timer);
  }, [activeDocument, documentPending]);

  useEffect(() => {
    if (!activeId || EditorRuntime) return;
    let cancelled = false;
    void loadDocsEditorRuntime()
      .then((module) => {
        if (!cancelled) setEditorRuntime(() => module.default);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('[docs] editor runtime failed to load', error);
        useWorkspaceStore.getState().patch({ loadError: '编辑器加载失败，请刷新页面后重试' });
      });
    return () => {
      cancelled = true;
    };
  }, [EditorRuntime, activeId]);

  const {
    requestDeleteDocument,
    requestBatchDelete,
    requestPermanentDelete,
    documentActionItems,
    runDocumentAction,
  } = useDocumentActions();

  const initialWorkspaceLoading =
    initialShellRef.current &&
    (listLoading || (activeId !== null && !loadError && (!activeDocument || !EditorRuntime)));

  useEffect(() => {
    if (!initialWorkspaceLoading) initialShellRef.current = false;
  }, [initialShellRef, initialWorkspaceLoading]);

  if (isStaticRender) return <HydrateFallback />;

  if (authUnavailable) return <Navigate to="/login" replace />;
  if (!user || initialWorkspaceLoading) return <HydrateFallback />;

  const selectedFolder =
    folderScope === 'all' || folderScope === 'unfiled'
      ? undefined
      : folders.find((folder) => folder.id === folderScope);
  const breadcrumbFolders = selectedFolder ? getFolderAncestors(folders, selectedFolder.id) : [];
  const activeFolderName =
    activeDocument?.folderId == null
      ? '根目录'
      : getFolderPathLabel(folders, activeDocument.folderId);
  const mobileLocationLabel = searchQuery
    ? `搜索：${searchQuery}`
    : (selectedFolder?.name ??
      (folderScope === 'unfiled'
        ? '根目录'
        : view === 'trash'
          ? '回收站'
          : view === 'favorites'
            ? '收藏'
            : view === 'recent'
              ? '最近浏览'
              : '全部文档'));
  const reloadingActiveDocument = editorLoading && activeDocument?.id === activeId;
  const editorRuntimeLoading = activeId !== null && !EditorRuntime && !editor;
  const documentLoadingVisible =
    reloadingActiveDocument ||
    editorRuntimeLoading ||
    (documentPending && (!activeDocument || showDocumentLoading));

  const closeSidebar = () => ws.patch({ sidebarOpen: false });

  return (
    <div className={sidebarOpen ? 'swan-workspace is-sidebar-open' : 'swan-workspace'}>
      <WorkspaceSidebar
        activeId={activeId}
        batchBusy={batchBusy}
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
        selectionMode={selectionMode}
        selectedDocumentIds={selectedDocumentIds}
        user={user}
        view={view}
        onBindProvider={bindProvider}
        onBatchDelete={requestBatchDelete}
        onBatchExport={(ids) => void ws.batchExportDocuments(ids)}
        onBatchFavorite={(ids, favorite) => void ws.batchFavoriteDocuments(ids, favorite)}
        onBatchMove={(ids, folderId) => void ws.batchMoveDocuments(ids, folderId)}
        onCancelFolderCreate={ws.cancelCreateFolder}
        onClearSelection={ws.clearDocumentSelection}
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
        onImport={() => {
          ws.patch({ sidebarOpen: false, importOpen: true });
        }}
        onLoadMore={() => void ws.loadMoreDocuments()}
        onMoveDocument={(document, folderId) => void ws.moveDocument(document, folderId)}
        onMoveDocumentToParent={(document, folderId, parentId) =>
          void ws.moveDocument(document, folderId, parentId)
        }
        onMoveFolder={(folder, parentId) => void ws.moveFolder(folder, parentId)}
        onNavigate={closeSidebar}
        onOpenPasswordSettings={openPasswordSettings}
        onPermanentlyDelete={requestPermanentDelete}
        onRestore={(document) => void ws.restoreDocument(document)}
        onSearchChange={(value) => {
          ws.changeSearch(value);
          if (view === 'trash' && value.trim()) {
            const next = new URLSearchParams(searchParams);
            next.delete('view');
            next.delete('id');
            navigate(docsRoute(null, next), { replace: true });
          }
        }}
        onSelect={(id) => {
          closeSidebar();
          void ws.selectDocument(id);
        }}
        onSignOut={() => void signOut()}
        onSubmitFolderCreate={() => void ws.createFolder()}
        onToggleFavorite={(document) => void ws.toggleFavorite(document)}
        onToggleDocumentExpanded={(id) => void ws.toggleDocumentExpanded(id)}
        onTogglePinned={(document) => void ws.togglePinned(document)}
        onToggleDocumentSelection={ws.toggleDocumentSelection}
        onToggleSelectAll={ws.toggleSelectAllDocuments}
        onToggleSelectionMode={ws.toggleSelectionMode}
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
          onRunAction={(key) => void runDocumentAction(key)}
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
                description="当前编辑内容仍保留在页面上。重新加载会使用服务器上的最新版本。"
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

        {view === 'trash' ? (
          <div className="swan-workspace-empty">
            <div className="swan-empty-state">
              <span className="swan-empty-state-icon is-trash">
                <Trash2 aria-hidden="true" size={22} strokeWidth={1.7} />
              </span>
              <strong>回收站里还没有可编辑的文档</strong>
              <span>恢复后会重新出现在全部文档中。</span>
            </div>
          </div>
        ) : documentLoadingVisible ? (
          <DocumentLoading />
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
        ) : EditorRuntime ? (
          <EditorRuntime
            key={activeDocument.id}
            activeDocument={activeDocument}
            activeFolderName={activeFolderName}
            autoFocusTitle={ws.createdDocumentId === activeDocument.id}
            content={pendingContent?.content ?? null}
            documentMode={documentMode}
            documentPending={documentPending}
            editorTitle={editorTitle}
            reloadingActiveDocument={reloadingActiveDocument}
            onEditorReady={ws.setEditor}
            onTitleChange={ws.changeTitle}
            onUpdate={ws.markDirty}
          />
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
        ) : (
          <DocumentLoading />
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
            open={ws.historyOpen}
            onClose={() => ws.patch({ historyOpen: false })}
            onCreateCheckpoint={ws.createCheckpoint}
            onRestore={ws.restoreVersion}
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
