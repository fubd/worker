import { useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { App } from 'antd';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';

import type { PublicId } from '@/shared/ids';
import type { AuthUser, DocumentPlacement, DocumentSummary } from '@/shared/types';
import { api } from '../api/client';
import { DOCUMENT_TEMPLATES } from '../document-templates';
import { errorMessage } from '../errors';
import {
  downloadDocumentHtml,
  downloadDocumentJson,
  downloadDocumentMarkdown,
} from '../workspace/document-utils';
import { buildFlatDocumentLocations, buildSidebarData } from '../sidebar/sidebar-data';
import { useSidebarDrag } from '../sidebar/useSidebarDrag';
import { useSidebarResize } from '../sidebar/useSidebarResize';
import { SidebarDocumentRows, type SidebarRowContext } from './sidebar/SidebarDocumentRows';
import type { SidebarSectionContext } from './sidebar/SidebarDocumentSection';
import { documentMenuItems } from './sidebar/sidebar-menus';
import { MoveDocumentModal } from './sidebar/MoveDocumentModal';
import { WorkspaceSidebarPanel } from './sidebar/WorkspaceSidebarPanel';
import { WorkspaceSidebarRail } from './sidebar/WorkspaceSidebarRail';
import type { DocumentView } from '../workspace-utils';
import { useWorkspaceStore } from '../workspace/store';

interface WorkspaceSidebarProps {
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
  const { message } = App.useApp();

  const {
    activeId,
    cancelDocumentPrefetch,
    changeSearch,
    createDocument,
    creating,
    deletingDocumentId,
    documentChildren,
    documents,
    expandedDocumentIds,
    listLoading,
    loadMoreDocuments,
    loadingMore,
    moveDocument,
    moving,
    renameDocument,
    duplicateDocumentById,
    importDocument,
    nextCursor,
    patch,
    prefetchDocument,
    reorderDocument,
    saveState,
    selectDocument,
    toggleDocumentExpanded,
    toggleFavorite,
    togglePinned,
  } = useWorkspaceStore(
    useShallow((state) => ({
      activeId: state.activeId,
      cancelDocumentPrefetch: state.cancelDocumentPrefetch,
      changeSearch: state.changeSearch,
      createDocument: state.createDocument,
      creating: state.creating,
      deletingDocumentId: state.deletingDocumentId,
      documentChildren: state.documentChildren,
      documents: state.documents,
      expandedDocumentIds: state.expandedDocumentIds,
      listLoading: state.listLoading,
      loadMoreDocuments: state.loadMoreDocuments,
      loadingMore: state.loadingMore,
      moveDocument: state.moveDocument,
      moving: state.moving,
      renameDocument: state.renameDocument,
      duplicateDocumentById: state.duplicateDocumentById,
      importDocument: state.importDocument,
      nextCursor: state.nextCursor,
      patch: state.patch,
      prefetchDocument: state.prefetchDocument,
      reorderDocument: state.reorderDocument,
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
  const onImport = () => patch({ sidebarOpen: false, importOpen: true, importParentId: null });
  const onNavigate = closeSidebar;
  const onSelect = (id: PublicId) => {
    closeSidebar();
    void selectDocument(id);
  };
  const onLoadMore = () => void loadMoreDocuments();
  const onMoveDocumentToParent = (document: DocumentSummary, parentId: PublicId | null) =>
    moveDocument(document, parentId);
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
  const [moveDialog, setMoveDialog] = useState<DocumentSummary | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const drag = useSidebarDrag({
    documentChildren,
    documents,
    onMoveDocumentToParent,
    onReorderDocument,
  });
  const resize = useSidebarResize({
    onSidebarWidthChange,
    onSidebarWidthCommit,
    sidebarCollapsed,
    sidebarWidth,
  });
  const sidebarData = buildSidebarData({ documentChildren, documents, hasSearch, view });
  const flatDocumentLocations =
    hasSearch || view !== 'documents'
      ? buildFlatDocumentLocations(documents)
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

  const exportDocument = async (document: DocumentSummary, key: string) => {
    const hideLoading = message.loading('正在准备导出...', 0);
    try {
      if (useWorkspaceStore.getState().activeDocument?.id === document.id) {
        await useWorkspaceStore.getState().savePendingChanges();
      }
      const record = await api.getDocument(document.id);
      if (key === 'export-markdown') {
        await downloadDocumentMarkdown(record);
        message.success('Markdown 已下载');
      } else if (key === 'export-html') {
        downloadDocumentHtml(record);
        message.success('HTML 已下载');
      } else {
        downloadDocumentJson(record);
        message.success('雨燕文档文件已下载');
      }
    } catch (error) {
      message.error(errorMessage(error, '导出失败'));
    } finally {
      hideLoading();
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
    allowDocumentReorder: !hasSearch && (view === 'documents' || view === 'favorites'),
    documents,
    allChildDocuments: sidebarData.allChildDocuments,
    documentChildren,
    getDocumentMenuItems: documentMenuItems,
    onRenameDocument: (document, title) => void renameDocument(document, title),
    onDuplicateDocument: (document) => void duplicateDocumentById(document),
    onOpenMoveDialog: (document) => setMoveDialog(document),
    onExportDocument: (document, key) => void exportDocument(document, key),
    onBeginDrag: drag.beginDrag,
    onDropDocument: drag.finishDocumentDrop,
    onDragEnd: drag.handleDragEnd,
    onDragOverTarget: drag.handleDragOverTarget,
    onDragLeaveTarget: drag.handleDragLeaveTarget,
    onRememberDocumentDrop: drag.rememberDocumentDrop,
    onDeleteDocument,
    onCreateChildDocument,
    onImportIntoDocument: (parent) => {
      closeSidebar();
      patch({ importOpen: true, importParentId: parent.id });
    },
    onCreateFromTemplate: (parent, templateId) => {
      const template = DOCUMENT_TEMPLATES.find((item) => item.id === templateId);
      if (template) void importDocument({ ...template.input, parentId: parent.id });
    },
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
    documents,
    dropTargetId: drag.dropTargetId,
    draggingItem: drag.draggingItem,
    hasMore,
    hasSearch,
    listLoading,
    loadingMore,
    rootDocuments: sidebarData.rootDocuments,
    sectionSummary: sidebarData.sectionSummary,
    sectionTitle: sidebarData.sectionTitle,
    showDocumentTree: sidebarData.showDocumentTree,
    view,
    renderDocumentRows,
    onBeginDrag: drag.beginDrag,
    onDragEnd: drag.handleDragEnd,
    onDragLeaveTarget: drag.handleDragLeaveTarget,
    onDragOverTarget: drag.handleDragOverTarget,
    onDropTarget: drag.finishDrop,
    hasPendingDocumentDrop: drag.hasPendingDocumentDrop,
    onFinishPendingDocumentDrop: drag.finishPendingDocumentDrop,
    onLoadMore,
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
        notificationUnread={notificationUnread}
        onCreate={onCreate}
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
      <MoveDocumentModal
        key={moveDialog?.id ?? 'closed'}
        document={moveDialog}
        documents={documents}
        allChildDocuments={sidebarData.allChildDocuments}
        busy={moving}
        onClose={() => setMoveDialog(null)}
        onConfirm={(document, parentId) => {
          setMoveDialog(null);
          onMoveDocumentToParent(document, parentId);
        }}
      />
    </aside>
  );
}
