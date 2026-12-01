import { isPublicId, type PublicId } from '@/shared/ids';
import type { AuthUser, DocumentRecord, DocumentSummary, FolderSummary } from '@/shared/types';
import { api, ApiError } from './api/client';
import { parseDocumentView, type DocumentView, type FolderScope } from './workspace-utils';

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

export async function loadDocsRouteData(request: Request): Promise<DocsRouteData> {
  const url = new URL(request.url);
  const routeView = parseDocumentView(url.searchParams.get('view'));
  const folderScope = parseFolderScope(url.searchParams.get('folder'));
  const searchQuery = url.searchParams.get('q')?.trim() ?? '';
  const activeId = parseActiveId(url.pathname, routeView);
  const folderId =
    folderScope === 'all' ? undefined : folderScope === 'unfiled' ? null : folderScope;

  try {
    const response = await api.getWorkspace({
      activeId: activeId ?? undefined,
      folderId: routeView === 'documents' ? folderId : undefined,
      query: searchQuery,
      favoriteOnly: routeView === 'favorites',
      recentOnly: routeView === 'recent',
      sort: routeView === 'recent' ? 'activity' : 'edited',
      trash: routeView === 'trash',
    });
    return {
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
      error: error instanceof Error ? error.message : '工作区加载失败',
      folders: [],
      nextCursor: null,
      unauthorized: false,
      user: null,
      view: routeView,
    };
  }
}
