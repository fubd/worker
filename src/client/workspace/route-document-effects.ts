import { useEffect } from 'react';
import type { NavigateFunction } from 'react-router';

import type { PublicId } from '@/shared/ids';
import type { DocumentSummary } from '@/shared/types';
import type { DocsRouteData } from '../docs-loader';
import { errorMessage, isUnauthorized } from '../errors';
import type { DocumentView } from '../workspace-utils';
import { docsRoute } from './document-utils';
import { useWorkspaceStore, workspaceRuntime } from './store';
import type { PendingContent } from './store/types';

interface WorkspaceDocumentEffectsOptions {
  authUnavailable: boolean;
  documents: DocumentSummary[];
  editor: ReturnType<typeof useWorkspaceStore.getState>['editor'];
  focusedCommentId: PublicId | null;
  hydratedDocumentId: PublicId | null;
  listIdentity: string;
  listLoading: boolean;
  loaderData: DocsRouteData | undefined;
  navigate: NavigateFunction;
  pendingContent: PendingContent | null;
  searchParams: URLSearchParams;
  searchQuery: string;
  storeActiveId: PublicId | null;
  urlActiveId: PublicId | null;
  view: DocumentView;
}

export function useWorkspaceDocumentEffects({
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
}: WorkspaceDocumentEffectsOptions): void {
  useEffect(() => {
    const store = useWorkspaceStore;
    const state = store.getState();
    if (
      state.documentInfoOpen ||
      state.historyOpen ||
      state.attachmentsOpen ||
      state.membersOpen ||
      state.folderMembersOpen !== null ||
      state.presentationOpen
    ) {
      store.setState({
        documentInfoOpen: false,
        historyOpen: false,
        attachmentsOpen: false,
        membersOpen: false,
        folderMembersOpen: null,
        presentationOpen: false,
      });
    }
    if (state.createdDocumentId !== null && state.createdDocumentId !== state.activeId) {
      store.setState({ createdDocumentId: null });
    }

    if (authUnavailable || view === 'trash' || state.activeId === null) {
      state.leaveActiveDocument(authUnavailable);
      return;
    }
    if (state.loadError !== null) store.setState({ loadError: null });
  }, [storeActiveId, authUnavailable, view, editor]);

  useEffect(() => {
    if (!storeActiveId || view === 'trash') return;
    const store = useWorkspaceStore;
    if (store.getState().selectingDocument) return;
    if (listLoading) return;

    const state = store.getState();
    const hydrated = state.hydratedDocument;
    if (hydrated?.id === storeActiveId) {
      if (hydrated.data !== state.activeDocument) state.applyDocument(hydrated.data);
      return;
    }

    let cancelled = false;
    void store
      .getState()
      .loadActiveDocument(storeActiveId)
      .catch((error: unknown) => {
        if (cancelled) return;
        if (isUnauthorized(error)) {
          workspaceRuntime.markUnauthenticated();
          return;
        }
        store.setState({ loadError: errorMessage(error, '文档加载失败') });
      });
    return () => {
      cancelled = true;
    };
  }, [storeActiveId, listIdentity, loaderData, view, listLoading, hydratedDocumentId]);

  useEffect(() => {
    if (!storeActiveId) return;
    if (!focusedCommentId) {
      if (useWorkspaceStore.getState().commentsFocusId) {
        useWorkspaceStore.setState({ commentsFocusId: null });
      }
      return;
    }
    useWorkspaceStore.setState({
      commentsOpen: true,
      commentsFocusId: focusedCommentId,
    });
  }, [focusedCommentId, storeActiveId]);

  // 服务端返回首篇文档时直接使用它，只同步地址栏，不重复请求正文。
  useEffect(() => {
    if (view === 'trash' || listLoading) return;
    const store = useWorkspaceStore;
    if (store.getState().selectingDocument) return;
    const nextActiveId = store.getState().activeId ?? store.getState().documents[0]?.id ?? null;
    if (!nextActiveId || nextActiveId === urlActiveId) return;
    const next = new URLSearchParams(searchParams);
    next.delete('id');
    navigate(docsRoute(nextActiveId, next), { replace: true });
  }, [
    storeActiveId,
    urlActiveId,
    navigate,
    searchParams,
    searchQuery,
    view,
    documents,
    listLoading,
  ]);

  useEffect(() => {
    if (!editor || !pendingContent) return;
    if (!editor.storage?.collaboration) {
      editor.commands.setContent(pendingContent.content, { emitUpdate: false });
    }
    const store = useWorkspaceStore;
    if (store.getState().pendingContent === pendingContent) {
      store.setState({ pendingContent: null });
    }
    workspaceRuntime.childrenActivity.set(pendingContent.docId, Date.now());
  }, [editor, pendingContent]);

  useEffect(() => {
    if (workspaceRuntime.searchTimer !== null) return;
    const state = useWorkspaceStore.getState();
    if (state.searchDraft.trim() !== searchQuery) {
      useWorkspaceStore.setState({ searchDraft: searchQuery });
    }
  }, [searchQuery]);
}
