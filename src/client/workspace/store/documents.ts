import type { JSONContent } from '@tiptap/react';
import type { StoreContext } from './types';

import { EMPTY_CONTENT, EDITOR_MODE_STORAGE_KEY } from './context';
import { docsRoute, isUnauthorized, errorMessage } from '../document-utils';
import { api } from '../../api/client';
import { invalidateDocsRouteCache } from '../../docs-loader';
import { isPublicId } from '@/shared/ids';

import type { DocumentRecord } from '@/shared/types';
import type { WorkspaceState } from './types';

export function createDocumentsSlice(
  ctx: StoreContext,
): Pick<
  WorkspaceState,
  | 'applyLoaderData'
  | 'leaveActiveDocument'
  | 'applyDocument'
  | 'loadActiveDocument'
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

  return {
    applyLoaderData: (data) => {
      set((state) => {
        const merged = { ...state.documentChildren };
        for (const [parentId, items] of Object.entries(data.documentChildren)) {
          if (isPublicId(parentId) && (items.length > 0 || merged[parentId] === undefined)) {
            merged[parentId] = items;
          }
        }
        return {
          hydratedDocument: data.document
            ? { id: data.document.id, data: data.document }
            : state.hydratedDocument,
          folders: data.folders,
          documentChildren: merged,
          documents: data.documents,
          nextCursor: data.nextCursor,
          listLoading: false,
          loadError: data.error,
          selectingDocument: false,
        };
      });
    },

    leaveActiveDocument: (clearModes) => {
      clearSaveTimer();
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
    },

    loadActiveDocument: async (id) => {
      const identity = listIdentity();
      const requestId = get().requestId;
      const running = runtime.loader;
      if (running?.requestId === requestId && running.listIdentity === identity) {
        return running.promise;
      }

      running?.controller.abort();
      const controller = new AbortController();
      set({ loadingDocumentId: id });
      const promise: Promise<DocumentRecord | null> = api
        .getDocument(id, { signal: controller.signal })
        .then((document) => {
          if (controller.signal.aborted || get().activeId !== id || requestId !== get().requestId) {
            return null;
          }
          get().applyDocument(document, requestId);
          if (runtime.route.view !== 'recent') invalidateDocsRouteCache('recent');
          return document;
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return null;
          throw error;
        })
        .finally(() => {
          if (runtime.loader?.promise === promise) {
            runtime.loader = null;
            if (get().loadingDocumentId === id) set({ loadingDocumentId: null });
          }
        });
      runtime.loader = { listIdentity: identity, requestId, controller, promise };
      return promise;
    },

    selectDocument: async (id) => {
      if (get().activeId === id) return;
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
              ? await api.listSharedDocuments({ query: searchQuery, cursor: nextCursor })
              : await api.listDocuments({
                  folderId: view === 'documents' ? folderId : undefined,
                  query: searchQuery,
                  favoriteOnly: view === 'favorites',
                  recentOnly: view === 'recent',
                  sort: view === 'recent' ? 'activity' : 'edited',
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
        set({ nextCursor: response.nextCursor });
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
      try {
        await loadDocumentChildren(documentId);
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
