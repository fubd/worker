import { isPublicId, type PublicId } from '@/shared/ids';
import type { AuthUser, DocumentRecord, DocumentSummary, FolderSummary } from '@/shared/types';
import { api, ApiError } from './api/client';
import { errorMessage } from './errors';
import { parseDocumentView, type DocumentView, type FolderScope } from './workspace-utils';

const ROUTE_CACHE_TTL_MS = 30_000;
const ROUTE_CACHE_LIMIT = 12;
const routeCache = new Map<string, { data: DocsRouteData; cachedAt: number }>();
const routeCacheLoads = new Map<string, Promise<DocsRouteData>>();

export interface DocsRouteData {
  activeId: PublicId | null;
  document: DocumentRecord | null;
  documentChildren: Record<PublicId, DocumentSummary[]>;
  documents: DocumentSummary[];
  error: string | null;
  folders: FolderSummary[];
  initialPlaceholder?: boolean;
  nextCursor: string | null;
  reuseStore?: boolean;
  unauthorized: boolean;
  user: AuthUser | null;
  view: DocumentView;
}

function parseFolderScope(value: string | null): FolderScope {
  if (value === 'unfiled') return 'unfiled';
  return isPublicId(value) ? value : 'all';
}

function parseActiveId(pathname: string, view: DocumentView): PublicId | null {
  if (view === 'trash') return null;
  const match = pathname.match(/^\/docs\/([^/]+)\/?$/);
  return match && isPublicId(match[1]) ? match[1] : null;
}

function routeCacheKey(request: Request): string {
  const url = new URL(request.url);
  return [
    parseDocumentView(url.searchParams.get('view')),
    parseFolderScope(url.searchParams.get('folder')),
    url.searchParams.get('q')?.trim() ?? '',
  ].join(':');
}

function forRequest(data: DocsRouteData, request: Request): DocsRouteData {
  const url = new URL(request.url);
  const view = parseDocumentView(url.searchParams.get('view'));
  const activeId = parseActiveId(url.pathname, view);
  const requestedDocument = data.document?.id === activeId ? data.document : null;
  const firstDocument =
    activeId === null && data.document?.id === data.documents[0]?.id ? data.document : null;
  return {
    ...data,
    activeId,
    document: requestedDocument ?? firstDocument,
    reuseStore: false,
    view,
  };
}

export function primeDocsRouteCache(request: Request, data: DocsRouteData): void {
  if (data.initialPlaceholder || data.unauthorized || data.error) return;
  const key = routeCacheKey(request);
  routeCache.delete(key);
  routeCache.set(key, { data: { ...data, reuseStore: false }, cachedAt: Date.now() });
  while (routeCache.size > ROUTE_CACHE_LIMIT) {
    const oldestKey = routeCache.keys().next().value;
    if (oldestKey === undefined) break;
    routeCache.delete(oldestKey);
  }
}

function readDocsRouteCache(request: Request): DocsRouteData | null {
  const key = routeCacheKey(request);
  const entry = routeCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > ROUTE_CACHE_TTL_MS) {
    routeCache.delete(key);
    return null;
  }
  routeCache.delete(key);
  routeCache.set(key, entry);
  return forRequest(entry.data, request);
}

export function invalidateDocsRouteCache(view?: DocumentView): void {
  if (!view) {
    routeCache.clear();
    return;
  }
  for (const [key, entry] of routeCache) {
    if (entry.data.view === view) routeCache.delete(key);
  }
}

export function emptyDocsRouteData(request: Request): DocsRouteData {
  const url = new URL(request.url);
  const view = parseDocumentView(url.searchParams.get('view'));
  return {
    activeId: parseActiveId(url.pathname, view),
    document: null,
    documentChildren: {},
    documents: [],
    error: null,
    folders: [],
    initialPlaceholder: true,
    nextCursor: null,
    unauthorized: false,
    user: null,
    view,
  };
}

export async function loadDocsRouteData(
  request: Request,
  options: { cache?: boolean; signal?: AbortSignal } = {},
): Promise<DocsRouteData> {
  const cacheKey = routeCacheKey(request);
  if (options.cache) {
    const cached = readDocsRouteCache(request);
    if (cached) return cached;
    const pending = routeCacheLoads.get(cacheKey);
    if (pending) return pending.then((data) => forRequest(data, request));
  }

  const load = loadDocsRouteDataFromNetwork(request, options.signal);
  if (!options.cache) return load;

  routeCacheLoads.set(cacheKey, load);
  try {
    return await load;
  } finally {
    if (routeCacheLoads.get(cacheKey) === load) routeCacheLoads.delete(cacheKey);
  }
}

async function loadDocsRouteDataFromNetwork(
  request: Request,
  signal?: AbortSignal,
): Promise<DocsRouteData> {
  const url = new URL(request.url);
  const routeView = parseDocumentView(url.searchParams.get('view'));
  const folderScope = parseFolderScope(url.searchParams.get('folder'));
  const searchQuery = url.searchParams.get('q')?.trim() ?? '';
  const activeId = parseActiveId(url.pathname, routeView);
  const folderId =
    folderScope === 'all' ? undefined : folderScope === 'unfiled' ? null : folderScope;

  try {
    if (routeView === 'shared') {
      const offsetValue = url.searchParams.get('offset');
      const offset = offsetValue ? Math.max(Number(offsetValue) || 0, 0) : undefined;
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
      primeDocsRouteCache(request, data);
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
    primeDocsRouteCache(request, data);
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
