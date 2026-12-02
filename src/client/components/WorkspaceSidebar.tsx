import {
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { type MenuProps } from 'antd';
import {
  Clock3,
  FileDown,
  FileText,
  Folder,
  FolderInput,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { Link, useFetcher } from 'react-router';

import { BRAND } from '@/shared/brand';
import { isPublicId, type PublicId } from '@/shared/ids';
import type { AuthUser, DocumentSummary, FolderSummary } from '@/shared/types';
import { BrandMark } from './BrandMark';
import { buildFolderTree, getFolderPathLabel, isFolderInSubtree } from '../folder-utils';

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
import { type DocumentView, type FolderScope, type SaveState } from '../workspace-utils';

interface WorkspaceSidebarProps {
  activeId: PublicId | null;
  batchBusy: boolean;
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
  selectionMode: boolean;
  selectedDocumentIds: ReadonlySet<PublicId>;
  user: AuthUser;
  view: DocumentView;
  onBindProvider: (provider: 'google' | 'github') => void;
  onBatchDelete: (ids: PublicId[]) => void;
  onBatchExport: (ids: PublicId[]) => void;
  onBatchFavorite: (ids: PublicId[], favorite: boolean) => void;
  onBatchMove: (ids: PublicId[], folderId: PublicId | null) => void;
  onCancelFolderCreate: () => void;
  onClearSelection: () => void;
  onCreate: () => void;
  onCreateFolder: (parentId: PublicId | null) => void;
  onDeleteDocument: (document: DocumentSummary) => void;
  onDeleteFolder: (folder: FolderSummary) => void;
  onEditFolder: (folder: FolderSummary) => void;
  onFolderCreateDocument: (folder: FolderSummary) => void;
  onFolderDraftChange: (value: string) => void;
  onImport: () => void;
  onLoadMore: () => void;
  onMoveDocument: (document: DocumentSummary, folderId: PublicId | null) => void;
  onMoveDocumentToParent: (
    document: DocumentSummary,
    folderId: PublicId | null,
    parentId: PublicId | null,
  ) => void;
  onMoveFolder: (folder: FolderSummary, parentId: PublicId | null) => void;
  onNavigate: () => void;
  onOpenPasswordSettings: () => void;
  onPermanentlyDelete: (document: DocumentSummary) => void;
  onRestore: (document: DocumentSummary) => void;
  onSearchChange: (value: string) => void;
  onSelect: (id: PublicId) => void;
  onCreateChildDocument: (parent: DocumentSummary) => void;
  onSignOut: () => void;
  onSubmitFolderCreate: () => void;
  onToggleFavorite: (document: DocumentSummary) => void;
  onToggleDocumentExpanded: (documentId: PublicId) => void;
  onTogglePinned: (document: DocumentSummary) => void;
  onToggleDocumentSelection: (id: PublicId) => void;
  onToggleSelectAll: (selected: boolean) => void;
  onToggleSelectionMode: () => void;
}

export function WorkspaceSidebar({
  activeId,
  batchBusy,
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
  selectionMode,
  selectedDocumentIds,
  user,
  view,
  onBindProvider,
  onBatchDelete,
  onBatchExport,
  onBatchFavorite,
  onBatchMove,
  onCancelFolderCreate,
  onClearSelection,
  onCreate,
  onCreateFolder,
  onDeleteDocument,
  onDeleteFolder,
  onEditFolder,
  onFolderCreateDocument,
  onFolderDraftChange,
  onImport,
  onLoadMore,
  onMoveDocument,
  onMoveDocumentToParent,
  onMoveFolder,
  onNavigate,
  onOpenPasswordSettings,
  onPermanentlyDelete,
  onRestore,
  onSearchChange,
  onSelect,
  onCreateChildDocument,
  onSignOut,
  onSubmitFolderCreate,
  onToggleFavorite,
  onToggleDocumentExpanded,
  onTogglePinned,
  onToggleDocumentSelection,
  onToggleSelectAll,
  onToggleSelectionMode,
}: WorkspaceSidebarProps) {
  'use no memo';

  const linkedProviders = user.linkedProviders;
  const hasSearch = searchValue.trim().length > 0;
  const viewPrefetcher = useFetcher();
  const [draggingItem, setDraggingItem] = useState<SidebarDragPayload | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const { expandedFolderIds, setExpandedFolderIds, setFolderExpanded } = useSidebarFolders({
    activeId,
    documents,
    folderScope,
    folders,
    searchValue,
    view,
  });

  const beginDrag = (event: ReactDragEvent<HTMLElement>, payload: SidebarDragPayload) => {
    setDraggingItem(payload);
    beginSidebarDrag(event, payload);
  };

  const resetDrag = () => {
    setDraggingItem(null);
    setDropTargetId(null);
  };
  const isViewActive = (target: DocumentView) =>
    view === target && folderScope === 'all' && !hasSearch;
  const prefetchView = (target: DocumentView, to: string) => {
    if (isViewActive(target)) return;
    if (window.location.pathname + window.location.search === to) return;
    viewPrefetcher.load(to);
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
    if (dropTargetId !== targetId) setDropTargetId(targetId);
  };

  const handleDragLeaveTarget = (targetId: string) => {
    setDropTargetId((current) => (current === targetId ? null : current));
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
  const showDocumentTree = view === 'documents' && !hasSearch;
  const selectedDocuments = documents.filter((document) => selectedDocumentIds.has(document.id));
  const selectedIds = selectedDocuments.map((document) => document.id);
  const selectedCount = selectedDocuments.length;
  const allSelected = documents.length > 0 && selectedCount === documents.length;
  const allSelectedFavorite =
    selectedCount > 0 && selectedDocuments.every((document) => document.favorite);
  const someSelectedFavorite = selectedDocuments.some((document) => document.favorite);

  const getFolderMenuItems = (folder: FolderSummary) => folderMenuItems(folders, folder);

  const batchMoveItems: MenuProps['items'] = [
    { key: 'move:none', label: '根目录' },
    ...folders.map((folder) => ({
      key: `move:${folder.id}`,
      label: getFolderPathLabel(folders, folder.id),
    })),
  ].map(({ key, label }) => ({
    key,
    label,
    icon: (
      <Folder className="swan-icon-tone-amber" aria-hidden="true" size={15} strokeWidth={1.8} />
    ),
  }));

  const batchMenuItems: MenuProps['items'] = [
    {
      key: 'move',
      label: '移动到',
      icon: (
        <FolderInput
          className="swan-icon-tone-blue"
          aria-hidden="true"
          size={15}
          strokeWidth={1.8}
        />
      ),
      children: batchMoveItems,
    },
    {
      key: 'favorite',
      label: allSelectedFavorite ? '取消收藏' : '收藏',
      icon: (
        <Star
          className="swan-icon-tone-amber"
          aria-hidden="true"
          size={15}
          strokeWidth={1.8}
          fill={allSelectedFavorite ? 'currentColor' : 'none'}
        />
      ),
      disabled: !allSelectedFavorite && !someSelectedFavorite,
    },
    {
      key: 'export',
      label: '导出',
      icon: (
        <FileDown className="swan-icon-tone-teal" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    { type: 'divider' },
    {
      key: 'delete',
      label: '移入回收站',
      danger: true,
      icon: <Trash2 aria-hidden="true" size={15} strokeWidth={1.8} />,
    },
  ];

  const handleFolderMenuAction = (folder: FolderSummary, key: string) => {
    if (key === 'create-child') {
      onCreateFolder(folder.id);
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
    selectionMode,
    selectedDocumentIds,
    expandedDocumentIds,
    batchBusy,
    saveState,
    deletingDocumentId,
    restoringId,
    purgingId,
    draggingItem,
    documents,
    allChildDocuments,
    documentChildren: initialDocumentChildren,
    getDocumentMenuItems: (document) =>
      documentMenuItems(folders, documents, allChildDocuments, document),
    onBeginDrag: beginDrag,
    onDragEnd: resetDrag,
    onDeleteDocument,
    onCreateChildDocument,
    onMoveDocument,
    onMoveDocumentToParent,
    onPermanentlyDelete,
    onRestore,
    onSelect,
    onToggleDocumentExpanded,
    onToggleDocumentSelection,
    onToggleFavorite,
    onTogglePinned,
  };

  const renderDocumentRows = (items: DocumentSummary[], depth = 0) => (
    <SidebarDocumentRows items={items} depth={depth} ctx={rowContext} />
  );

  const sectionContext: SidebarSectionContext = {
    allSelected,
    allSelectedFavorite,
    batchBusy,
    batchMenuItems,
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
    sectionSummary,
    sectionTitle,
    selectedCount,
    selectedIds,
    selectionMode,
    showDocumentTree,
    view,
    getFolderMenuItems,
    renderDocumentRows,
    onBeginDrag: beginDrag,
    onBatchDelete,
    onBatchExport,
    onBatchFavorite,
    onCancelFolderCreate,
    onClearSelection,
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
    onToggleSelectAll,
  };

  return (
    <aside className={isOpen ? 'swan-sidebar is-open' : 'swan-sidebar'}>
      <div className="swan-sidebar-brand">
        <span className="swan-sidebar-brand-mark">
          <BrandMark size={34} />
        </span>
        <span className="swan-sidebar-brand-copy">
          <strong>{BRAND.name}</strong>
          <small>{BRAND.tagline}</small>
        </span>
      </div>

      <div className="swan-sidebar-search">
        <Search aria-hidden="true" size={15} strokeWidth={1.8} />
        <input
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

      {view !== 'trash' && !selectionMode && (
        <SidebarCreateControl
          canSelect={!listLoading && documents.length > 0}
          creating={creating}
          saveState={saveState}
          onCreate={onCreate}
          onCreateFolder={() => onCreateFolder(null)}
          onImport={onImport}
          onToggleSelectionMode={onToggleSelectionMode}
        />
      )}

      <nav className="swan-sidebar-nav" aria-label="站点导航">
        <Link
          className={view === 'documents' && folderScope === 'all' ? 'is-selected' : undefined}
          to="/docs"
          replace
          onClick={(event) => handleViewClick(event, 'documents')}
          onMouseEnter={() => prefetchView('documents', '/docs')}
          onTouchStart={() => prefetchView('documents', '/docs')}
          onFocus={() => prefetchView('documents', '/docs')}
        >
          <FileText
            className="swan-nav-icon is-documents"
            aria-hidden="true"
            size={16}
            strokeWidth={1.8}
          />
          <span>全部文档</span>
        </Link>
        <Link
          className={view === 'recent' ? 'is-selected' : undefined}
          to="/docs?view=recent"
          replace
          onClick={(event) => handleViewClick(event, 'recent')}
          onMouseEnter={() => prefetchView('recent', '/docs?view=recent')}
          onTouchStart={() => prefetchView('recent', '/docs?view=recent')}
          onFocus={() => prefetchView('recent', '/docs?view=recent')}
        >
          <Clock3
            className="swan-nav-icon is-recent"
            aria-hidden="true"
            size={16}
            strokeWidth={1.8}
          />
          <span>最近浏览</span>
        </Link>
        <Link
          className={view === 'favorites' ? 'is-selected' : undefined}
          to="/docs?view=favorites"
          replace
          onClick={(event) => handleViewClick(event, 'favorites')}
          onMouseEnter={() => prefetchView('favorites', '/docs?view=favorites')}
          onTouchStart={() => prefetchView('favorites', '/docs?view=favorites')}
          onFocus={() => prefetchView('favorites', '/docs?view=favorites')}
        >
          <Star
            className="swan-nav-icon is-favorites"
            aria-hidden="true"
            size={16}
            strokeWidth={1.8}
          />
          <span>收藏</span>
        </Link>
      </nav>

      <SidebarDocumentSection ctx={sectionContext} />

      <div className="swan-sidebar-footer">
        <SidebarUserMenu
          user={user}
          linkedProviders={linkedProviders}
          onBindProvider={onBindProvider}
          onOpenPasswordSettings={onOpenPasswordSettings}
          onSignOut={onSignOut}
          isTrashActive={view === 'trash'}
          onNavigate={onNavigate}
        />
      </div>
    </aside>
  );
}
