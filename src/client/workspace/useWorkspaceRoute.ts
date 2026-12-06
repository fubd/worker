import { useEffect, useState } from 'react';
import { App } from 'antd';
import { useLoaderData, useNavigate, useParams, useSearchParams } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { loadDocsRouteData, type DocsRouteData } from '../docs-loader';
import { parseDocumentView, type DocumentView } from '../workspace-utils';
import {
  docsRoute,
  errorMessage,
  isUnauthorized,
  parseFolderScope,
  parsePublicId,
} from './document-utils';
import { resetWorkspace, useWorkspaceStore, workspaceRuntime } from './store';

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

  useEffect(() => {
    if (loaderData?.user) {
      hydrateUser(loaderData.user);
      return;
    }
    if (loaderData?.unauthorized) {
      markUnauthenticated();
      return;
    }
    if (loaderData?.error && status === 'loading') void refresh();
  }, [hydrateUser, loaderData, markUnauthenticated, refresh, status]);

  const initialLoaderData = loaderData?.initialPlaceholder ? undefined : loaderData;
  useState(() => {
    if (typeof window === 'undefined') return;
    if (initialLoaderData?.reuseStore) return;
    resetWorkspace(initialLoaderData, urlActiveId);
  });

  const storeActiveId = useWorkspaceStore((state) => state.activeId);
  const editor = useWorkspaceStore((state) => state.editor);
  const pendingContent = useWorkspaceStore((state) => state.pendingContent);
  const documents = useWorkspaceStore((state) => state.documents);
  const listLoading = useWorkspaceStore((state) => state.listLoading);
  const hydratedDocumentId = useWorkspaceStore((state) => state.hydratedDocument?.id ?? null);

  // 地址栏是当前文档的最终事实：前进 / 后退、外部链接进入时以它为准
  useEffect(() => {
    if (useWorkspaceStore.getState().activeId !== urlActiveId) {
      useWorkspaceStore.setState({ activeId: urlActiveId });
    }
  }, [urlActiveId]);

  // 下面几个 effect 按声明顺序执行：先应用路由数据（其中可能带当前文档），再决定是否单独请求文档
  useEffect(() => {
    if (!loaderData || loaderData.initialPlaceholder) return;
    if (loaderData.unauthorized) return;
    useWorkspaceStore.getState().applyLoaderData(loaderData);
  }, [loaderData]);

  useEffect(() => {
    if (!loaderData?.initialPlaceholder) return;
    let cancelled = false;
    useWorkspaceStore.setState({
      documents: [],
      folders: [],
      nextCursor: null,
      listLoading: true,
      loadError: null,
    });

    void loadDocsRouteData(new Request(window.location.href), { cache: true })
      .then((data) => {
        if (cancelled) return;
        if (data.unauthorized) {
          markUnauthenticated();
          return;
        }
        if (data.user) hydrateUser(data.user);
        if (data.error) void refresh();
        const store = useWorkspaceStore.getState();
        store.applyLoaderData(data);
        if (data.document?.id === store.activeId) store.applyDocument(data.document);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        useWorkspaceStore.setState({
          listLoading: false,
          loadError: errorMessage(error, '文档列表加载失败'),
        });
        void refresh();
      });

    return () => {
      cancelled = true;
    };
  }, [hydrateUser, loaderData, markUnauthenticated, refresh]);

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

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        useWorkspaceStore.setState({ commandPaletteOpen: true });
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  return {
    view,
    folderScope,
    searchQuery,
    searchParams,
    authUnavailable,
    routeUser: loaderData?.user ?? null,
  };
}
