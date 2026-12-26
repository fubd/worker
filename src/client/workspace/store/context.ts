import type { JSONContent } from '@tiptap/react';

import { api } from '../../api/client';
import {
  fetchDocsRouteData,
  invalidateDocsRouteCache,
  type DocsRouteData,
} from '../../docs-loader';
import { isPublicId, type PublicId } from '@/shared/ids';
import type { DocumentRecord, DocumentSummary } from '@/shared/types';
import { docsRoute, toSummary } from '../document-utils';
import type {
  Feedback,
  StoreGet,
  StoreHelpers,
  StoreSet,
  WorkspaceData,
  WorkspaceRuntime,
} from './types';

export const EMPTY_CONTENT: JSONContent = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};
export const EDITOR_MODE_STORAGE_KEY = 'swan:document-modes';
const SAVE_DELAY_MS = 900;
export const SEARCH_DELAY_MS = 240;

export function initialData(
  initial: DocsRouteData | undefined,
  urlActiveId: PublicId | null,
): WorkspaceData {
  const document = initial?.document;
  const activeId = urlActiveId ?? document?.id ?? null;
  const activeDocument = document?.id === activeId ? document : null;
  return {
    activeId,
    activeDocument,
    editorTitle: activeDocument?.title ?? '',
    revision: 0,
    savedRevision: 0,
    saveQueued: false,
    saveState: 'idle',
    hydratedDocument: document ? { id: document.id, data: document } : null,
    pendingContent: activeDocument
      ? { docId: activeDocument.id, content: activeDocument.content as JSONContent }
      : null,
    documentModes: {},
    createdDocumentId: null,
    requestId: 0,
    selectingDocument: false,
    loadingDocumentId: null,
    editor: null,
    editorLoading: false,
    collaborationStatus: null,
    collaborationStatusDocumentId: null,
    collaborationOnlineCount: 1,
    collaborationPresenceVersion: 0,

    documents: initial?.documents ?? [],
    documentChildren: initial?.documentChildren ?? {},
    nextCursor: initial?.nextCursor ?? null,
    listLoading: !initial,
    loadingMore: false,
    loadError: null,

    expandedDocumentIds: new Set(),
    sidebarOpen: false,
    searchDraft: '',
    documentInfoOpen: false,
    historyOpen: false,
    commandPaletteOpen: false,
    importOpen: false,
    importParentId: null,
    attachmentsOpen: false,
    commentsOpen: false,
    commentsFocusId: null,
    membersOpen: false,
    presentationOpen: false,
    presentationPaged: false,
    presentationFontScale: 1,
    presentationPageIndex: 0,

    creating: false,
    moving: false,
    deletingDocumentId: null,
  };
}

