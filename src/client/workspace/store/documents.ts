import type { JSONContent } from '@tiptap/react';
import type { StoreContext } from './types';

import { EMPTY_CONTENT, EDITOR_MODE_STORAGE_KEY } from './context';
import { api } from '../../api/client';
import { invalidateDocsRouteCache } from '../../docs-loader';
import { errorMessage, isUnauthorized } from '../../errors';
import { markPerformance } from '../../performance';
import { canEditDocument } from '../../workspace-utils';
import { docsRoute } from '../document-utils';
import { isPublicId, type PublicId } from '@/shared/ids';

import type { AuthUser, DocumentRecord, DocumentSummary } from '@/shared/types';
import type { WorkspaceState } from './types';

const DOCUMENT_PREFETCH_TTL_MS = 10_000;

export function createDocumentsSlice(
  ctx: StoreContext,
): Pick<
  WorkspaceState,
  | 'applyLoaderData'
  | 'leaveActiveDocument'
  | 'applyDocument'
  | 'loadActiveDocument'
  | 'prefetchDocument'
  | 'cancelDocumentPrefetch'
  | 'selectDocument'
  | 'loadDocumentChildren'
  | 'loadMoreDocuments'
  | 'toggleDocumentExpanded'
> {
  const { set, get, runtime } = ctx;
  const {
    feedback,
    listIdentity,
    hasUnsavedChanges,
    clearSaveTimer,
    searchParamsWithoutList,
    patchDocumentSummaries,
    loadDocumentChildren,
  } = ctx.helpers;
  let collaborationIntent = 0;
  let revealIntent = 0;

  const clearPrefetchTimer = () => {
    if (runtime.prefetchTimer === null) return;
    clearTimeout(runtime.prefetchTimer);
    runtime.prefetchTimer = null;
  };

  const cancelPrefetchedDocument = () => {
    clearPrefetchTimer();
    const prefetched = runtime.prefetchedDocument;
    runtime.prefetchedDocument = null;
    prefetched?.controller.abort();
  };

  const takePrefetchedDocument = (id: PublicId, identity: string) => {
    const prefetched = runtime.prefetchedDocument;
    if (
      !prefetched ||
      prefetched.id !== id ||
      prefetched.listIdentity !== identity ||
      prefetched.expiresAt <= Date.now()
    ) {
      if (prefetched?.expiresAt !== undefined && prefetched.expiresAt <= Date.now()) {
        cancelPrefetchedDocument();
      }
      return null;
    }
    clearPrefetchTimer();
    runtime.prefetchedDocument = null;
    return prefetched;
  };

  const documentSummary = (id: string): DocumentSummary | null => {
    const state = get();
    if (state.activeDocument?.id === id) return state.activeDocument;
    if (state.hydratedDocument?.id === id) return state.hydratedDocument.data;
    const listed = state.documents.find((document) => document.id === id);
    if (listed) return listed;
    for (const items of Object.values(state.documentChildren)) {
      const child = items.find((document) => document.id === id);
      if (child) return child;
    }
    return null;
  };

  const prepareDocumentCollaboration = (
    id: PublicId,
    accessRole: DocumentSummary['accessRole'],
  ) => {
    const intent = ++collaborationIntent;
    const enabled = canEditDocument(accessRole);
    const currentUser: AuthUser | null = runtime.currentUser;
    // 阶段二：store 只在状态查询判断有协作者/在线后才连接，避免单人文档在打开时
    // 就签发 ticket 并建立 WebSocket；真正的协作连接由 useCollaboration 统一管理。
    if (!enabled || !currentUser) {
      void import('../../collaboration/session')
        .then(({ cancelCollaborationSession }) => {
          if (intent === collaborationIntent) cancelCollaborationSession(id);
        })
        .catch(() => {});
      return;
    }
    void import('../../collaboration/session')
      .then(async ({ ensureCollaborationHost }) => {
        await ensureCollaborationHost();
      })
      .catch(() => {
        // 协作模块加载失败时保留 REST 文档，不影响阅读和普通保存。
      });
  };

  const cancelDocumentCollaboration = (id?: PublicId) => {
    const intent = ++collaborationIntent;
    void import('../../collaboration/session')
      .then(({ cancelCollaborationSession }) => {
        if (intent === collaborationIntent) cancelCollaborationSession(id);
      })
      .catch(() => {
        // 页面已经离开，协作模块是否加载完成都不应阻塞其他流程。
      });
  };

  /**
   * 刷新、直达链接或从搜索结果打开嵌套文档时，展开其文档父链并补齐兄弟列表，
   * 让侧栏能真正定位到当前文档；只影响文档树视图，收藏/最近等扁平视图保持原样。
   */
  const revealDocumentAncestors = async (documentId: PublicId): Promise<void> => {
    if (runtime.route.view !== 'documents') return;
    const intent = ++revealIntent;
    const stillActive = () => intent === revealIntent && get().activeId === documentId;
    const chain: PublicId[] = [];
    const visited = new Set<PublicId>();
    let current = documentSummary(documentId) ?? get().activeDocument;
    while (current?.parentId && !visited.has(current.id)) {
      visited.add(current.id);
      const parentId = current.parentId;
      chain.unshift(parentId);
      let parent = documentSummary(parentId);
      if (!parent) {
        try {
          parent = await api.getDocument(parentId);
        } catch {
          return;
        }
      }
      if (!stillActive()) return;
      current = parent;
    }
    for (const ancestorId of chain) {
      if (!stillActive()) return;
      if (get().documentChildren[ancestorId] === undefined) {
        try {
          await loadDocumentChildren(ancestorId);
        } catch {
          return;
        }
      }
      if (!stillActive()) return;
      if (!get().expandedDocumentIds.has(ancestorId)) {
        set((state) => ({
          expandedDocumentIds: new Set(state.expandedDocumentIds).add(ancestorId),
        }));
      }
    }
  };

  return {
    applyLoaderData: (data) => {
      set((state) => {
        // 空数组也必须覆盖旧缓存：否则删除最后一个子文档后，旧的子节点会一直残留。
        const merged = { ...state.documentChildren };
        for (const [parentId, items] of Object.entries(data.documentChildren)) {
          if (isPublicId(parentId)) merged[parentId] = items;
        }
        const nextActiveId = state.activeId ?? data.document?.id ?? null;
        return {
          hydratedDocument: data.document
            ? { id: data.document.id, data: data.document }
            : state.hydratedDocument,
          activeId: nextActiveId,
          folders: data.folders,
          documentChildren: merged,
          documents: data.documents,
          nextCursor: data.nextCursor,
          listLoading: false,
          loadError: data.error,
          selectingDocument: false,
        };
      });
      if (data.document) void revealDocumentAncestors(data.document.id);
    },

    leaveActiveDocument: (clearModes) => {
      clearSaveTimer();
      cancelDocumentCollaboration();
      if (clearModes && typeof window !== 'undefined') {
        window.sessionStorage.removeItem(EDITOR_MODE_STORAGE_KEY);
      }
      runtime.childrenActivity.clear();
      set((state) => ({
        documentModes: clearModes ? {} : state.documentModes,
        requestId: state.requestId + 1,
        activeId: null,
        loadingDocumentId: null,
        selectingDocument: false,
        activeDocument: null,
        editorTitle: '',
        revision: 0,
        savedRevision: 0,
        saveState: 'idle',
        pendingContent: null,
        collaborationStatus: null,
        collaborationStatusDocumentId: null,
        collaborationOnlineCount: 1,
      }));
      const editor = get().editor;
      if (editor && !editor.storage?.collaboration) {
        editor.commands.setContent(EMPTY_CONTENT, { emitUpdate: false });
      }
    },

    applyDocument: (document, requestId) => {
      const state = get();
      if (
        requestId !== undefined &&
        (state.requestId !== requestId || state.activeId !== document.id)
      ) {
        return;
      }
      if (state.activeId !== document.id) return;
      prepareDocumentCollaboration(document.id, document.accessRole);
      const unsaved = state.activeDocument?.id === document.id && hasUnsavedChanges(state);
      if (unsaved && requestId !== undefined) return;
      if (
        requestId === undefined &&
        state.activeDocument?.id === document.id &&
        state.activeDocument.version === document.version
      ) {
        return;
      }

      set({
        hydratedDocument: { id: document.id, data: document },
        activeDocument: document,
        revision: 0,
        savedRevision: 0,
        saveState: !unsaved && requestId === undefined ? 'idle' : state.saveState,
        editorTitle: document.title,
        saveQueued: unsaved ? state.saveQueued : false,
        editorLoading: false,
        pendingContent: unsaved
          ? state.pendingContent
          : { docId: document.id, content: document.content as JSONContent },
        documentChildren: state.documentChildren[document.id]
          ? state.documentChildren
          : { ...state.documentChildren, [document.id]: [] },
      });
      patchDocumentSummaries(document);
      void revealDocumentAncestors(document.id);
    },

    loadActiveDocument: async (id) => {
      markPerformance('workspace.document-select.start', id);
      prepareDocumentCollaboration(id, documentSummary(id)?.accessRole);
      const identity = listIdentity();
      const requestId = get().requestId;
      const running = runtime.loader;
      if (
        running?.documentId === id &&
        running.requestId === requestId &&
        running.listIdentity === identity
      ) {
        return running.promise;
      }

      running?.controller.abort();
      const prefetched = takePrefetchedDocument(id, identity);
      const controller = prefetched?.controller ?? new AbortController();
      set({ loadingDocumentId: id });
      const documentRequest =
        prefetched?.promise ?? api.getDocument(id, { signal: controller.signal });
      const promise: Promise<DocumentRecord | null> = documentRequest
        .then((document) => {
          if (controller.signal.aborted || get().activeId !== id || requestId !== get().requestId) {
            return null;
          }
          markPerformance('workspace.document-api.end', id);
          get().applyDocument(document, requestId);
          if (runtime.route.view !== 'recent') invalidateDocsRouteCache('recent');
          return document;
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return null;
          if (get().activeId === id) cancelDocumentCollaboration(id);
          throw error;
        })
        .finally(() => {
          if (runtime.loader?.promise === promise) {
            runtime.loader = null;
            if (get().loadingDocumentId === id) set({ loadingDocumentId: null });
          }
        });
      runtime.loader = { documentId: id, listIdentity: identity, requestId, controller, promise };
      return promise;
    },

    prefetchDocument: (id) => {
      const state = get();
      if (
        state.activeId === id ||
        state.activeDocument?.id === id ||
        state.saveState === 'conflict' ||
        state.deletingDocumentId === id
      ) {
        return;
      }
      const identity = listIdentity();
      const running = runtime.prefetchedDocument;
      if (
        running &&
        running.id === id &&
        running.listIdentity === identity &&
        running.expiresAt > Date.now()
      ) {
        return;
      }

      cancelPrefetchedDocument();
      const controller = new AbortController();
      const promise = api.getDocument(id, { signal: controller.signal });
      void promise.catch(() => undefined);
      const prefetched = {
        id,
        listIdentity: identity,
        controller,
        promise,
        expiresAt: Date.now() + DOCUMENT_PREFETCH_TTL_MS,
      };
      runtime.prefetchedDocument = prefetched;
      runtime.prefetchTimer = setTimeout(() => {
        if (runtime.prefetchedDocument === prefetched) cancelPrefetchedDocument();
      }, DOCUMENT_PREFETCH_TTL_MS);
      markPerformance('workspace.document-prefetch.start', id);
      void promise
        .then(() => markPerformance('workspace.document-prefetch.end', id))
        .catch(() => undefined);
    },

    cancelDocumentPrefetch: (id) => {
      if (runtime.prefetchedDocument?.id === id) cancelPrefetchedDocument();
    },

    selectDocument: async (id) => {
      if (get().activeId === id) return;
      markPerformance('workspace.document-select.start', id);
      if (get().saveState === 'conflict') {
        feedback().message.error('请先重新加载最新内容，再继续操作');
        return;
      }
      if (hasUnsavedChanges(get())) {
        get().markDirty();
        const saved = await get().saveDocument();
        if (!saved) {
          feedback().message.error('当前文档保存失败，请重试后再切换');
          return;
        }
      }

      const requestId = get().requestId + 1;
      runtime.loader?.controller.abort();
      set({
        requestId,
        activeId: id,
        loadingDocumentId: id,
        selectingDocument: true,
      });
      const next = searchParamsWithoutList();
      if (runtime.route.view !== 'documents') next.set('view', runtime.route.view);
      runtime.route.navigate(docsRoute(id, next), { replace: true });

      try {
        await get().loadActiveDocument(id);
      } catch (error) {
        if (isUnauthorized(error)) {
          runtime.markUnauthenticated();
          return;
        }
        if (get().requestId === requestId) {
          cancelDocumentCollaboration(id);
          set({ activeId: null, activeDocument: null, editorLoading: false });
          feedback().message.error(errorMessage(error, '文档加载失败'));
        }
      } finally {
        if (get().requestId === requestId) {
          set({ loadingDocumentId: null, selectingDocument: false });
        }
      }
    },

    loadMoreDocuments: async () => {
      const { nextCursor, listLoading, loadingMore } = get();
      if (!nextCursor || listLoading || loadingMore) return;

      set({ loadingMore: true });
      try {
        const { view, folderScope, searchQuery } = runtime.route;
        const folderId =
          folderScope === 'all' ? undefined : folderScope === 'unfiled' ? null : folderScope;
        const response =
          view === 'trash'
            ? await api.listTrashDocuments({ cursor: nextCursor })
            : view === 'shared'
              ? await api.listSharedDocuments({
                  query: searchQuery,
                  offset: Number(nextCursor),
                })
              : await api.listDocuments({
                  folderId: view === 'documents' ? folderId : undefined,
                  query: searchQuery,
                  favoriteOnly: view === 'favorites',
                  recentOnly: view === 'recent',
                  sort: view === 'recent' ? 'activity' : 'manual',
                  cursor: nextCursor,
                });

        set((state) => {
          const existingIds = new Set(state.documents.map((document) => document.id));
          return {
            documents: [
              ...state.documents,
              ...response.items.filter((document) => !existingIds.has(document.id)),
            ],
          };
        });
        set({
          nextCursor:
            'nextOffset' in response
              ? response.nextOffset === null
                ? null
                : String(response.nextOffset)
              : response.nextCursor,
        });
      } catch (error) {
        if (isUnauthorized(error)) {
          runtime.markUnauthenticated();
          return;
        }
        set({ loadError: errorMessage(error, '更多文档加载失败') });
      } finally {
        set({ loadingMore: false });
      }
    },

    loadDocumentChildren,

    toggleDocumentExpanded: async (documentId) => {
      if (get().expandedDocumentIds.has(documentId)) {
        set((state) => {
          const next = new Set(state.expandedDocumentIds);
          next.delete(documentId);
          return { expandedDocumentIds: next };
        });
        return;
      }
      // 会话树/展开过的 children 已在 store 缓存时先本地展开，避免每次展开都等 /tree 请求。
      try {
        if (get().documentChildren[documentId] === undefined) {
          await loadDocumentChildren(documentId);
        }
        set((state) => ({
          expandedDocumentIds: new Set(state.expandedDocumentIds).add(documentId),
        }));
      } catch (error) {
        if (isUnauthorized(error)) {
          runtime.markUnauthenticated();
          return;
        }
        feedback().message.error(errorMessage(error, '子文档加载失败'));
      }
    },
  };
}
