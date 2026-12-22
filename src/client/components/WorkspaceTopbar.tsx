import { lazy, Suspense } from 'react';
import { Button, Dropdown, type MenuProps } from 'antd';
import {
  Check,
  ChevronDown,
  ChevronRight,
  LoaderCircle,
  Menu,
  MessageSquareText,
  MoreVertical,
  PencilLine,
  Pin,
  Presentation,
  RefreshCw,
  RotateCw,
  Share2,
  Star,
} from 'lucide-react';

import { useShallow } from 'zustand/react/shallow';

const PresentationTopbar = lazy(() =>
  import('./PresentationTopbar').then((module) => ({ default: module.PresentationTopbar })),
);

import { SaveStatus } from './docs/DocsEditor';
import { preloadDocsEditorRuntime } from './docs/preloadEditorRuntime';
import { CollaborationPresence } from './docs/CollaborationPresence';
import { OverflowText } from './OverflowText';
import { selectDocumentMode, useWorkspaceStore } from '../workspace/store';
import type { DocumentView, FolderScope } from '../workspace-utils';
import type { DocumentSummary, FolderSummary } from '@/shared/types';
import {
  canCommentOnDocument,
  canEditDocument,
  canManageDocumentMembers,
} from '../workspace-utils';

export function WorkspaceTopbar({
  view,
  folderScope,
  searchQuery,
  breadcrumbFolders,
  documentTrail,
  mobileLocationLabel,
  activeDocument,
  documentPending,
  reloadingActiveDocument,
  actionItems,
  shareActionItems,
  onRunAction,
  onEnterPresentation,
  onExitPresentation,
}: {
  view: DocumentView;
  folderScope: FolderScope;
  searchQuery: string;
  breadcrumbFolders: FolderSummary[];
  documentTrail: DocumentSummary[];
  mobileLocationLabel: string;
  activeDocument: DocumentSummary | null;
  documentPending: boolean;
  reloadingActiveDocument: boolean;
  actionItems: MenuProps['items'];
  shareActionItems: MenuProps['items'];
  onRunAction: (key: string) => void;
  onEnterPresentation: () => void;
  onExitPresentation: () => void;
}) {
  const actionsBusy = documentPending || reloadingActiveDocument;
  const saveState = useWorkspaceStore((state) => state.saveState);
  const commentsOpen = useWorkspaceStore((state) => state.commentsOpen);
  const documentMode = useWorkspaceStore(selectDocumentMode);
  const presentationOpen = useWorkspaceStore((state) => state.presentationOpen);
  const presentationPaged = useWorkspaceStore((state) => state.presentationPaged);
  const presentationFontScale = useWorkspaceStore((state) => state.presentationFontScale);
  const presentationPageIndex = useWorkspaceStore((state) => state.presentationPageIndex);
  const collaborationStatus = useWorkspaceStore((state) => state.collaborationStatus);
  const collaborationStatusDocumentId = useWorkspaceStore(
    (state) => state.collaborationStatusDocumentId,
  );
  const collaborationOnlineCount = useWorkspaceStore((state) => state.collaborationOnlineCount);
  const owner = canManageDocumentMembers(activeDocument?.accessRole);
  const editable = canEditDocument(activeDocument?.accessRole);
  const collaborationConnecting =
    editable &&
    (collaborationStatusDocumentId !== activeDocument?.id ||
      collaborationStatus === null ||
      collaborationStatus === 'connecting');
  const displayedDocumentMode = collaborationConnecting ? 'read' : documentMode;
  const editPending = editable && collaborationConnecting && documentMode === 'edit';
  const commentable = canCommentOnDocument(activeDocument?.accessRole);
  const {
    enterEditMode,
    finishEditing,
    patch,
    reloadActiveDocument,
    saveDocument,
    selectDocument,
    selectFolder,
    toggleFavorite,
    togglePinned,
  } = useWorkspaceStore(
    useShallow((state) => ({
      enterEditMode: state.enterEditMode,
      finishEditing: state.finishEditing,
      patch: state.patch,
      reloadActiveDocument: state.reloadActiveDocument,
      saveDocument: state.saveDocument,
      selectDocument: state.selectDocument,
      selectFolder: state.selectFolder,
      toggleFavorite: state.toggleFavorite,
      togglePinned: state.togglePinned,
    })),
  );

  if (presentationOpen) {
    return (
      <Suspense fallback={<header className="swan-workspace-topbar swan-presentation-topbar" />}>
        <PresentationTopbar
          content={
            (activeDocument as unknown as { content?: import('@tiptap/react').JSONContent } | null)
              ?.content ?? null
          }
          paged={presentationPaged}
          fontScale={presentationFontScale}
          pageIndex={presentationPageIndex}
          onPagedChange={(paged) =>
            useWorkspaceStore.setState({ presentationPaged: paged, presentationPageIndex: 0 })
          }
          onFontScaleChange={(fontScale) =>
            useWorkspaceStore.setState({ presentationFontScale: fontScale })
          }
          onPageIndexChange={(pageIndex) =>
            useWorkspaceStore.setState({ presentationPageIndex: pageIndex })
          }
          onReset={() =>
            useWorkspaceStore.setState({
              presentationFontScale: 1,
              presentationPageIndex: 0,
              presentationPaged: false,
            })
          }
          onExit={onExitPresentation}
        />
      </Suspense>
    );
  }

  return (
    <header className="swan-workspace-topbar">
      <div className="swan-workspace-location">
        <button
          type="button"
          className="swan-workspace-menu-button"
          aria-label="打开菜单"
          onClick={() => patch({ sidebarOpen: true })}
        >
          <Menu className="swan-icon-tone-slate" aria-hidden="true" size={18} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className="swan-mobile-location"
          aria-label={`打开位置菜单：${mobileLocationLabel}`}
          onClick={() => patch({ sidebarOpen: true })}
        >
          <span>{mobileLocationLabel}</span>
          <ChevronDown
            className="swan-icon-tone-slate"
            aria-hidden="true"
            size={13}
            strokeWidth={1.8}
          />
        </button>
        <nav className="swan-editor-breadcrumb" aria-label="当前位置">
          {view === 'documents' ? (
            <>
              <button
                type="button"
                className="swan-editor-breadcrumb-link"
                onClick={() => void selectFolder('all')}
              >
                全部文档
              </button>
              {folderScope === 'unfiled' && (
                <span className="swan-editor-breadcrumb-segment">
                  <ChevronRight
                    className="swan-icon-tone-slate"
                    aria-hidden="true"
                    size={13}
                    strokeWidth={1.8}
                  />
                  <span className="swan-editor-breadcrumb-current">根目录</span>
                </span>
              )}
              {breadcrumbFolders.map((folder, index) => (
                <span className="swan-editor-breadcrumb-segment" key={folder.id}>
                  <ChevronRight
                    className="swan-icon-tone-slate"
                    aria-hidden="true"
                    size={13}
                    strokeWidth={1.8}
                  />
                  {index === breadcrumbFolders.length - 1 ? (
                    <OverflowText text={folder.name} className="swan-editor-breadcrumb-folder" />
                  ) : (
                    <button
                      type="button"
                      className="swan-editor-breadcrumb-link"
                      onClick={() => void selectFolder(folder.id)}
                    >
                      <OverflowText text={folder.name} className="swan-editor-breadcrumb-folder" />
                    </button>
                  )}
                </span>
              ))}
              {documentTrail.map((document) => (
                <span className="swan-editor-breadcrumb-segment" key={document.id}>
                  <ChevronRight
                    className="swan-icon-tone-slate"
                    aria-hidden="true"
                    size={13}
                    strokeWidth={1.8}
                  />
                  <button
                    type="button"
                    className="swan-editor-breadcrumb-link"
                    onClick={() => void selectDocument(document.id)}
                  >
                    <OverflowText text={document.title} className="swan-editor-breadcrumb-folder" />
                  </button>
                </span>
              ))}
              {searchQuery && (
                <span className="swan-editor-breadcrumb-segment">
                  <ChevronRight
                    className="swan-icon-tone-slate"
                    aria-hidden="true"
                    size={13}
                    strokeWidth={1.8}
                  />
                  <OverflowText
                    text={`搜索：${searchQuery}`}
                    className="swan-editor-breadcrumb-current"
                  />
                </span>
              )}
            </>
          ) : (
            <span className="swan-editor-breadcrumb-current">
              {view === 'favorites' ? '收藏' : view === 'shared' ? '共享给我' : '最近浏览'}
            </span>
          )}
        </nav>
      </div>

      {activeDocument && (
        <div className="swan-workspace-actions" aria-busy={actionsBusy || undefined}>
          {collaborationStatus &&
            collaborationStatus !== 'disabled' &&
            collaborationStatusDocumentId === activeDocument.id && (
              <CollaborationPresence
                status={collaborationStatus}
                onlineCount={collaborationOnlineCount}
              />
            )}
          <SaveStatus state={saveState} />
          {saveState === 'error' && (
            <Button
              size="small"
              type="link"
              icon={<RefreshCw aria-hidden="true" size={13} strokeWidth={1.8} />}
              disabled={actionsBusy}
              onClick={() => void saveDocument()}
            >
              重试
            </Button>
          )}
          {saveState === 'conflict' && (
            <Button
              size="small"
              type="link"
              icon={<RotateCw aria-hidden="true" size={13} strokeWidth={1.8} />}
              disabled={actionsBusy}
              onClick={() => void reloadActiveDocument()}
            >
              重新加载
            </Button>
          )}
          {commentable && (
            <Button
              className={
                commentsOpen
                  ? 'swan-document-comments-button is-active'
                  : 'swan-document-comments-button'
              }
              type="text"
              disabled={actionsBusy}
              aria-pressed={commentsOpen}
              icon={
                <MessageSquareText
                  className="swan-icon-tone-blue"
                  aria-hidden="true"
                  size={16}
                  strokeWidth={1.8}
                />
              }
              aria-label="页面评论"
              title={commentsOpen ? '收起评论' : '页面评论'}
              onClick={() => patch({ commentsOpen: !commentsOpen, commentsFocusId: null })}
            />
          )}
          {owner && (
            <>
              <Button
                className={
                  activeDocument.pinned
                    ? 'swan-document-pin-button is-active'
                    : 'swan-document-pin-button'
                }
                type="text"
                disabled={actionsBusy}
                icon={
                  <Pin
                    aria-hidden="true"
                    size={16}
                    strokeWidth={1.8}
                    fill={activeDocument.pinned ? 'currentColor' : 'none'}
                  />
                }
                aria-label={activeDocument.pinned ? '取消置顶' : '置顶文档'}
                title={activeDocument.pinned ? '取消置顶' : '置顶文档'}
                aria-pressed={activeDocument.pinned}
                onClick={() => void togglePinned(activeDocument)}
              />
              <Button
                className={
                  activeDocument.favorite
                    ? 'swan-document-favorite-button is-active'
                    : 'swan-document-favorite-button'
                }
                type="text"
                disabled={actionsBusy}
                icon={
                  <Star
                    aria-hidden="true"
                    size={17}
                    strokeWidth={1.8}
                    fill={activeDocument.favorite ? 'currentColor' : 'none'}
                  />
                }
                aria-label={activeDocument.favorite ? '取消收藏' : '收藏'}
                title={activeDocument.favorite ? '取消收藏' : '收藏'}
                aria-pressed={activeDocument.favorite}
                onClick={() => void toggleFavorite(activeDocument)}
              />
              <Dropdown
                disabled={actionsBusy}
                trigger={['click']}
                placement="bottomRight"
                menu={{
                  items: shareActionItems,
                  onClick: ({ key }) => onRunAction(key),
                }}
              >
                <Button
                  className="swan-document-share-button"
                  type="text"
                  disabled={actionsBusy}
                  icon={
                    <Share2
                      className="swan-icon-tone-teal"
                      aria-hidden="true"
                      size={16}
                      strokeWidth={1.8}
                    />
                  }
                  aria-label="分享与权限"
                  title="分享与权限"
                />
              </Dropdown>
            </>
          )}
          <Button
            className="swan-document-present-button"
            type="text"
            disabled={actionsBusy}
            icon={
              <Presentation
                className="swan-icon-tone-violet"
                aria-hidden="true"
                size={16}
                strokeWidth={1.8}
              />
            }
            aria-label="演示"
            title="演示"
            onClick={onEnterPresentation}
          />
          {editable && (
            <Button
              className={
                displayedDocumentMode === 'edit'
                  ? 'swan-document-mode-button is-completing'
                  : 'swan-document-mode-button'
              }
              type="text"
              disabled={actionsBusy || editPending}
              title={editPending ? '正在准备实时编辑' : undefined}
              icon={
                editPending ? (
                  <LoaderCircle
                    className="swan-save-icon is-spinning"
                    aria-hidden="true"
                    size={15}
                    strokeWidth={1.8}
                  />
                ) : displayedDocumentMode === 'edit' ? (
                  <Check aria-hidden="true" size={15} strokeWidth={2} />
                ) : (
                  <PencilLine aria-hidden="true" size={15} strokeWidth={1.8} />
                )
              }
              onPointerEnter={() => {
                if (displayedDocumentMode !== 'edit' && editable && !presentationOpen) {
                  preloadDocsEditorRuntime();
                }
              }}
              onFocus={() => {
                if (displayedDocumentMode !== 'edit' && editable && !presentationOpen) {
                  preloadDocsEditorRuntime();
                }
              }}
              onClick={() =>
                displayedDocumentMode === 'edit' ? void finishEditing() : enterEditMode()
              }
            >
              {editPending ? '正在准备…' : displayedDocumentMode === 'edit' ? '完成' : '编辑'}
            </Button>
          )}
          <Dropdown
            disabled={actionsBusy}
            trigger={['click']}
            placement="bottomRight"
            menu={{ items: actionItems, onClick: ({ key }) => onRunAction(key) }}
          >
            <Button
              className="swan-workspace-more"
              type="text"
              disabled={actionsBusy}
              icon={
                <MoreVertical
                  className="swan-icon-tone-slate"
                  aria-hidden="true"
                  size={18}
                  strokeWidth={1.8}
                />
              }
              aria-label="文档操作"
              title="文档操作"
            />
          </Dropdown>
        </div>
      )}
    </header>
  );
}