export function createStoreHelpers(
  set: StoreSet,
  get: StoreGet,
  runtime: WorkspaceRuntime,
): StoreHelpers {
  const feedback = (): Feedback => {
    if (!runtime.feedback) throw new Error('页面尚未准备好，请稍后重试');
    return runtime.feedback;
  };
  const listIdentity = () => `${runtime.route.view}:${runtime.route.searchQuery}`;
  const hasUnsavedChanges = (state: WorkspaceData) =>
    state.revision > state.savedRevision || state.saveQueued || runtime.savePromise !== null;
  const clearSaveTimer = () => {
    if (runtime.saveTimer === null) return;
    clearTimeout(runtime.saveTimer);
    runtime.saveTimer = null;
  };
  const omitMode = (modes: WorkspaceData['documentModes'], id: PublicId) => {
    if (modes[id] === undefined) return modes;
    const next = { ...modes };
    delete next[id];
    return next;
  };
  const searchParamsWithoutList = () => {
    const next = new URLSearchParams(runtime.route.searchParams);
    next.delete('view');
    next.delete('q');
    next.delete('id');
    return next;
  };

  const scheduleSave = () => {
    clearSaveTimer();
    if (!get().saveQueued) set({ saveQueued: true });
    runtime.saveTimer = setTimeout(() => {
      runtime.saveTimer = null;
      void get().saveDocument();
    }, SAVE_DELAY_MS);
  };

  const patchDocumentSummaries = (updated: DocumentRecord) => {
    const summary = toSummary(updated);
    const mergeSummary = (item: DocumentSummary) => ({ ...item, ...summary });
    const { documents, documentChildren } = get();
    set({
      documents: documents.map((item) => (item.id === updated.id ? mergeSummary(item) : item)),
      documentChildren: Object.fromEntries(
        Object.entries(documentChildren).map(([parentId, items]) => [
          parentId,
          items.map((item) => (item.id === updated.id ? mergeSummary(item) : item)),
        ]),
      ),
    });
  };

  const refreshWorkspace = async () => {
    const requestId = ++runtime.workspaceRefreshRequestId;
    invalidateDocsRouteCache();
    const generation = (runtime.workspaceRefreshGeneration ?? 0) + 1;
    runtime.workspaceRefreshGeneration = generation;
    const { searchQuery, view } = runtime.route;
    const data = await fetchDocsRouteData({
      activeId: get().activeId,
      searchQuery,
      view,
    });
    if (requestId !== runtime.workspaceRefreshRequestId) return;
    if (data.unauthorized) {
      runtime.markUnauthenticated();
      return;
    }
    if (data.error) {
      feedback().message.error(data.error);
      return;
    }
    if (
      runtime.workspaceRefreshGeneration !== generation ||
      (data.user && runtime.currentUser && data.user.id !== runtime.currentUser.id)
    ) {
      return;
    }
    if (data.user) runtime.currentUser = data.user;
    set((state) => {
      // workspace 接口只返回当前活动文档分支的 documentChildren；不能用它整体替换缓存，
      // 否则在删除其他分支的子文档后，会把未请求的兄弟分支（如展开的 t2）从侧栏暂时清空。
      // 服务端返回的每个父级键仍然权威覆盖旧缓存，包括空数组（最后一个子文档被删除的场景）。
      const documentChildren: Record<PublicId, DocumentSummary[]> = {
        ...state.documentChildren,
      };
      for (const [parentId, items] of Object.entries(data.documentChildren)) {
        if (isPublicId(parentId)) documentChildren[parentId] = items;
      }
      const rootIds = new Set(data.documents.map((document) => document.id));
      const parentByChild = new Map<PublicId, PublicId>();
      for (const [parentId, items] of Object.entries(state.documentChildren)) {
        if (!isPublicId(parentId)) continue;
        for (const item of items) parentByChild.set(item.id, parentId);
      }
      for (const key of Object.keys(documentChildren)) {
        if (!isPublicId(key) || Object.hasOwn(data.documentChildren, key) || rootIds.has(key)) {
          continue;
        }
        // 保留仍挂在现存根分支下的嵌套展开缓存；仅清理根分支已消失的缓存。
        let current: PublicId | undefined = key;
        const visited = new Set<PublicId>();
        let hasLiveRoot = false;
        while (current && !visited.has(current)) {
          visited.add(current);
          const parentId = parentByChild.get(current);
          if (!parentId) break;
          if (rootIds.has(parentId)) {
            hasLiveRoot = true;
            break;
          }
          current = parentId;
        }
        if (!hasLiveRoot) delete documentChildren[key];
      }
      const liveIds = new Set<PublicId>(rootIds);
      for (const items of Object.values(documentChildren)) {
        for (const item of items) liveIds.add(item.id);
      }
      return {
        documents: data.documents,
        nextCursor: data.nextCursor,
        documentChildren,
        expandedDocumentIds: new Set(
          [...state.expandedDocumentIds].filter((id) => liveIds.has(id)),
        ),
      };
    });
  };

  // 新建 / 导入 / 副本的接口都会返回完整记录：直接作为当前文档，不再走路由加载
  const presentCreatedDocument = (
    document: DocumentRecord,
    autoFocusTitle: boolean,
    search: URLSearchParams = searchParamsWithoutList(),
  ) => {
    invalidateDocsRouteCache();
    set({
      hydratedDocument: { id: document.id, data: document },
      activeDocument: document,
      activeId: document.id,
      editorTitle: document.title,
      revision: 0,
      savedRevision: 0,
      saveState: 'idle',
      pendingContent: { docId: document.id, content: document.content as JSONContent },
      createdDocumentId: autoFocusTitle ? document.id : get().createdDocumentId,
    });
    runtime.route.navigate(docsRoute(document.id, search), { replace: true });
  };

  const loadDocumentChildren = async (documentId: PublicId): Promise<DocumentSummary[]> => {
    const startedAt = Date.now();
    const { items } = await api.listDocumentTree(documentId);
    const updatedAt = runtime.childrenActivity.get(documentId) ?? 0;
    const loaded = get().documentChildren;
    if (updatedAt > startedAt && loaded[documentId]) return loaded[documentId];
    const nextByParent = new Map<PublicId, DocumentSummary[]>();
    for (const item of items) {
      if (!item.parentId) continue;
      const siblings = nextByParent.get(item.parentId) ?? [];
      siblings.push(item);
      nextByParent.set(item.parentId, siblings);
    }
    for (const item of items) {
      if (loaded[item.id] !== undefined) nextByParent.delete(item.id);
    }
    set({
      documentChildren: {
        ...loaded,
        [documentId]: items.filter((item) => item.parentId === documentId),
        ...Object.fromEntries(nextByParent),
      },
    });
    return items;
  };

  let revealIntent = 0;
  const findDocumentSummary = (id: PublicId): DocumentSummary | null => {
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

  /**
   * 展开指定文档的父链并补齐兄弟缓存。默认只对当前活动文档生效，避免旧请求覆盖新页面；
   * 移动操作可传 requireActive:false 并展开目标父节点自身，让刚移入的文档立刻可见。
   */
  const revealDocumentBranch = async (
    documentId: PublicId,
    options: { requireActive?: boolean; expandDocument?: boolean } = {},
  ): Promise<void> => {
    if (runtime.route.view !== 'documents') return;
    const intent = ++revealIntent;
    const requireActive = options.requireActive ?? true;
    const stillValid = () =>
      intent === revealIntent && (!requireActive || get().activeId === documentId);
    const chain: PublicId[] = [];
    const visited = new Set<PublicId>();
    let current = findDocumentSummary(documentId);
    if (!current) {
      try {
        current = await api.getDocument(documentId);
      } catch {
        return;
      }
    }
    while (current?.parentId && !visited.has(current.id)) {
      visited.add(current.id);
      const parentId = current.parentId;
      chain.unshift(parentId);
      let parent = findDocumentSummary(parentId);
      if (!parent) {
        try {
          parent = await api.getDocument(parentId);
        } catch {
          return;
        }
      }
      if (!stillValid()) return;
      current = parent;
    }
    if (options.expandDocument) chain.push(documentId);
    for (const ancestorId of chain) {
      if (!stillValid()) return;
      if (get().documentChildren[ancestorId] === undefined) {
        try {
          await loadDocumentChildren(ancestorId);
        } catch {
          return;
        }
      }
      if (!stillValid()) return;
      if (!get().expandedDocumentIds.has(ancestorId)) {
        set((state) => ({
          expandedDocumentIds: new Set(state.expandedDocumentIds).add(ancestorId),
        }));
      }
    }
  };

  const savePendingForCommandPalette = async (): Promise<boolean> => {
    if (get().saveState === 'conflict') {
      feedback().message.error('请先重新加载最新内容，再继续操作');
      return false;
    }
    if (get().revision > get().savedRevision || runtime.savePromise) {
      const saved = await get().saveDocument();
      if (!saved) {
        feedback().message.error('当前文档保存失败，请重试后再切换');
        return false;
      }
    }
    return true;
  };

  const updateActiveDocument = (updated: DocumentRecord) => {
    if (get().activeDocument?.id === updated.id) set({ activeDocument: updated });
    patchDocumentSummaries(updated);
  };

  return {
    feedback,
    listIdentity,
    hasUnsavedChanges,
    clearSaveTimer,
    omitMode,
    searchParamsWithoutList,
    scheduleSave,
    patchDocumentSummaries,
    refreshWorkspace,
    presentCreatedDocument,
    loadDocumentChildren,
    revealDocumentBranch,
    savePendingForCommandPalette,
    updateActiveDocument,
  };
}
