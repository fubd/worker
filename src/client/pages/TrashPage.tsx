import { useEffect, useMemo, useState } from 'react';
import { Alert, App, Dropdown } from 'antd';
import {
  ArrowLeft,
  Clock3,
  FileText,
  Folder,
  Info,
  MoreHorizontal,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Link, Navigate, useLoaderData, type LoaderFunction } from 'react-router';

import type { AccountUsage, DocumentSummary } from '@/shared/types';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { BrandMark } from '../components/BrandMark';
import { UserAvatar } from '../components/UserAvatar';
import { loadTrashRouteData, type TrashRouteData } from '../trash-loader';
import { BRAND } from '@/shared/brand';
import { USER_DOCUMENT_LIMIT } from '@/shared/limits';

type TrashFilter = 'all' | 'today' | 'earlier';

const filterLabels: Record<TrashFilter, string> = {
  all: '全部',
  today: '今天',
  earlier: '更早',
};

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function isSameLocalDay(value: string, reference = new Date()): boolean {
  const date = new Date(value);
  return (
    date.getFullYear() === reference.getFullYear() &&
    date.getMonth() === reference.getMonth() &&
    date.getDate() === reference.getDate()
  );
}

function deletedAtLabel(value: string | null): string {
  if (!value) return '删除时间未知';
  const date = new Date(value);
  return isSameLocalDay(value) ? `今天 ${timeFormatter.format(date)}` : dateFormatter.format(date);
}

function TrashHeader({ user }: { user: TrashRouteData['user'] }) {
  return (
    <header className="swan-trash-header">
      <div className="swan-trash-header-main">
        <Link className="swan-trash-brand" to="/">
          <BrandMark size={30} />
          <span>{BRAND.name}</span>
        </Link>
        <span className="swan-trash-header-divider" aria-hidden="true" />
        <nav className="swan-trash-breadcrumb" aria-label="当前位置">
          <Link to="/docs">工作区</Link>
          <span aria-hidden="true">/</span>
          <strong>回收站</strong>
        </nav>
      </div>
      <div className="swan-trash-header-actions">
        <Link className="swan-trash-back" to="/docs">
          <ArrowLeft aria-hidden="true" size={15} strokeWidth={1.8} />
          <span>返回文档</span>
        </Link>
        {user && <UserAvatar user={user} size={32} className="swan-trash-avatar" />}
      </div>
    </header>
  );
}

