import type { LoaderFunction } from 'react-router';

import { getWorkspaceSessionUserId } from '../../auth/workspace-session';
import {
  emptyDocsRouteData,
  loadDocsRouteData,
  primeDocsRouteCache,
  type DocsRouteData,
} from '../../docs-loader';
import { parseFolderScope, parsePublicId } from '../../workspace/document-utils';
import { useWorkspaceStore, workspaceRuntime } from '../../workspace/store';
import { parseDocumentView } from '../../workspace-utils';

type HydratingLoader = LoaderFunction & { hydrate?: boolean };

function workspaceSnapshot(request: Request): DocsRouteData | null {
  if (typeof window === 'undefined') return null;

  const url = new URL(request.url);
  const view = parseDocumentView(url.searchParams.get('view'));
  const folderScope = parseFolderScope(url.searchParams.get('folder'));
  const searchQuery = url.searchParams.get('q')?.trim() ?? '';
  const activeId =
    view === 'trash' ? null : parsePublicId(url.pathname.match(/^\/docs\/([^/]+)\/?$/)?.[1]);
  const state = useWorkspaceStore.getState();
  const route = workspaceRuntime.route;
  const currentUserId = getWorkspaceSessionUserId();

  if (
    currentUserId === null ||
    workspaceRuntime.userId !== currentUserId ||
    state.listLoading ||
    state.loadError ||
    route.view !== view ||
    route.folderScope !== folderScope ||
    route.searchQuery !== searchQuery ||
    activeId !== state.activeId
  ) {
    return null;
  }

  const document =
    activeId === state.activeDocument?.id
      ? state.activeDocument
      : activeId === state.hydratedDocument?.id
        ? state.hydratedDocument.data
        : null;

  return {
    activeId,
    document,
    documentChildren: state.documentChildren,
    documents: state.documents,
    error: null,
    folders: state.folders,
    nextCursor: state.nextCursor,
    reuseStore: true,
    unauthorized: false,
    user: null,
    view,
  };
}

export const loader: HydratingLoader = async ({ request }) => {
  if (typeof window === 'undefined') return emptyDocsRouteData(request);

  const snapshot = workspaceSnapshot(request);
  if (snapshot) {
    primeDocsRouteCache(request, snapshot);
    return snapshot;
  }

  void loadDocsRouteData(request, { cache: true }).catch((error: unknown) => {
    console.error('[docs] workspace data preload failed', error);
  });
  return emptyDocsRouteData(request);
};
loader.hydrate = true;

export function shouldRevalidate({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
  formMethod,
}: {
  currentUrl: URL;
  nextUrl: URL;
  defaultShouldRevalidate: boolean;
  formMethod?: string;
}) {
  if (formMethod) return defaultShouldRevalidate;
  const currentPath = currentUrl.pathname.replace(/^\/docs\/[^/]+\/?$/, '/docs');
  const nextPath = nextUrl.pathname.replace(/^\/docs\/[^/]+\/?$/, '/docs');
  if (currentPath === nextPath && currentUrl.search === nextUrl.search) return false;
  return defaultShouldRevalidate;
}
