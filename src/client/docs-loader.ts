import { isPublicId, type PublicId } from '@/shared/ids';
import type { AuthUser, DocumentRecord, DocumentSummary, FolderSummary } from '@/shared/types';
import { api, ApiError } from './api/client';
import { errorMessage } from './errors';
import {
  parseDocumentView,
  parseFolderScope,
  type DocumentView,
  type FolderScope,
} from './workspace-utils';

const ROUTE_CACHE_TTL_MS = 30_000;
const ROUTE_CACHE_LIMIT = 12;
const routeCache = new Map<string, { data: DocsRouteData; cachedAt: number }>();
const routeCacheLoads = new Map<string, Promise<DocsRouteData>>();
// 已返回的读取不随缓存失效撤销，但不能再被旧组件提交到当前页面。
let routeDataGeneration = 0;

export interface DocsRouteData {
  activeId: PublicId | null;
  document: DocumentRecord | null;
  documentChildren: Record<PublicId, DocumentSummary[]>;
  documents: DocumentSummary[];
  error: string | null;
  folders: FolderSummary[];
  initialPlaceholder?: boolean;
  nextCursor: string | null;
  unauthorized: boolean;
  user: AuthUser | null;
  view: DocumentView;
}

export interface DocsRouteQuery {
  activeId: PublicId | null;
  folderScope: FolderScope;
  offset?: number;
  searchQuery: string;
  view: DocumentView;
}

function parseActiveId(pathname: string, view: DocumentView): PublicId | null {
  if (view === 'trash') return null;
  const match = pathname.match(/^\/docs\/([^/]+)\/?$/);
  return match && isPublicId(match[1]) ? match[1] : null;
}

function routeCacheKey(query: DocsRouteQuery): string {
  return [query.view, query.folderScope, query.searchQuery].join(':');
}

function docsRouteQueryFromRequest(request: Request): DocsRouteQuery {
  const url = new URL(request.url);
  const view = parseDocumentView(url.searchParams.get('view'));
  const offsetValue = url.searchParams.get('offset');
  const offset = offsetValue ? Math.max(Number(offsetValue) || 0, 0) : undefined;
  return {
    activeId: parseActiveId(url.pathname, view),
    folderScope: parseFolderScope(url.searchParams.get('folder')),
    offset,
    searchQuery: url.searchParams.get('q')?.trim() ?? '',
    view,
  };
}

function forQuery(data: DocsRouteData, query: DocsRouteQuery): DocsRouteData {
  const requestedDocument = data.document?.id === query.activeId ? data.document : null;
  const firstDocument =
    query.activeId === null && data.document?.id === data.documents[0]?.id ? data.document : null;
  return {
    ...data,
    activeId: query.activeId,
    document: requestedDocument ?? firstDocument,
    view: query.view,
  };
}

function cacheDocsRouteData(query: DocsRouteQuery, data: DocsRouteData): void {
  if (data.initialPlaceholder || data.unauthorized || data.error) return;
  if (data.user && activeUserId() !== null && data.user.id !== activeUserId()) return;
  const key = routeCacheKey(query);
  routeCache.delete(key);
  routeCache.set(key, { data, cachedAt: Date.now() });
  while (routeCache.size > ROUTE_CACHE_LIMIT) {
    const oldestKey = routeCache.keys().next().value;
    if (oldestKey === undefined) break;
    routeCache.delete(oldestKey);
  }
}

function readDocsRouteCache(query: DocsRouteQuery): DocsRouteData | null {
  const key = routeCacheKey(query);
  const entry = routeCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > ROUTE_CACHE_TTL_MS) {
    routeCache.delete(key);
    return null;
  }
  routeCache.delete(key);
  routeCache.set(key, entry);
  return forQuery(entry.data, query);
}

function activeUserId(): number | null {
  return typeof window === 'undefined' ? null : (window.__swanActiveUserId ?? null);
}

function docsRouteDataCurrent(data: DocsRouteData): boolean {
  const active = activeUserId();
  // 首次路由 loader 可能在会话用户写入 window 标记之前完成，此时不能把合法响应当作旧用户数据丢弃。
  return !data.user || active === null || data.user.id === active;
}

export function invalidateDocsRouteCache(view?: DocumentView): void {
  routeDataGeneration += 1;
  if (!view) {
    routeCache.clear();
  } else {
    for (const [key, entry] of routeCache) {
      if (entry.data.view === view) routeCache.delete(key);
    }
  }
  // 进行中的旧请求不能把过期列表写回缓存（例如删除后恰好有 loader 在飞行中）。
  routeCacheLoads.clear();
}

