import type { JSONContent } from '@tiptap/react';

import { api } from '../../api/client';
import { loadDocsRouteData, type DocsRouteData } from '../../docs-loader';
import { sortDocumentSummaries } from '../../document-order';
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

function loadDocumentModes(): Partial<Record<PublicId, 'edit'>> {
  if (typeof window === 'undefined') return {};
  try {
    const stored = JSON.parse(
      window.sessionStorage.getItem(EDITOR_MODE_STORAGE_KEY) ?? '{}',
    ) as Record<string, unknown> | null;
    if (!stored || typeof stored !== 'object') return {};
    return Object.fromEntries(
      Object.entries(stored).filter(
        (entry): entry is [PublicId, 'edit'] => isPublicId(entry[0]) && entry[1] === 'edit',
      ),
    );
  } catch {
    return {};
  }
}

export function initialData(
  initial: DocsRouteData | undefined,
  urlActiveId: PublicId | null,
): WorkspaceData {
  const document = initial?.document;
  return {
    activeId: urlActiveId,
    activeDocument: null,
    editorTitle: '',
    revision: 0,
    savedRevision: 0,
    saveQueued: false,
    saveState: 'idle',
    hydratedDocument: document ? { id: document.id, data: document } : null,
    pendingContent: document
      ? { docId: document.id, content: document.content as JSONContent }
      : null,
    documentModes: loadDocumentModes(),
    createdDocumentId: null,
    requestId: 0,
    selectingDocument: false,
    loadingDocumentId: null,
    editor: null,
    editorLoading: false,

    documents: initial?.documents ?? [],
    documentChildren: initial?.documentChildren ?? {},
    folders: initial?.folders ?? [],
    nextCursor: initial?.nextCursor ?? null,
    listLoading: !initial,
    loadingMore: false,
    listRevision: 0,
    loadError: null,

    selectionMode: false,
    selectedDocumentIds: new Set(),

    expandedDocumentIds: new Set(),
    sidebarOpen: false,
    searchDraft: '',
    documentInfoOpen: false,
    historyOpen: false,
    commandPaletteOpen: false,
    importOpen: false,
    attachmentsOpen: false,
    folderDialog: null,
    folderName: '',
    creatingFolder: false,
    creatingFolderParentId: null,

    creating: false,
    batchBusy: false,
    moving: false,
    deletingDocumentId: null,
    purgingId: null,
    restoringId: null,
    folderSaving: false,
    folderDeleting: false,
  };
}

export function createStoreHelpers(
  set: StoreSet,
  get: StoreGet,
  runtime: WorkspaceRuntime,
): StoreHelpers {
  const feedback = (): Feedback => {
    if (!runtime.feedback) throw new Error('工作区尚未挂载，无法提示用户');
    return runtime.feedback;
  };
  const listIdentity = () =>
    `${runtime.route.view}:${runtime.route.folderScope}:${runtime.route.searchQuery}`;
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
    set({ saveQueued: true });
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
    const origin = typeof window === 'undefined' ? 'http://localhost' : window.location.origin;
    const data = await loadDocsRouteData(
      new Request(new URL(`/docs/${get().activeId ?? ''}`, origin)),
    );
    if (data.unauthorized) {
      runtime.markUnauthenticated();
      return;
    }
    if (data.error) {
      feedback().message.error(data.error);
      return;
    }
    set((state) => ({
      folders: data.folders,
      documentChildren: { ...state.documentChildren, ...data.documentChildren },
    }));
  };

  // 新建 / 导入 / 副本的接口都会返回完整记录：直接作为当前文档，不再走路由加载
  const presentCreatedDocument = (
    document: DocumentRecord,
    autoFocusTitle: boolean,
    search: URLSearchParams = searchParamsWithoutList(),
  ) => {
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
    runtime.route.navigate(docsRoute(document.id, search));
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

  const prepareBatchOperation = async (ids: PublicId[]): Promise<boolean> => {
    const currentId = get().activeId;
    if (!currentId || !ids.includes(currentId)) return true;
    if (get().saveState === 'conflict') {
      feedback().message.error('请先处理当前文档的保存冲突');
      return false;
    }
    const saved = await get().savePendingChanges();
    if (!saved) feedback().message.error('当前文档保存失败，请重试后再批量操作');
    return saved;
  };

  const applyBatchDocumentResult = (
    items: DocumentSummary[],
    removedIds: ReadonlySet<PublicId> = new Set(),
  ) => {
    const state = get();
    const matchesCurrentDocumentList = (document: DocumentSummary) => {
      if (runtime.route.view === 'favorites') return document.favorite;
      if (runtime.route.view !== 'documents') return true;
      const { folderScope } = runtime.route;
      if (folderScope === 'unfiled') return document.folderId === null;
      if (isPublicId(folderScope)) return document.folderId === folderScope;
      return true;
    };
    const updates = new Map(items.map((item) => [item.id, item]));
    const nextDocuments = sortDocumentSummaries(
      state.documents
        .filter((document) => !removedIds.has(document.id))
        .map((document) => updates.get(document.id) ?? document)
        .filter(matchesCurrentDocumentList),
      runtime.route.view === 'recent' ? 'activity' : 'edited',
    );
    set({ documents: nextDocuments });

    const current = state.activeDocument;
    if (!current) return;
    const currentSummary = updates.get(current.id);
    const currentRemains = nextDocuments.some((document) => document.id === current.id);

    if (currentSummary && currentRemains) {
      set({ activeDocument: { ...current, ...currentSummary } });
      return;
    }
    if (currentRemains) return;

    const nextActiveId = runtime.route.searchQuery ? null : (nextDocuments[0]?.id ?? null);
    set({ activeId: nextActiveId, activeDocument: null });
    const next = new URLSearchParams(runtime.route.searchParams);
    next.delete('id');
    runtime.route.navigate(docsRoute(nextActiveId, next), { replace: true });
  };

  const savePendingForCommandPalette = async (): Promise<boolean> => {
    if (get().saveState === 'conflict') {
      feedback().message.error('请先处理当前文档的保存冲突');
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
    prepareBatchOperation,
    applyBatchDocumentResult,
    savePendingForCommandPalette,
    updateActiveDocument,
  };
}
