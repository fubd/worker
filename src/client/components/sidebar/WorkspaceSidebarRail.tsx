import { lazy, Suspense, type MouseEvent as ReactMouseEvent } from 'react';
import { Bell, Clock3, FileText, Search, Star, Users } from 'lucide-react';
import { Link, useFetcher } from 'react-router';

import { BRAND } from '@/shared/brand';
import type { PublicId } from '@/shared/ids';
import type { AuthUser, DocumentSummary } from '@/shared/types';
import type { DocumentView, FolderScope, SaveState } from '../../workspace-utils';
import { docsRoute } from '../../workspace/document-utils';
import { BrandMark } from '../BrandMark';
import { SidebarCreateControl } from './SidebarCreateControl';
import { SidebarUserMenu } from './SidebarUserMenu';

const NotificationCenter = lazy(() =>
  import(/* webpackChunkName: "notification-center" */ '../NotificationCenter').then((module) => ({
    default: module.NotificationCenter,
  })),
);

interface WorkspaceSidebarRailProps {
  activeId: PublicId | null;
  creating: boolean;
  documents: DocumentSummary[];
  folderScope: FolderScope;
  notificationUnread: number;
  onBindProvider: (provider: 'google' | 'github') => void;
  onCreate: () => void;
  onCreateFolder: () => void;
  onImport: () => void;
  onNavigate: () => void;
  onNotificationUnreadChange: (count: number) => void;
  onOpenPasswordSettings: () => void;
  onSearchTrigger: () => void;
  onSignOut: () => void;
  saveState: SaveState;
  searchValue: string;
  user: AuthUser;
  view: DocumentView;
}

export function WorkspaceSidebarRail({
  activeId,
  creating,
  documents,
  folderScope,
  notificationUnread,
  onBindProvider,
  onCreate,
  onCreateFolder,
  onImport,
  onNavigate,
  onNotificationUnreadChange,
  onOpenPasswordSettings,
  onSearchTrigger,
  onSignOut,
  saveState,
  searchValue,
  user,
  view,
}: WorkspaceSidebarRailProps) {
  const viewPrefetcher = useFetcher();
  const hasSearch = searchValue.trim().length > 0;
  const isViewActive = (target: DocumentView) =>
    view === target && folderScope === 'all' && !hasSearch;
  const isViewSelected = (target: DocumentView) =>
    target === 'documents' ? view === target && folderScope === 'all' : view === target;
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

  return (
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
        onClick={onSearchTrigger}
      >
        <Search aria-hidden="true" size={18} strokeWidth={1.8} />
      </button>
      <Suspense
        fallback={
          <button type="button" className="swan-sidebar-search-trigger" aria-label="通知" disabled>
            <Bell aria-hidden="true" size={18} strokeWidth={1.8} />
          </button>
        }
      >
        <NotificationCenter onUnreadCountChange={onNotificationUnreadChange} />
      </Suspense>

      {view !== 'trash' && (
        <SidebarCreateControl
          creating={creating}
          saveState={saveState}
          onCreate={onCreate}
          onCreateFolder={onCreateFolder}
          onImport={onImport}
        />
      )}

      <nav className="swan-sidebar-nav" aria-label="站点导航">
        <Link
          aria-label="全部文档"
          title="全部文档"
          className={isViewSelected('documents') ? 'is-selected' : undefined}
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
          className={isViewSelected('recent') ? 'is-selected' : undefined}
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
          className={isViewSelected('favorites') ? 'is-selected' : undefined}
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
          className={isViewSelected('shared') ? 'is-selected' : undefined}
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
          linkedProviders={user.linkedProviders}
          notificationUnread={notificationUnread}
          onBindProvider={onBindProvider}
          onOpenPasswordSettings={onOpenPasswordSettings}
          onSignOut={onSignOut}
          isTrashActive={view === 'trash'}
          onNavigate={onNavigate}
        />
      </div>
    </div>
  );
}