export function emptyDocsRouteData(request: Request): DocsRouteData {
  const query = docsRouteQueryFromRequest(request);
  return {
    activeId: query.activeId,
    document: null,
    documentChildren: {},
    documents: [],
    error: null,
    folders: [],
    initialPlaceholder: true,
    nextCursor: null,
    unauthorized: false,
    user: null,
    view: query.view,
  };
}

export function readCachedDocsRouteData(request: Request): DocsRouteData | null {
  return readDocsRouteCache(docsRouteQueryFromRequest(request));
}

export function readDocsRouteGeneration(): number {
  return routeDataGeneration;
}

export async function loadDocsRouteData(
  request: Request,
  signal?: AbortSignal,
): Promise<DocsRouteData> {
  const query = docsRouteQueryFromRequest(request);
  const cacheKey = routeCacheKey(query);
  const cached = readDocsRouteCache(query);
  if (cached && docsRouteDataCurrent(cached)) return cached;
  if (cached) invalidateDocsRouteCache();
  const generation = routeDataGeneration;
  const pending = routeCacheLoads.get(cacheKey);
  if (pending) {
    const data = await pending;
    if (generation !== routeDataGeneration && docsRouteDataCurrent(data)) {
      return loadDocsRouteData(request, signal);
    }
    return forQuery(data, query);
  }

  const load = fetchDocsRouteData(query, signal, generation);
  routeCacheLoads.set(cacheKey, load);
  try {
    const data = await load;
    if (generation === routeDataGeneration) cacheDocsRouteData(query, data);
    else if (docsRouteDataCurrent(data)) return loadDocsRouteData(request, signal);
    return data;
  } finally {
    if (routeCacheLoads.get(cacheKey) === load) routeCacheLoads.delete(cacheKey);
  }
}

export function prefetchDocsRouteData(href: string): void {
  if (typeof window === 'undefined') return;
  const request = new Request(new URL(href, window.location.origin));
  void loadDocsRouteData(request).catch((error: unknown) => {
    console.error('[docs] workspace data prefetch failed', error);
  });
}

export async function fetchDocsRouteData(
  query: DocsRouteQuery,
  signal?: AbortSignal,
  generation = routeDataGeneration,
): Promise<DocsRouteData> {
  const { activeId, folderScope, offset, searchQuery, view: routeView } = query;
  const folderId =
    folderScope === 'all' ? undefined : folderScope === 'unfiled' ? null : folderScope;

  try {
    if (routeView === 'shared') {
      const [documents, sharedFolders, session] = await Promise.all([
        api.listSharedDocuments({
          offset,
          query: searchQuery,
          signal,
        }),
        api.listSharedFolders({ signal }),
        api.getSession(),
      ]);
      const activeDocument = activeId ? await api.getDocument(activeId, { signal }) : null;
      const data: DocsRouteData = {
        activeId,
        document: activeDocument,
        documentChildren: {},
        documents: documents.items,
        error: null,
        folders: sharedFolders.items,
        nextCursor: documents.nextOffset === null ? null : String(documents.nextOffset),
        unauthorized: false,
        user: session.user,
        view: routeView,
      };
      return data;
    }

    const response = await api.getWorkspace({
      activeId: activeId ?? undefined,
      folderId: routeView === 'documents' ? folderId : undefined,
      query: searchQuery,
      favoriteOnly: routeView === 'favorites',
      recentOnly: routeView === 'recent',
      signal,
      sort: routeView === 'recent' ? 'activity' : 'manual',
      trash: routeView === 'trash',
    });
    const data: DocsRouteData = {
      activeId,
      document: response.activeDocument,
      documentChildren: response.documentChildren,
      documents: response.documents.items,
      error: null,
      folders: response.folders,
      nextCursor: response.documents.nextCursor,
      unauthorized: false,
      user: response.user,
      view: routeView,
    };
    if (generation !== routeDataGeneration && docsRouteDataCurrent(data)) {
      return fetchDocsRouteData(query, signal, generation);
    }
    return data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return {
        activeId,
        document: null,
        documentChildren: {},
        documents: [],
        error: null,
        folders: [],
        nextCursor: null,
        unauthorized: true,
        user: null,
        view: routeView,
      };
    }

    return {
      activeId,
      document: null,
      documentChildren: {},
      documents: [],
      error: errorMessage(error, '文档列表加载失败'),
      folders: [],
      nextCursor: null,
      unauthorized: false,
      user: null,
      view: routeView,
    };
  }
}
