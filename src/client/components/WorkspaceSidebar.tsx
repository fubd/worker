import {
  lazy,
  Suspense,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { flushSync } from 'react-dom';
import {
  Bell,
  Clock3,
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Star,
  Users,
  X,
} from 'lucide-react';
import { Link, useFetcher } from 'react-router';

import { BRAND } from '@/shared/brand';
import { isPublicId, type PublicId } from '@/shared/ids';
import type { AuthUser, DocumentPlacement, DocumentSummary, FolderSummary } from '@/shared/types';
import { BrandMark } from './BrandMark';
import { buildFolderTree, isFolderInSubtree } from '../folder-utils';

import { SidebarDocumentRows, type SidebarRowContext } from './sidebar/SidebarDocumentRows';
import { SidebarCreateControl } from './sidebar/SidebarCreateControl';
import {
  SidebarDocumentSection,
  type SidebarSectionContext,
} from './sidebar/SidebarDocumentSection';
import { SidebarUserMenu } from './sidebar/SidebarUserMenu';
import { documentMenuItems, folderMenuItems } from './sidebar/sidebar-menus';
import { useSidebarFolders } from './sidebar/useSidebarFolders';
import { beginSidebarDrag, readSidebarDrag, type SidebarDragPayload } from '../sidebar-drag';
import { MAX_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH, clampSidebarWidth } from '../sidebar-layout';
import { docsRoute } from '../workspace/document-utils';
import { type DocumentView, type FolderScope, type SaveState } from '../workspace-utils';

const NotificationCenter = lazy(() =>
  import(/* webpackChunkName: "notification-center" */ './NotificationCenter').then((module) => ({
    default: module.NotificationCenter,
  })),
);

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
  onBindProvider: (provider: 'google' | 'github') => void;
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
  onOpenPasswordSettings: () => void;
  onPermanentlyDelete: (document: DocumentSummary) => void;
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
  documentChildren: initialDocumentChildren,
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
  onBindProvider,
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
  onOpenPasswordSettings,
  onPermanentlyDelete,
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

  const linkedProviders = user.linkedProviders;
  const hasSearch = searchValue.trim().length > 0;
  const viewPrefetcher = useFetcher();
  const [draggingItem, setDraggingItem] = useState<SidebarDragPayload | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [documentDropTarget, setDocumentDropTarget] = useState<{
    documentId: PublicId;
    placement: DocumentPlacement;
  } | null>(null);
  const [notificationUnread, setNotificationUnread] = useState(0);
  const sidebarResizeRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const maxSidebarWidth = clampSidebarWidth(
    MAX_SIDEBAR_WIDTH,
    typeof window === 'undefined' ? MAX_SIDEBAR_WIDTH + 560 : window.innerWidth,
  );
  const { expandedFolderIds, setExpandedFolderIds, setFolderExpanded } = useSidebarFolders({
    activeId,
    documents,
    folderScope,
    folders,
    searchValue,
    view,
  });

  const beginDrag = (event: ReactDragEvent<HTMLElement>, payload: SidebarDragPayload) => {
    flushSync(() => setDraggingItem(payload));
    beginSidebarDrag(event, payload);
  };

  const resetDrag = () => {
    setDraggingItem(null);
    setDropTargetId(null);
    setDocumentDropTarget(null);
  };
  const resizeSidebar = (width: number) => {
    onSidebarWidthChange(clampSidebarWidth(width, window.innerWidth));
  };
  const handleResizeStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (sidebarCollapsed || event.button !== 0) return;
    sidebarResizeRef.current = {
      startX: event.clientX,
      startWidth: sidebarWidth,
    };
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const handleResizeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = sidebarResizeRef.current;
    if (!start) return;
    resizeSidebar(start.startWidth + event.clientX - start.startX);
  };
  const finishSidebarResize = () => {
    if (!sidebarResizeRef.current) return;
    sidebarResizeRef.current = null;
    onSidebarWidthCommit();
  };
  const handleResizeEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!sidebarResizeRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    finishSidebarResize();
  };
  const handleResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 32 : 16;
    if (event.key === 'ArrowLeft') resizeSidebar(sidebarWidth - step);
    else if (event.key === 'ArrowRight') resizeSidebar(sidebarWidth + step);
    else if (event.key === 'Home') resizeSidebar(MIN_SIDEBAR_WIDTH);
    else if (event.key === 'End') {
      resizeSidebar(clampSidebarWidth(MAX_SIDEBAR_WIDTH, window.innerWidth));
    } else {
      return;
    }
    event.preventDefault();
    onSidebarWidthCommit();
  };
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
  const isViewActive = (target: DocumentView) =>
    view === target && folderScope === 'all' && !hasSearch;
  const viewTo = (target: DocumentView) => {
    const search = new URLSearchParams();
    if (target !== 'documents') search.set('view', target);

    const activeDocument = documents.find((document) => document.id === activeId);
    const preserveDocument =
      activeId !== null &&
      (target === 'documents' ||
        target === 'recent' ||
        target === 'shared' ||
        activeDocument?.favorite === true);
    return docsRoute(preserveDocument ? activeId : null, search);
  };
  const prefetchView = (target: DocumentView) => {
    if (isViewActive(target)) return;
    const to = viewTo(target);
    const href = `${to.pathname}${to.search}`;
    if (window.location.pathname + window.location.search === href) return;
    viewPrefetcher.load(href);
  };
  const handleViewClick = (event: ReactMouseEvent<HTMLAnchorElement>, target: DocumentView) => {
    onNavigate();
    if (isViewActive(target)) event.preventDefault();
  };

  const finishDrop = (event: ReactDragEvent<HTMLElement>, parentId: PublicId | null) => {
    const drag = readSidebarDrag(event) ?? draggingItem;
    resetDrag();
    if (!drag) return;

    if (drag.kind === 'document') {
      const document = documents.find((item) => item.id === drag.id);
      if (document && document.folderId !== parentId) onMoveDocument(document, parentId);
      return;
    }

    const folder = folders.find((item) => item.id === drag.id);
    if (
      !folder ||
      folder.parentId === parentId ||
      (parentId !== null &&
        (parentId === folder.id || isFolderInSubtree(folders, parentId, folder.id)))
    ) {
      return;
    }
    onMoveFolder(folder, parentId);
  };

  const handleDragOverTarget = (targetId: string) => {
    setDocumentDropTarget(null);
    if (dropTargetId !== targetId) setDropTargetId(targetId);
  };

  const handleDragLeaveTarget = (targetId: string) => {
    setDropTargetId((current) => (current === targetId ? null : current));
  };
  const handleDocumentDragOver = (documentId: PublicId, placement: DocumentPlacement) => {
    setDropTargetId(null);
    setDocumentDropTarget((current) =>
      current?.documentId === documentId && current.placement === placement
        ? current
        : { documentId, placement },
    );
  };
  const handleDocumentDragLeave = (documentId: PublicId) => {
    setDocumentDropTarget((current) => (current?.documentId === documentId ? null : current));
  };
  const finishDocumentDrop = (
    event: ReactDragEvent<HTMLElement>,
    target: DocumentSummary,
    placement: DocumentPlacement,
  ) => {
    const drag = readSidebarDrag(event) ?? draggingItem;
    resetDrag();
    if (drag?.kind !== 'document' || drag.id === target.id) return;
    const source = [...documents, ...Object.values(initialDocumentChildren).flat()].find(
      (document) => document.id === drag.id,
    );
    if (
      !source ||
      source.folderId !== target.folderId ||
      source.parentId !== target.parentId ||
      source.pinned !== target.pinned ||
      source.favorite !== target.favorite
    ) {
      return;
    }
    onReorderDocument(source, target, placement);
  };

  const sectionTitle =
    view === 'documents'
      ? hasSearch
        ? '搜索结果'
        : '文档树'
      : view === 'trash'
        ? '已删除'
        : view === 'favorites'
          ? '收藏'
          : view === 'recent'
            ? '最近浏览'
            : view === 'shared'
              ? '共享给我'
              : '文档';
  const currentFolder = isPublicId(folderScope)
    ? folders.find((folder) => folder.id === folderScope)
    : undefined;
  const directChildFolderCount = currentFolder
    ? folders.filter((folder) => folder.parentId === currentFolder.id).length
    : 0;
  const sectionSummary =
    view === 'documents' && currentFolder && !hasSearch
      ? `${directChildFolderCount} 个分组 · ${currentFolder.documentCount} 篇文档`
      : null;
  const documentsByFolder = new Map<PublicId, DocumentSummary[]>();
  const rootDocuments: DocumentSummary[] = [];
  for (const document of documents) {
    if (document.parentId !== null) continue;
    if (document.folderId === null) {
      rootDocuments.push(document);
      continue;
    }
    const folderDocuments = documentsByFolder.get(document.folderId);
    if (folderDocuments) folderDocuments.push(document);
    else documentsByFolder.set(document.folderId, [document]);
  }
  for (const node of folders) {
    const items = initialDocumentChildren[node.id];
    if (!items) continue;
    const topLevel = items.filter((document) => document.parentId === null);
    if (topLevel.length > 0) {
      const known = documentsByFolder.get(node.id) ?? [];
      const folderItems = [
        ...known,
        ...topLevel.filter((item) => !known.some((document) => document.id === item.id)),
      ];
      documentsByFolder.set(node.id, view === 'documents' ? folderItems : known);
    }
  }
  const folderTree = buildFolderTree(folders);
  const showDocumentTree =
    !hasSearch && (view === 'documents' || (view === 'shared' && folders.length > 0));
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

  const allChildDocuments = Object.values(initialDocumentChildren).flat();
  const rowContext: SidebarRowContext = {
    view,
    activeId,
    expandedDocumentIds,
    saveState,
    deletingDocumentId,
    restoringId,
    purgingId,
    draggingItem,
    documentDropTarget,
    allowDocumentReorder: !hasSearch && (view === 'documents' || view === 'favorites'),
    documents,
    allChildDocuments,
    documentChildren: initialDocumentChildren,
    getDocumentMenuItems: (document) =>
      documentMenuItems(folders, documents, allChildDocuments, document),
    onBeginDrag: beginDrag,
    onDocumentDragLeave: handleDocumentDragLeave,
    onDocumentDragOver: handleDocumentDragOver,
    onDropDocument: finishDocumentDrop,
    onDragEnd: resetDrag,
    onDeleteDocument,
    onCreateChildDocument,
    onMoveDocument,
    onMoveDocumentToParent,
    onPermanentlyDelete,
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
    documentsByFolder,
    dropTargetId,
    draggingItem,
    expandedFolderIds,
    folders,
    folderDraft,
    folderSaving,
    allowCreate: view === 'documents' || view === 'shared',
    allowManage: view === 'documents',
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
    onBeginDrag: beginDrag,
    onCancelFolderCreate,
    onCreateFolder,
    onDragEnd: resetDrag,
    onDragLeaveTarget: handleDragLeaveTarget,
    onDragOverTarget: handleDragOverTarget,
    onDropTarget: finishDrop,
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
      <div className="swan-navigation-rail">
        <div className="swan-sidebar-brand" title={BRAND.name}>
          <span className="swan-sidebar-brand-mark">
            <BrandMark size={30} />
          </span>
        </div>

        <button
          type="button"
          className="swan-sidebar-search-trigger"
          aria-label="搜索文档"
          title="搜索文档"
          onClick={focusSearch}
        >
          <Search aria-hidden="true" size={18} strokeWidth={1.8} />
        </button>
        <Suspense
          fallback={
            <button
              type="button"
              className="swan-sidebar-search-trigger"
              aria-label="通知"
              disabled
            >
              <Bell aria-hidden="true" size={18} strokeWidth={1.8} />
            </button>
          }
        >
          <NotificationCenter onUnreadCountChange={setNotificationUnread} />
        </Suspense>

        {view !== 'trash' && (
          <SidebarCreateControl
            creating={creating}
            saveState={saveState}
            onCreate={onCreate}
            onCreateFolder={() => onCreateFolder(null)}
            onImport={onImport}
          />
        )}

        <nav className="swan-sidebar-nav" aria-label="站点导航">
          <Link
            aria-label="全部文档"
            title="全部文档"
            className={view === 'documents' && folderScope === 'all' ? 'is-selected' : undefined}
            to={viewTo('documents')}
            replace
            onClick={(event) => handleViewClick(event, 'documents')}
            onMouseEnter={() => prefetchView('documents')}
            onTouchStart={() => prefetchView('documents')}
            onFocus={() => prefetchView('documents')}
          >
            <FileText
              className="swan-nav-icon is-documents"
              aria-hidden="true"
              size={18}
              strokeWidth={1.8}
            />
            <span>全部文档</span>
          </Link>
          <Link
            aria-label="最近浏览"
            title="最近浏览"
            className={view === 'recent' ? 'is-selected' : undefined}
            to={viewTo('recent')}
            replace
            onClick={(event) => handleViewClick(event, 'recent')}
            onMouseEnter={() => prefetchView('recent')}
            onTouchStart={() => prefetchView('recent')}
            onFocus={() => prefetchView('recent')}
          >
            <Clock3
              className="swan-nav-icon is-recent"
              aria-hidden="true"
              size={18}
              strokeWidth={1.8}
            />
            <span>最近浏览</span>
          </Link>
          <Link
            aria-label="收藏"
            title="收藏"
            className={view === 'favorites' ? 'is-selected' : undefined}
            to={viewTo('favorites')}
            replace
            onClick={(event) => handleViewClick(event, 'favorites')}
            onMouseEnter={() => prefetchView('favorites')}
            onTouchStart={() => prefetchView('favorites')}
            onFocus={() => prefetchView('favorites')}
          >
            <Star
              className="swan-nav-icon is-favorites"
              aria-hidden="true"
              size={18}
              strokeWidth={1.8}
            />
            <span>收藏</span>
          </Link>
          <Link
            aria-label="共享给我"
            title="共享给我"
            className={view === 'shared' ? 'is-selected' : undefined}
            to={viewTo('shared')}
            replace
            onClick={(event) => handleViewClick(event, 'shared')}
            onMouseEnter={() => prefetchView('shared')}
            onTouchStart={() => prefetchView('shared')}
            onFocus={() => prefetchView('shared')}
          >
            <Users
              className="swan-nav-icon is-shared"
              aria-hidden="true"
              size={18}
              strokeWidth={1.8}
            />
            <span>共享给我</span>
          </Link>
        </nav>

        <div className="swan-navigation-rail-spacer" />

        <div className="swan-sidebar-footer">
          <SidebarUserMenu
            user={user}
            linkedProviders={linkedProviders}
            notificationUnread={notificationUnread}
            onBindProvider={onBindProvider}
            onOpenPasswordSettings={onOpenPasswordSettings}
            onSignOut={onSignOut}
            isTrashActive={view === 'trash'}
            onNavigate={onNavigate}
          />
        </div>
      </div>

      <div
        id="swan-documents-panel"
        className="swan-documents-panel"
        aria-hidden={sidebarCollapsed}
      >
        <div className="swan-sidebar-search">
          <Search aria-hidden="true" size={15} strokeWidth={1.8} />
          <input
            ref={searchInputRef}
            type="search"
            value={searchValue}
            aria-label="搜索文档"
            placeholder="搜索标题和正文"
            onChange={(event) => onSearchChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                onSearchChange('');
                event.currentTarget.blur();
              }
            }}
          />
          {hasSearch ? (
            <button type="button" aria-label="清除搜索" onClick={() => onSearchChange('')}>
              <X className="swan-icon-tone-slate" aria-hidden="true" size={13} strokeWidth={1.8} />
            </button>
          ) : (
            <kbd>⌘K</kbd>
          )}
        </div>

        <SidebarDocumentSection ctx={sectionContext} />
      </div>
      <div
        className="swan-sidebar-resizer"
        role="separator"
        aria-label="调整侧栏宽度"
        aria-orientation="vertical"
        aria-valuemin={MIN_SIDEBAR_WIDTH}
        aria-valuemax={maxSidebarWidth}
        aria-valuenow={sidebarWidth}
        tabIndex={sidebarCollapsed ? -1 : 0}
        onDoubleClick={() => {
          resizeSidebar(300);
          onSidebarWidthCommit();
        }}
        onKeyDown={handleResizeKeyDown}
        onPointerDown={handleResizeStart}
        onPointerMove={handleResizeMove}
        onPointerUp={handleResizeEnd}
        onPointerCancel={handleResizeEnd}
        onLostPointerCapture={finishSidebarResize}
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
