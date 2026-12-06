import { App } from 'antd';
import { useLoaderData, useNavigate, useParams, useSearchParams } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import type { DocsRouteData } from '../docs-loader';
import { parseDocumentView, type DocumentView } from '../workspace-utils';
import { parseFolderScope, parsePublicId } from './document-utils';
import { useWorkspaceLoaderEffects } from './route-data-effects';
import { useWorkspaceDocumentEffects } from './route-document-effects';
import { useWorkspaceStore, workspaceRuntime } from './store';
import { useWorkspaceShortcut } from './useWorkspaceShortcut';

export function useWorkspaceRoute() {
  const feedback = App.useApp();
  const { status, user, refresh, hydrateUser, markUnauthenticated } = useAuth();
  const loaderData = useLoaderData() as DocsRouteData | undefined;
  const { documentId } = useParams<{ documentId?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const view: DocumentView = parseDocumentView(searchParams.get('view'));
  const urlActiveId = view !== 'trash' ? parsePublicId(documentId) : null;
  const focusedCommentId = parsePublicId(searchParams.get('comment'));
  const folderScope = parseFolderScope(searchParams.get('folder'));
  const searchQuery = searchParams.get('q')?.trim() ?? '';
  const authUnavailable = status === 'unauthenticated';
  const listIdentity = `${view}:${folderScope}:${searchQuery}`;

  workspaceRuntime.route = {
    view,
    folderScope,
    searchQuery,
    searchParams,
    loaderData,
    navigate,
  };
  workspaceRuntime.userId = user?.id ?? null;
  workspaceRuntime.currentUser = user ?? loaderData?.user ?? null;
  workspaceRuntime.feedback = feedback;
  workspaceRuntime.markUnauthenticated = markUnauthenticated;

  useWorkspaceLoaderEffects({
    hydrateUser,
    loaderData,
    markUnauthenticated,
    refresh,
    status,
    urlActiveId,
  });

  const storeActiveId = useWorkspaceStore((state) => state.activeId);
  const editor = useWorkspaceStore((state) => state.editor);
  const pendingContent = useWorkspaceStore((state) => state.pendingContent);
  const documents = useWorkspaceStore((state) => state.documents);
  const listLoading = useWorkspaceStore((state) => state.listLoading);
  const hydratedDocumentId = useWorkspaceStore((state) => state.hydratedDocument?.id ?? null);

  useWorkspaceDocumentEffects({
    authUnavailable,
    documents,
    editor,
    focusedCommentId,
    hydratedDocumentId,
    listIdentity,
    listLoading,
    loaderData,
    navigate,
    pendingContent,
    searchParams,
    searchQuery,
    storeActiveId,
    urlActiveId,
    view,
  });
  useWorkspaceShortcut();

  return {
    view,
    folderScope,
    searchQuery,
    searchParams,
    authUnavailable,
    routeUser: loaderData?.user ?? null,
  };
}
