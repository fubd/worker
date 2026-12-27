import {
  ChevronDown,
  Clock3,
  FileText,
  PanelLeftOpen,
  Plus,
  Search,
  Star,
  UsersRound,
} from 'lucide-react';
import { Link, useLocation } from 'react-router';

import { BRAND } from '@/shared/brand';
import { BrandMark } from '../../components/BrandMark';
import { DocumentLoading, SidebarListSkeleton } from '../../components/LoadingSkeletons';
import { parseDocumentView } from '../../workspace-utils';

export function DocsHydrateFallback() {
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
          <div className="swan-sidebar-toolbar" aria-hidden="true">
            <span className="swan-sidebar-quick-open">
              <Search size={15} strokeWidth={1.8} />
              <span>搜索</span>
              <kbd>⌘K</kbd>
            </span>
            <span className="swan-sidebar-create-control">
              <span className="swan-sidebar-create-main">
                <Plus className="swan-sidebar-create-icon" size={16} strokeWidth={1.8} />
                <span>新建</span>
                <ChevronDown className="swan-sidebar-create-chevron" size={13} strokeWidth={2} />
              </span>
            </span>
          </div>
          <div className="swan-sidebar-section-head">
            <span className="swan-sidebar-section-copy">
              <span className="swan-sidebar-section-title">{viewLabel}</span>
            </span>
          </div>
          <SidebarListSkeleton label="正在读取文档列表" />
        </div>
        <span className="swan-sidebar-layout-toggle" aria-hidden="true">
          <PanelLeftOpen aria-hidden="true" size={16} strokeWidth={1.9} />
        </span>
      </aside>
      <main className="swan-workspace-main">
        <div className="swan-workspace-content">
          <header className="swan-workspace-topbar">
            <div className="swan-workspace-location">
              <span className="swan-mobile-location swan-mobile-location-static">
                <span>{viewLabel}</span>
              </span>
              <nav className="swan-editor-breadcrumb" aria-label="当前位置">
                {view === 'documents' ? (
                  <span className="swan-editor-breadcrumb-link is-static">{viewLabel}</span>
                ) : (
                  <span className="swan-editor-breadcrumb-current">{viewLabel}</span>
                )}
              </nav>
            </div>
          </header>
          <DocumentLoading label="正在打开文档" />
        </div>
      </main>
    </div>
  );
}