function TrashLoadingShell() {
  return (
    <div className="swan-trash-page">
      <TrashHeader user={null} />
      <main className="swan-trash-main" aria-busy="true">
        <div className="swan-trash-shell">
          <header className="swan-trash-title-row">
            <div>
              <span className="swan-trash-eyebrow">工作区 · 已删除文档</span>
              <h1>回收站</h1>
              <p>恢复误删的文档，或永久清理不再需要的内容。</p>
            </div>
          </header>
          <div className="swan-trash-loading-grid" aria-label="正在读取回收站">
            {Array.from({ length: 3 }, (_, index) => (
              <div className="swan-trash-loading-card" key={index}>
                <span />
                <div>
                  <i />
                  <i />
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}

export const loader: LoaderFunction & { hydrate?: boolean } = async () => loadTrashRouteData();
loader.hydrate = true;

export function HydrateFallback() {
  return <TrashLoadingShell />;
}

export default function TrashPage() {
  return (
    <App>
      <TrashPageContent />
    </App>
  );
}

function TrashPageContent() {
  const loaderData = useLoaderData() as TrashRouteData;
  const { message, modal } = App.useApp();
  const { status, user: authUser, hydrateUser, markUnauthenticated } = useAuth();
  const [filter, setFilter] = useState<TrashFilter>('all');
  const [query, setQuery] = useState('');
  const [extraItems, setExtraItems] = useState<DocumentSummary[]>([]);
  const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set());
  const [usageOverride, setUsageOverride] = useState<AccountUsage | null>(null);
  const [nextCursorOverride, setNextCursorOverride] = useState<string | null | undefined>(
    undefined,
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [purgingId, setPurgingId] = useState<string | null>(null);

  useEffect(() => {
    if (loaderData.user) hydrateUser(loaderData.user);
    if (loaderData.unauthorized) markUnauthenticated();
  }, [hydrateUser, loaderData.unauthorized, loaderData.user, markUnauthenticated]);

  const user = authUser ?? loaderData.user;
  const usage = usageOverride ?? loaderData.usage;
  const items = useMemo(
    () =>
      [...loaderData.items, ...extraItems].filter(
        (document, index, documents) =>
          !removedIds.has(document.id) &&
          documents.findIndex((candidate) => candidate.id === document.id) === index,
      ),
    [extraItems, loaderData.items, removedIds],
  );
  const nextCursor = nextCursorOverride === undefined ? loaderData.nextCursor : nextCursorOverride;
  const folderNames = useMemo(
    () => new Map(loaderData.folders.map((folder) => [folder.id, folder.name])),
    [loaderData.folders],
  );

  const todayItems = useMemo(
    () => items.filter((document) => isSameLocalDay(document.deletedAt ?? document.updatedAt)),
    [items],
  );
  const todayCount = todayItems.length;
  const totalCount = usage?.documents.trash ?? items.length;
  const earlierCount = Math.max(0, totalCount - todayCount);
  const normalizedQuery = query.trim().toLocaleLowerCase('zh-CN');
  const visibleItems = items.filter((document) => {
    const isToday = isSameLocalDay(document.deletedAt ?? document.updatedAt);
    if (filter === 'today' && !isToday) return false;
    if (filter === 'earlier' && isToday) return false;
    if (!normalizedQuery) return true;
    return `${document.title} ${document.excerpt}`
      .toLocaleLowerCase('zh-CN')
      .includes(normalizedQuery);
  });
  const visibleToday = visibleItems.filter((document) =>
    isSameLocalDay(document.deletedAt ?? document.updatedAt),
  );
  const visibleEarlier = visibleItems.filter(
    (document) => !isSameLocalDay(document.deletedAt ?? document.updatedAt),
  );
  const counts: Record<TrashFilter, number> = {
    all: totalCount,
    today: todayCount,
    earlier: earlierCount,
  };

  if (loaderData.initialPlaceholder) return <TrashLoadingShell />;
  if (loaderData.unauthorized || status === 'unauthenticated') {
    return <Navigate to="/login" replace />;
  }
  if (!user) return <TrashLoadingShell />;

  const updateUsageAfterAction = (action: 'restore' | 'delete') => {
    const current = usageOverride ?? loaderData.usage;
    if (!current) return;
    setUsageOverride({
      ...current,
      documents: {
        ...current.documents,
        active: Math.max(0, current.documents.active + (action === 'restore' ? 1 : 0)),
        trash: Math.max(0, current.documents.trash - 1),
      },
    });
  };

  const restoreDocument = async (document: DocumentSummary) => {
    if (restoringId || purgingId) return;
    setRestoringId(document.id);
    try {
      await api.restoreDocument(document.id);
      setRemovedIds((current) => new Set(current).add(document.id));
      updateUsageAfterAction('restore');
      message.success('文档已恢复');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        markUnauthenticated();
        return;
      }
      message.error(error instanceof Error ? error.message : '恢复失败');
    } finally {
      setRestoringId(null);
    }
  };

  const permanentlyDeleteDocument = async (document: DocumentSummary) => {
    if (purgingId || restoringId) return;
    setPurgingId(document.id);
    try {
      const result = await api.permanentlyDeleteDocument(document.id);
      setRemovedIds((current) => new Set(current).add(document.id));
      updateUsageAfterAction('delete');
      message.success(
        result.deletedAttachmentCount > 0
          ? `文档已永久删除，同时清理 ${result.deletedAttachmentCount} 个附件`
          : '文档已永久删除',
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        markUnauthenticated();
        return;
      }
      message.error(error instanceof Error ? error.message : '永久删除失败');
    } finally {
      setPurgingId(null);
    }
  };

  const requestPermanentDelete = (document: DocumentSummary) => {
    if (purgingId || restoringId) return;
    modal.confirm({
      title: '永久删除这篇文档？',
      content: `“${document.title}”及其历史版本、附件都会被删除，无法恢复。`,
      okText: '永久删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => permanentlyDeleteDocument(document),
    });
  };

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await api.listTrashDocuments({ cursor: nextCursor });
      setExtraItems((current) => [...current, ...page.items]);
      setNextCursorOverride(page.nextCursor);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        markUnauthenticated();
        return;
      }
      message.error(error instanceof Error ? error.message : '加载更多失败');
    } finally {
      setLoadingMore(false);
    }
  };

  const clearFilters = () => {
    setFilter('all');
    setQuery('');
  };

  const originalLocation = (document: DocumentSummary) => {
    if (!document.folderId) return '根目录';
    return folderNames.get(document.folderId) ?? '原分组已删除';
  };

  const renderRows = (documents: DocumentSummary[], earlier: boolean) =>
    documents.map((document) => (
      <article className="swan-trash-document" key={document.id}>
        <span className="swan-trash-document-icon" aria-hidden="true">
          <FileText size={18} strokeWidth={1.7} />
        </span>
        <div className="swan-trash-document-copy">
          <h3>{document.title}</h3>
          <p>{document.excerpt || '空白文档'}</p>
          <div className="swan-trash-document-meta">
            <span>删除于 {deletedAtLabel(document.deletedAt ?? document.updatedAt)}</span>
            {earlier && (
              <>
                <i aria-hidden="true" />
                <span>原位置：{originalLocation(document)}</span>
              </>
            )}
          </div>
        </div>
        <div className="swan-trash-document-actions">
          <button
            type="button"
            className="swan-trash-restore"
            disabled={restoringId !== null || purgingId !== null}
            onClick={() => void restoreDocument(document)}
          >
            <RotateCcw aria-hidden="true" size={14} strokeWidth={1.8} />
            {restoringId === document.id ? '恢复中' : '恢复'}
          </button>
          <Dropdown
            placement="bottomRight"
            trigger={['click']}
            menu={{
              items: [
                {
                  key: 'delete',
                  danger: true,
                  label: '永久删除',
                  onClick: () => requestPermanentDelete(document),
                },
              ],
            }}
          >
            <button
              type="button"
              className="swan-trash-more"
              aria-label={`更多操作 ${document.title}`}
              disabled={restoringId !== null || purgingId !== null}
            >
              <MoreHorizontal aria-hidden="true" size={17} strokeWidth={1.8} />
            </button>
          </Dropdown>
        </div>
      </article>
    ));

  const documentUsage = usage ? usage.documents.active + usage.documents.trash : totalCount;
  const documentLimit = usage?.documents.limit ?? USER_DOCUMENT_LIMIT;
  const documentPercent = Math.min(100, Math.round((documentUsage / documentLimit) * 100));

  return (
    <div className="swan-trash-page">
      <TrashHeader user={user} />

      <main className="swan-trash-main">
        <div className="swan-trash-shell">
          <header className="swan-trash-title-row">
            <div>
              <span className="swan-trash-eyebrow">工作区 · 已删除文档</span>
              <h1>回收站</h1>
              <p>恢复误删的文档，或永久清理不再需要的内容。</p>
            </div>
            <label className="swan-trash-search">
              <Search aria-hidden="true" size={15} strokeWidth={1.8} />
              <span className="swan-sr-only">搜索回收站</span>
              <input
                type="search"
                value={query}
                placeholder="搜索回收站"
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
              {query && (
                <button type="button" aria-label="清空搜索" onClick={() => setQuery('')}>
                  <X aria-hidden="true" size={14} strokeWidth={1.8} />
                </button>
              )}
            </label>
          </header>

          {loaderData.error && (
            <Alert
              className="swan-trash-alert"
              type="error"
              showIcon
              title={loaderData.error}
              action={
                <button type="button" onClick={() => window.location.reload()}>
                  重新加载
                </button>
              }
            />
          )}

          <section className="swan-trash-stats" aria-label="回收站概览">
            <div className="swan-trash-stat is-rose">
              <span className="swan-trash-stat-icon">
                <Trash2 aria-hidden="true" size={19} strokeWidth={1.7} />
              </span>
              <span>
                <strong>{totalCount} 篇文档</strong>
                <small>当前在回收站中</small>
              </span>
            </div>
            <div className="swan-trash-stat is-blue">
              <span className="swan-trash-stat-icon">
                <Clock3 aria-hidden="true" size={19} strokeWidth={1.7} />
              </span>
              <span>
                <strong>{todayCount} 篇</strong>
                <small>今天删除，建议优先确认</small>
              </span>
            </div>
            <div className="swan-trash-stat is-teal">
              <span className="swan-trash-stat-icon">
                <Clock3 aria-hidden="true" size={19} strokeWidth={1.7} />
              </span>
              <span>
                <strong>{earlierCount} 篇</strong>
                <small>更早删除，建议定期清理</small>
              </span>
            </div>
          </section>

          <div className="swan-trash-layout">
            <section className="swan-trash-list-card" aria-label="已删除文档">
              <div className="swan-trash-list-toolbar">
                <div className="swan-trash-filters" role="group" aria-label="按删除时间筛选">
                  {(Object.keys(filterLabels) as TrashFilter[]).map((value) => (
                    <button
                      type="button"
                      className={filter === value ? 'is-active' : undefined}
                      aria-pressed={filter === value}
                      key={value}
                      onClick={() => setFilter(value)}
                    >
                      {filterLabels[value]}
                      <b>{counts[value]}</b>
                    </button>
                  ))}
                </div>
                <span className="swan-trash-order">
                  <Clock3 aria-hidden="true" size={13} strokeWidth={1.8} />
                  最近删除
                </span>
              </div>

              {visibleItems.length === 0 ? (
                <div className="swan-trash-empty">
                  <span>
                    <Trash2 aria-hidden="true" size={24} strokeWidth={1.6} />
                  </span>
                  <strong>
                    {items.length === 0
                      ? '回收站是空的'
                      : normalizedQuery || filter !== 'all'
                        ? '没有符合条件的文档'
                        : '没有可显示的文档'}
                  </strong>
                  <p>
                    {items.length === 0
                      ? '删除的文档会出现在这里，恢复后会回到原来的位置。'
                      : '调整筛选条件或清空搜索后重试。'}
                  </p>
                  {items.length === 0 ? (
                    <Link to="/docs">返回全部文档</Link>
                  ) : (
                    <button type="button" onClick={clearFilters}>
                      清除筛选
                    </button>
                  )}
                </div>
              ) : (
                <div className="swan-trash-document-list">
                  {visibleToday.length > 0 && (
                    <section className="swan-trash-day-group" aria-labelledby="trash-today">
                      <h2 id="trash-today">今天</h2>
                      {renderRows(visibleToday, false)}
                    </section>
                  )}
                  {visibleEarlier.length > 0 && (
                    <section className="swan-trash-day-group" aria-labelledby="trash-earlier">
                      <h2 id="trash-earlier">更早</h2>
                      {renderRows(visibleEarlier, true)}
                    </section>
                  )}
                  {nextCursor && (
                    <button
                      type="button"
                      className="swan-trash-load-more"
                      disabled={loadingMore}
                      onClick={() => void loadMore()}
                    >
                      {loadingMore ? '正在加载…' : '加载更多'}
                    </button>
                  )}
                </div>
              )}
            </section>

            <aside className="swan-trash-aside">
              <section className="swan-trash-side-card">
                <h2>
                  <Info className="swan-icon-tone-blue" aria-hidden="true" size={16} />
                  恢复说明
                </h2>
                <div className="swan-trash-side-tip">
                  <span>
                    <RotateCcw aria-hidden="true" size={15} strokeWidth={1.8} />
                  </span>
                  <div>
                    <strong>恢复原位置</strong>
                    <p>文档会回到删除前所在的分组；原分组不存在时进入根目录。</p>
                  </div>
                </div>
                <div className="swan-trash-side-tip">
                  <span>
                    <Trash2 aria-hidden="true" size={15} strokeWidth={1.8} />
                  </span>
                  <div>
                    <strong>永久删除不可撤销</strong>
                    <p>文档、历史版本和关联附件都会被清理。</p>
                  </div>
                </div>
                <div className="swan-trash-side-tip">
                  <span>
                    <Folder aria-hidden="true" size={15} strokeWidth={1.8} />
                  </span>
                  <div>
                    <strong>仍占用文档配额</strong>
                    <p>只有永久删除后，才会释放对应的文档数量。</p>
                  </div>
                </div>
              </section>

              <section className="swan-trash-side-card">
                <h2>
                  <FileText className="swan-icon-tone-teal" aria-hidden="true" size={16} />
                  文档配额
                </h2>
                <p>当前账号共有 {totalCount} 篇文档在回收站中。</p>
                <div className="swan-trash-quota">
                  <div>
                    <span>已使用</span>
                    <strong>
                      {documentUsage} / {documentLimit}
                    </strong>
                  </div>
                  <div className="swan-trash-quota-track" aria-hidden="true">
                    <span style={{ width: `${documentPercent}%` }} />
                  </div>
                </div>
              </section>
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
}
