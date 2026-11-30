import { create } from 'zustand';
import type { Editor, JSONContent } from '@tiptap/react';
import type { NavigateFunction } from 'react-router';
import type { App } from 'antd';
import { api, ApiError } from '../api/client';
import { loadDocsRouteData, type DocsRouteData } from '../docs-loader';
import { sortDocumentSummaries } from '../document-order';
import { getFolderSubtreeIds, isFolderInSubtree } from '../folder-utils';
import type { DocumentMode, DocumentView, FolderScope, SaveState } from '../workspace-utils';
import { isPublicId, type PublicId } from '@/shared/ids';
import type {
  DocumentImportInput,
  DocumentRecord,
  DocumentSummary,
  FolderSummary,
} from '@/shared/types';
import { docsRoute, errorMessage, isUnauthorized, toSummary } from './document-utils';

const EMPTY_CONTENT: JSONContent = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};
const EDITOR_MODE_STORAGE_KEY = 'swan:document-modes';
const SAVE_DELAY_MS = 900;
const SEARCH_DELAY_MS = 240;

export type PendingContent = { docId: PublicId; content: JSONContent };
type FolderDialogState = { folder: FolderSummary } | null;
type Feedback = ReturnType<typeof App.useApp>;
type ActiveDocumentLoader = {
  listIdentity: string;
  requestId: number;
  controller: AbortController;
  promise: Promise<DocumentRecord | null>;
};

export interface WorkspaceRoute {
  view: DocumentView;
  folderScope: FolderScope;
  searchQuery: string;
  searchParams: URLSearchParams;
  loaderData: DocsRouteData | undefined;
  navigate: NavigateFunction;
}

export interface WorkspaceRuntime {
  route: WorkspaceRoute;
  feedback: Feedback | null;
  markUnauthenticated: () => void;
  editorRuntimeId: symbol | null;
  loader: ActiveDocumentLoader | null;
  saveTimer: ReturnType<typeof setTimeout> | null;
  savePromise: Promise<boolean> | null;
  saveDocumentId: PublicId | null;
  searchTimer: ReturnType<typeof setTimeout> | null;
  childrenActivity: Map<PublicId, number>;
}

export interface WorkspaceData {
  // 当前文档会话：以下字段都属于 activeDocument.id 这一篇
  activeId: PublicId | null;
  activeDocument: DocumentRecord | null;
  editorTitle: string;
  revision: number;
  savedRevision: number;
  saveQueued: boolean;
  saveState: SaveState;
  hydratedDocument: { id: PublicId; data: DocumentRecord } | null;
  pendingContent: PendingContent | null;
  documentModes: Partial<Record<PublicId, 'edit'>>;
  createdDocumentId: PublicId | null;
  requestId: number;
  selectingDocument: boolean;
  loadingDocumentId: PublicId | null;
  editor: Editor | null;
  editorLoading: boolean;

  documents: DocumentSummary[];
  documentChildren: Record<PublicId, DocumentSummary[]>;
  folders: FolderSummary[];
  nextCursor: string | null;
  listLoading: boolean;
  loadingMore: boolean;
  listRevision: number;
  loadError: string | null;

  selectionMode: boolean;
  selectedDocumentIds: Set<PublicId>;

  expandedDocumentIds: Set<PublicId>;
  sidebarOpen: boolean;
  searchDraft: string;
  documentInfoOpen: boolean;
  historyOpen: boolean;
  commandPaletteOpen: boolean;
  importOpen: boolean;
  attachmentsOpen: boolean;
  folderDialog: FolderDialogState;
  folderName: string;
  creatingFolder: boolean;
  creatingFolderParentId: PublicId | null;

  creating: boolean;
  batchBusy: boolean;
  moving: boolean;
  deletingDocumentId: PublicId | null;
  purgingId: PublicId | null;
  restoringId: PublicId | null;
  folderSaving: boolean;
  folderDeleting: boolean;
}

export interface WorkspaceState extends WorkspaceData {
  patch: (partial: Partial<WorkspaceData>) => void;
  setEditor: (editor: Editor | null, runtimeId: symbol) => void;
  applyLoaderData: (data: DocsRouteData) => void;
  leaveActiveDocument: (clearModes: boolean) => void;
  applyDocument: (document: DocumentRecord, requestId?: number) => void;
  loadActiveDocument: (id: PublicId) => Promise<DocumentRecord | null>;
  selectDocument: (id: PublicId) => Promise<void>;
  markDirty: () => void;
  saveDocument: () => Promise<boolean>;
  savePendingChanges: () => Promise<boolean>;
  reloadActiveDocument: () => Promise<void>;
  createDocument: (
    parent?: Pick<DocumentSummary, 'id' | 'folderId'> | null,
    targetFolderId?: PublicId | null,
  ) => Promise<void>;
  importDocument: (input: DocumentImportInput) => Promise<void>;
  duplicateDocument: () => Promise<void>;
  deleteDocument: (document: Pick<DocumentSummary, 'id'>) => Promise<void>;
  restoreDocument: (document: DocumentSummary) => Promise<void>;
  permanentlyDeleteDocument: (document: DocumentSummary) => Promise<void>;
  loadMoreDocuments: () => Promise<void>;
  loadDocumentChildren: (documentId: PublicId) => Promise<DocumentSummary[]>;
  toggleDocumentExpanded: (documentId: PublicId) => Promise<void>;
  toggleDocumentSelection: (id: PublicId) => void;
  toggleSelectAllDocuments: (selected: boolean) => void;
  toggleSelectionMode: () => void;
  clearDocumentSelection: () => void;
  batchMoveDocuments: (ids: PublicId[], folderId: PublicId | null) => Promise<void>;
  batchFavoriteDocuments: (ids: PublicId[], favorite: boolean) => Promise<void>;
  batchExportDocuments: (ids: PublicId[]) => Promise<void>;
  restoreBatchDocuments: (ids: PublicId[]) => Promise<void>;
  batchDeleteDocuments: (ids: PublicId[]) => Promise<number | null>;
  createCheckpoint: () => Promise<void>;
  restoreVersion: (version: number) => Promise<void>;
  createShareLink: () => Promise<void>;
  copyShareLink: (shareId: PublicId) => Promise<void>;
  revokeShareLink: () => void;
  selectFolder: (scope: FolderScope) => Promise<void>;
  navigateFromCommandPalette: (path: string) => Promise<void>;
  createFromCommandPalette: () => Promise<void>;
  openCreateFolder: (parentId?: PublicId | null) => void;
  cancelCreateFolder: () => void;
  openEditFolder: (folder: FolderSummary) => void;
  requestDeleteFolder: (folder: FolderSummary) => void;
  createFolder: () => Promise<void>;
  renameFolder: () => Promise<void>;
  deleteFolder: (folder: FolderSummary) => Promise<void>;
  moveFolder: (folder: FolderSummary, parentId: PublicId | null) => Promise<void>;
  moveDocument: (
    document: Pick<DocumentSummary, 'id' | 'folderId'>,
    folderId: PublicId | null,
    parentId?: PublicId | null,
  ) => Promise<void>;
  toggleFavorite: (document: Pick<DocumentSummary, 'id' | 'favorite'>) => Promise<void>;
  togglePinned: (document: Pick<DocumentSummary, 'id' | 'pinned'>) => Promise<void>;
  changeTitle: (value: string) => void;
  enterEditMode: () => void;
  finishEditing: () => Promise<void>;
  changeSearch: (value: string) => void;
  refreshWorkspace: () => Promise<void>;
}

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

function initialData(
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

export function createWorkspace() {
  const runtime: WorkspaceRuntime = {
    route: {
      view: 'documents',
      folderScope: 'all',
      searchQuery: '',
      searchParams: new URLSearchParams(),
      loaderData: undefined,
      navigate: () => {},
    },
    feedback: null,
    markUnauthenticated: () => {},
    editorRuntimeId: null,
    loader: null,
    saveTimer: null,
    savePromise: null,
    saveDocumentId: null,
    searchTimer: null,
    childrenActivity: new Map(),
  };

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
    useStore.setState({ saveQueued: true });
    runtime.saveTimer = setTimeout(() => {
      runtime.saveTimer = null;
      void useStore.getState().saveDocument();
    }, SAVE_DELAY_MS);
  };

  const useStore = create<WorkspaceState>()((set, get) => {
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
      ...initialData(undefined, null),

      patch: (partial) => set(partial),

      setEditor: (editor, runtimeId) => {
        if (editor) {
          runtime.editorRuntimeId = runtimeId;
          set({ editor });
          return;
        }
        if (runtime.editorRuntimeId !== runtimeId) return;
        runtime.editorRuntimeId = null;
        set({ editor: null });
      },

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
        get().editor?.commands.setContent(EMPTY_CONTENT, { emitUpdate: false });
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
            if (
              controller.signal.aborted ||
              get().activeId !== id ||
              requestId !== get().requestId
            ) {
              return null;
            }
            get().applyDocument(document, requestId);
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
          feedback().message.error('请先处理当前文档的保存冲突');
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
        runtime.route.navigate(docsRoute(id, searchParamsWithoutList()));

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

      markDirty: () => {
        set((state) => ({
          revision: state.revision + 1,
          saveState:
            state.saveState === 'saving' || state.saveState === 'conflict'
              ? state.saveState
              : 'dirty',
        }));
        scheduleSave();
      },

      saveDocument: async () => {
        const pending = runtime.savePromise;
        if (pending) {
          if (runtime.saveDocumentId === get().activeDocument?.id) return pending;
          if (!(await pending)) return false;
          return get().saveDocument();
        }
        const document = get().activeDocument;
        const editor = get().editor;
        if (!document || !editor) return false;
        runtime.saveDocumentId = document.id;

        const revision = get().revision;
        clearSaveTimer();
        set({ saveQueued: false, saveState: 'saving' });

        const task = (async () => {
          try {
            const savedContent = editor.getJSON() as Record<string, unknown>;
            const savedContentHtml = editor.getHTML();
            const savedContentText = editor.getText();
            const savedTitle = get().editorTitle.trim() || '无标题文档';
            const updated = await api.updateDocument(document.id, {
              version: document.version,
              title: savedTitle,
              content: savedContent,
              contentHtml: savedContentHtml,
              contentText: savedContentText,
            });

            patchDocumentSummaries(updated);

            if (get().activeId === document.id) {
              const typedTitle = get().editorTitle.trim() || '无标题文档';
              const current = {
                ...updated,
                title: typedTitle,
                content: savedContent,
                contentHtml: savedContentHtml,
                contentText: savedContentText,
              };
              // 保存期间又有输入时保留服务端那份作为基线，避免把未保存的内容当成已加载
              const baseline = get().revision > revision ? updated : current;
              const dirty = get().revision > revision;
              set({
                activeDocument: current,
                hydratedDocument: { id: baseline.id, data: baseline },
                editorTitle: typedTitle,
                savedRevision: revision,
                saveState: dirty ? 'dirty' : 'saved',
              });
              if (dirty) scheduleSave();
            }
            return true;
          } catch (error) {
            if (isUnauthorized(error)) {
              runtime.markUnauthenticated();
              return false;
            }
            if (get().activeId === document.id) {
              set({
                saveState: error instanceof ApiError && error.status === 409 ? 'conflict' : 'error',
              });
            }
            return false;
          }
        })();

        runtime.savePromise = task;
        try {
          return await task;
        } finally {
          if (runtime.savePromise === task) {
            runtime.savePromise = null;
            runtime.saveDocumentId = null;
          }
        }
      },

      savePendingChanges: async () => {
        while (hasUnsavedChanges(get())) {
          const saved = await get().saveDocument();
          if (!saved) return false;
        }
        return true;
      },

      reloadActiveDocument: async () => {
        const activeId = get().activeId;
        if (!activeId) return;
        set({ editorLoading: true });
        try {
          const document = await api.getDocument(activeId);
          const editor = get().editor;
          set({
            activeDocument: document,
            editorTitle: document.title,
            revision: 0,
            savedRevision: 0,
            saveState: 'idle',
          });
          editor?.commands.setContent(document.content as JSONContent, { emitUpdate: false });
          feedback().message.success('已加载其他页面的最新版本');
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '重新加载失败'));
        } finally {
          set({ editorLoading: false });
        }
      },

      createDocument: async (parent = null, targetFolderId) => {
        if (get().creating || get().saveState === 'conflict') return;
        if (hasUnsavedChanges(get())) {
          const saved = await get().saveDocument();
          if (!saved) {
            feedback().message.error('当前文档保存失败，请重试后再新建');
            return;
          }
        }

        set({ creating: true });
        try {
          const folderId =
            targetFolderId !== undefined ? targetFolderId : (parent?.folderId ?? null);
          const document = await api.createDocument('无标题文档', folderId, parent?.id ?? null);
          const summary = toSummary(document);
          set((state) => {
            const additions = [summary];
            const current = state.activeDocument;
            // 在分组里新建时，当前文档若不在列表里（如从搜索结果进入），一并放进该分组
            if (
              folderId &&
              !parent &&
              current &&
              !state.documents.some((item) => item.id === current.id)
            ) {
              additions.push({
                ...toSummary(current),
                folderId,
                parentId: null,
                childCount: 0,
              });
            }
            return {
              documents: [
                ...additions,
                ...state.documents.filter((item) => !additions.some(({ id }) => id === item.id)),
              ],
              expandedDocumentIds: parent
                ? new Set(state.expandedDocumentIds).add(parent.id)
                : state.expandedDocumentIds,
              documentModes: { ...state.documentModes, [document.id]: 'edit' },
            };
          });
          presentCreatedDocument(document, true);
          if (parent || folderId) {
            const key = parent?.id ?? folderId;
            if (key) {
              set((state) => ({
                documentChildren: {
                  ...state.documentChildren,
                  [key]: [summary, ...(state.documentChildren[key] ?? [])]
                    .filter((item) => item.id !== summary.id)
                    .map((item) => ({
                      ...item,
                      childCount:
                        item.parentId === parent?.id ? item.childCount + 1 : item.childCount,
                    })),
                },
              }));
            }
          }
          if (parent) {
            set((state) => ({
              documentChildren: {
                ...state.documentChildren,
                [parent.id]: [summary, ...(state.documentChildren[parent.id] ?? [])],
              },
            }));
          }
          get().changeSearch('');
          feedback().message.success('已新建文档');
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '新建文档失败'));
        } finally {
          set({ creating: false });
        }
      },

      importDocument: async (input) => {
        if (get().creating || get().saveState === 'conflict') return;
        if (get().revision > get().savedRevision || runtime.savePromise) {
          const saved = await get().saveDocument();
          if (!saved) throw new Error('当前文档保存失败，请重试后再导入');
        }

        set({ creating: true });
        try {
          const { folderScope } = runtime.route;
          const folderId = folderScope === 'all' || folderScope === 'unfiled' ? null : folderScope;
          const document = await api.importDocument({ ...input, folderId });
          set((state) => ({
            documents: [toSummary(document), ...state.documents],
            documentModes: { ...state.documentModes, [document.id]: 'edit' },
          }));
          presentCreatedDocument(document, false);
          setTimeout(() => void refreshWorkspace(), 0);
          get().changeSearch('');
          feedback().message.success('文档已导入');
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          throw error;
        } finally {
          set({ creating: false });
        }
      },

      deleteDocument: async (document) => {
        if (get().deletingDocumentId !== null) return;
        const isActive = get().activeDocument?.id === document.id;
        if (isActive && get().saveState === 'conflict') {
          feedback().message.error('请先处理当前文档的保存冲突');
          return;
        }

        set({ deletingDocumentId: document.id });
        try {
          if (isActive && runtime.savePromise) await runtime.savePromise;
          await api.deleteDocument(document.id);
          const remaining = get().documents.filter((item) => item.id !== document.id);
          set((state) => ({
            documents: remaining,
            documentModes: omitMode(state.documentModes, document.id),
            hydratedDocument:
              state.hydratedDocument?.id === document.id ? null : state.hydratedDocument,
          }));

          if (isActive) {
            const nextActiveId = remaining[0]?.id ?? null;
            set({ activeId: nextActiveId, activeDocument: null });
            const next = new URLSearchParams(runtime.route.searchParams);
            next.delete('id');
            runtime.route.navigate(docsRoute(nextActiveId, next), { replace: true });
          }
          setTimeout(() => void refreshWorkspace(), 0);
          feedback().message.success('文档已移入回收站');
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '删除失败'));
        } finally {
          set({ deletingDocumentId: null });
        }
      },

      duplicateDocument: async () => {
        const source = get().activeDocument;
        if (!source || get().saveState === 'conflict') return;
        const saved = await get().savePendingChanges();
        if (!saved) {
          feedback().message.error('当前文档保存失败，请重试后再创建副本');
          return;
        }

        try {
          const duplicate = await api.duplicateDocument(source.id);
          set((state) => ({
            documents: [toSummary(duplicate), ...state.documents],
            documentModes: { ...state.documentModes, [duplicate.id]: 'edit' },
          }));

          const next = searchParamsWithoutList();
          if (duplicate.folderId) next.set('folder', duplicate.folderId);
          else next.delete('folder');
          presentCreatedDocument(duplicate, true, next);
          get().changeSearch('');
          feedback().message.success('副本已创建');
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '创建副本失败'));
        }
      },

      restoreDocument: async (document) => {
        if (get().restoringId !== null) return;
        set({ restoringId: document.id });
        try {
          await api.restoreDocument(document.id);
          set((state) => ({
            documents: state.documents.filter((item) => item.id !== document.id),
          }));
          void refreshWorkspace();
          feedback().message.success('文档已恢复');
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '恢复失败'));
        } finally {
          set({ restoringId: null });
        }
      },

      permanentlyDeleteDocument: async (document) => {
        if (get().purgingId !== null) return;
        set({ purgingId: document.id });
        try {
          const result = await api.permanentlyDeleteDocument(document.id);
          set((state) => ({
            documents: state.documents.filter((item) => item.id !== document.id),
          }));
          void refreshWorkspace();
          feedback().message.success(
            result.deletedAttachmentCount > 0
              ? `文档已永久删除，同时清理 ${result.deletedAttachmentCount} 个附件`
              : '文档已永久删除',
          );
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '永久删除失败'));
        } finally {
          set({ purgingId: null });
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

      toggleDocumentSelection: (id) => {
        if (get().batchBusy) return;
        set((state) => {
          const next = new Set(state.selectedDocumentIds);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return { selectedDocumentIds: next };
        });
      },

      toggleSelectAllDocuments: (selected) => {
        if (get().batchBusy) return;
        set({
          selectedDocumentIds: selected
            ? new Set(get().documents.map((document) => document.id))
            : new Set(),
        });
      },

      toggleSelectionMode: () => {
        if (get().batchBusy) return;
        if (get().selectionMode) {
          get().clearDocumentSelection();
          return;
        }
        set({ selectedDocumentIds: new Set(), selectionMode: true });
      },

      clearDocumentSelection: () => set({ selectionMode: false, selectedDocumentIds: new Set() }),

      batchMoveDocuments: async (ids, folderId) => {
        if (get().batchBusy || ids.length === 0) return;
        set({ batchBusy: true });
        try {
          if (!(await prepareBatchOperation(ids))) return;
          const result = await api.batchDocuments({ ids, action: 'move', folderId });
          applyBatchDocumentResult(result.items);
          void refreshWorkspace();
          get().clearDocumentSelection();
          feedback().message.success(
            folderId === null
              ? `已将 ${result.updatedCount} 篇文档移到根目录`
              : `已移动 ${result.updatedCount} 篇文档`,
          );
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '批量移动失败'));
        } finally {
          set({ batchBusy: false });
        }
      },

      batchFavoriteDocuments: async (ids, favorite) => {
        if (get().batchBusy || ids.length === 0) return;
        set({ batchBusy: true });
        try {
          if (!(await prepareBatchOperation(ids))) return;
          const result = await api.batchDocuments({ ids, action: 'favorite', favorite });
          applyBatchDocumentResult(result.items);
          get().clearDocumentSelection();
          feedback().message.success(
            favorite
              ? `已收藏 ${result.updatedCount} 篇文档`
              : `已取消收藏 ${result.updatedCount} 篇文档`,
          );
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(
            errorMessage(error, favorite ? '批量收藏失败' : '批量取消收藏失败'),
          );
        } finally {
          set({ batchBusy: false });
        }
      },

      batchExportDocuments: async (ids) => {
        if (get().batchBusy || ids.length === 0) return;
        if (ids.length > 50) {
          feedback().message.warning('一次最多导出 50 篇文档');
          return;
        }

        set({ batchBusy: true });
        const hideLoading = feedback().message.loading(`正在导出 ${ids.length} 篇文档...`, 0);
        try {
          const { downloadDocumentBundle } = await import(
            /* webpackChunkName: "batch-export" */ '../batch-export'
          );
          const count = await downloadDocumentBundle(ids, api.getDocument);
          feedback().message.success(`已导出 ${count} 篇文档`);
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '批量导出失败'));
        } finally {
          hideLoading();
          set({ batchBusy: false });
        }
      },

      restoreBatchDocuments: async (ids) => {
        if (get().batchBusy || ids.length === 0) return;
        set({ batchBusy: true });
        try {
          const result = await api.batchDocuments({ ids, action: 'restore' });
          void refreshWorkspace();
          set((state) => ({ listRevision: state.listRevision + 1 }));
          feedback().message.success(`已恢复 ${result.updatedCount} 篇文档`);
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '撤销删除失败'));
        } finally {
          set({ batchBusy: false });
        }
      },

      // 返回实际移入回收站的篇数；被跳过或失败时返回 null
      batchDeleteDocuments: async (ids) => {
        if (get().batchBusy || ids.length === 0) return null;
        set({ batchBusy: true });
        try {
          if (!(await prepareBatchOperation(ids))) return null;
          const result = await api.batchDocuments({ ids, action: 'delete' });
          applyBatchDocumentResult([], new Set(ids));
          void refreshWorkspace();
          get().clearDocumentSelection();
          return result.updatedCount;
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return null;
          }
          feedback().message.error(errorMessage(error, '批量删除失败'));
          return null;
        } finally {
          set({ batchBusy: false });
        }
      },

      createCheckpoint: async () => {
        const document = get().activeDocument;
        if (!document) throw new Error('没有打开的文档');
        const saved = await get().savePendingChanges();
        if (!saved) throw new Error('当前内容保存失败，请重试');
        await api.createDocumentCheckpoint(document.id);
      },

      restoreVersion: async (version) => {
        const document = get().activeDocument;
        if (!document) throw new Error('没有打开的文档');
        const saved = await get().savePendingChanges();
        if (!saved) throw new Error('当前内容保存失败，请重试');

        const latest = get().activeDocument;
        if (!latest) throw new Error('没有打开的文档');
        const restored = await api.restoreDocumentVersion(latest.id, version, latest.version);
        if (get().activeId === restored.id) {
          set({
            activeDocument: restored,
            createdDocumentId: null,
            editorTitle: restored.title,
            revision: 0,
            savedRevision: 0,
            saveState: 'idle',
          });
          get().editor?.commands.setContent(restored.content as JSONContent, { emitUpdate: false });
          patchDocumentSummaries(restored);
        }
      },

      createShareLink: async () => {
        const document = get().activeDocument;
        if (!document || get().saveState === 'conflict') return;
        const saved = await get().savePendingChanges();
        if (!saved) {
          feedback().message.error('当前文档保存失败，请重试后再分享');
          return;
        }

        try {
          const updated = await api.setDocumentSharing(document.id, true);
          updateActiveDocument(updated);
          if (updated.shareId) await get().copyShareLink(updated.shareId);
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '创建分享链接失败'));
        }
      },

      copyShareLink: async (shareId) => {
        const url = new URL(window.location.origin);
        url.pathname = `/share/${shareId}`;
        try {
          await navigator.clipboard.writeText(url.toString());
          feedback().message.success('只读分享链接已复制');
        } catch {
          feedback().message.error('复制分享链接失败，请检查浏览器权限');
        }
      },

      revokeShareLink: () => {
        const document = get().activeDocument;
        if (!document?.shareId) return;
        feedback().modal.confirm({
          title: '停止分享这篇文档？',
          content: '现有链接会立即失效。再次分享时会生成一个新链接。',
          okText: '停止分享',
          cancelText: '取消',
          okButtonProps: { danger: true },
          onOk: async () => {
            try {
              const updated = await api.setDocumentSharing(document.id, false);
              updateActiveDocument(updated);
              feedback().message.success('已停止分享');
            } catch (error) {
              if (isUnauthorized(error)) {
                runtime.markUnauthenticated();
                return;
              }
              feedback().message.error(errorMessage(error, '停止分享失败'));
            }
          },
        });
      },

      selectFolder: async (scope) => {
        if (hasUnsavedChanges(get())) {
          get().markDirty();
          if (!(await get().saveDocument())) {
            feedback().message.error('当前文档保存失败，请重试后再切换');
            return;
          }
        }
        const route = runtime.route;
        const next = new URLSearchParams();
        if (scope === 'unfiled') next.set('folder', 'unfiled');
        else if (scope !== 'all') next.set('folder', scope);
        if (route.view === 'favorites' || route.view === 'recent') next.set('view', route.view);
        if (route.searchQuery) next.set('q', route.searchQuery);

        set({ sidebarOpen: false, creatingFolder: false });
        get().changeSearch('');
        // 不带文档 ID：由列表自动打开该分组的第一篇
        route.navigate(docsRoute(null, next));
      },

      navigateFromCommandPalette: async (path) => {
        if (!(await savePendingForCommandPalette())) return;
        set({ commandPaletteOpen: false });
        runtime.route.navigate(path);
      },

      createFromCommandPalette: async () => {
        set({ commandPaletteOpen: false });
        if (await savePendingForCommandPalette()) await get().createDocument();
      },

      openCreateFolder: (parentId = null) =>
        set({
          folderDialog: null,
          folderName: '',
          creatingFolderParentId: parentId,
          creatingFolder: true,
        }),

      cancelCreateFolder: () => {
        if (get().folderSaving) return;
        set({ creatingFolder: false, creatingFolderParentId: null, folderName: '' });
      },

      openEditFolder: (folder) =>
        set({ creatingFolder: false, folderName: folder.name, folderDialog: { folder } }),

      requestDeleteFolder: (folder) => {
        if (get().folderDeleting) return;
        feedback().modal.confirm({
          title: `删除“${folder.name}”？`,
          content: '分组及其下属分组会被删除，里面的文档会保留并移到根目录。',
          okText: '删除',
          cancelText: '取消',
          okButtonProps: { danger: true },
          onOk: () => get().deleteFolder(folder),
        });
      },

      createFolder: async () => {
        const name = get().folderName.trim();
        if (!get().creatingFolder || !name || get().folderSaving) return;

        set({ folderSaving: true });
        try {
          const folder = await api.createFolder(name, get().creatingFolderParentId);
          set((state) => ({
            folders: [...state.folders, folder],
            creatingFolder: false,
            creatingFolderParentId: null,
            folderName: '',
          }));
          void refreshWorkspace();
          feedback().message.success('分组已创建');
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '分组保存失败'));
        } finally {
          set({ folderSaving: false });
        }
      },

      renameFolder: async () => {
        const dialog = get().folderDialog;
        const name = get().folderName.trim();
        if (!dialog || !name || get().folderSaving) return;

        set({ folderSaving: true });
        try {
          const folder = await api.renameFolder(dialog.folder.id, name);
          set((state) => ({
            folders: state.folders.map((item) => (item.id === folder.id ? folder : item)),
            folderDialog: null,
          }));
          void refreshWorkspace();
          feedback().message.success('分组已重命名');
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '分组保存失败'));
        } finally {
          set({ folderSaving: false });
        }
      },

      deleteFolder: async (folder) => {
        if (get().folderDeleting) return;
        set({ folderDeleting: true });
        try {
          const result = await api.deleteFolder(folder.id);
          const folders = get().folders;
          const deletedIds = getFolderSubtreeIds(folders, folder.id);
          set((state) => ({
            folders: state.folders.filter((item) => !deletedIds.has(item.id)),
            listRevision: state.listRevision + 1,
          }));
          void refreshWorkspace();
          const { folderScope, searchParams } = runtime.route;
          if (folderScope !== 'all' && folderScope !== 'unfiled') {
            if (!isFolderInSubtree(folders, folderScope, folder.id)) {
              feedback().message.success(
                result.movedDocumentCount > 0 ? '分组已删除，文档已移到根目录' : '分组已删除',
              );
              return;
            }
            const next = new URLSearchParams(searchParams);
            next.delete('folder');
            next.delete('id');
            next.delete('q');
            runtime.route.navigate(docsRoute(null, next));
          }
          feedback().message.success(
            result.movedDocumentCount > 0
              ? '分组及其下属分组已删除，文档已移到根目录'
              : '分组及其下属分组已删除',
          );
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '分组删除失败'));
        } finally {
          set({ folderDeleting: false });
        }
      },

      moveFolder: async (folder, parentId) => {
        if (get().moving || folder.parentId === parentId) return;

        set({ moving: true });
        try {
          const updated = await api.moveFolder(folder.id, parentId);
          set((state) => ({
            folders: state.folders.map((item) => (item.id === updated.id ? updated : item)),
          }));
          void refreshWorkspace();
          feedback().message.success(parentId === null ? '分组已移到顶层' : '分组已移动');
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '移动分组失败'));
        } finally {
          set({ moving: false });
        }
      },

      moveDocument: async (document, folderId, parentId = null) => {
        if (get().moving) return;
        if (
          document.folderId === folderId &&
          'parentId' in document &&
          document.parentId === parentId
        ) {
          return;
        }

        set({ moving: true });
        try {
          const updated = await api.moveDocument(document.id, folderId, parentId);
          updateActiveDocument(updated);
          void refreshWorkspace();
          set((state) => ({ listRevision: state.listRevision + 1 }));
          if (updated.parentId) void loadDocumentChildren(updated.parentId);
          feedback().message.success(folderId === null ? '文档已移到根目录' : '文档已移动');
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(errorMessage(error, '移动文档失败'));
        } finally {
          set({ moving: false });
        }
      },

      toggleFavorite: async (document) => {
        try {
          const updated = await api.setDocumentFavorite(document.id, !document.favorite);
          if (get().activeDocument?.id === updated.id) set({ activeDocument: updated });
          if (runtime.route.view === 'favorites' && !updated.favorite) {
            set((state) => ({
              documents: state.documents.filter((item) => item.id !== updated.id),
            }));
          } else {
            patchDocumentSummaries(updated);
          }
          feedback().message.success('已更新');
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(
            errorMessage(error, document.favorite ? '取消收藏失败' : '收藏失败'),
          );
        }
      },

      togglePinned: async (document) => {
        try {
          const updated = await api.setDocumentPinned(document.id, !document.pinned);
          updateActiveDocument(updated);
          feedback().message.success(updated.pinned ? '文档已置顶' : '已取消置顶');
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return;
          }
          feedback().message.error(
            errorMessage(error, document.pinned ? '取消置顶失败' : '置顶失败'),
          );
        }
      },

      // 输入框显示的是原文；列表和记录里空标题落为「无标题文档」
      changeTitle: (value) => {
        const current = get().activeDocument;
        const title = value.trim() || '无标题文档';
        set((state) => ({
          editorTitle: value,
          documents: state.documents.map((document) =>
            current && document.id === current.id ? { ...document, title } : document,
          ),
          documentChildren: Object.fromEntries(
            Object.entries(state.documentChildren).map(([parentId, items]) => [
              parentId,
              items.map((item) => (current && item.id === current.id ? { ...item, title } : item)),
            ]),
          ),
          activeDocument: current ? { ...current, title } : current,
        }));
        get().markDirty();
      },

      enterEditMode: () => {
        if (get().saveState === 'conflict') {
          feedback().message.error('请先处理当前文档的保存冲突');
          return;
        }
        const document = get().activeDocument;
        if (!document) return;
        set((state) => ({ documentModes: { ...state.documentModes, [document.id]: 'edit' } }));
      },

      finishEditing: async () => {
        if (get().saveState === 'conflict') {
          feedback().message.error('请先处理当前文档的保存冲突');
          return;
        }
        const saved = await get().savePendingChanges();
        if (!saved) {
          feedback().message.error('保存失败，暂时无法退出编辑模式');
          return;
        }
        const document = get().activeDocument;
        if (document) {
          set((state) => ({
            documentModes: omitMode(state.documentModes, document.id),
            createdDocumentId: null,
          }));
        }
      },

      changeSearch: (value) => {
        set({ searchDraft: value });
        if (runtime.searchTimer !== null) clearTimeout(runtime.searchTimer);
        runtime.searchTimer = null;
        const { searchParams, searchQuery, navigate } = runtime.route;
        if (value.trim() === searchQuery) return;
        runtime.searchTimer = setTimeout(() => {
          runtime.searchTimer = null;
          const next = new URLSearchParams(searchParams);
          if (value.trim()) next.set('q', value.trim());
          else next.delete('q');
          next.delete('id');
          set({ listLoading: true });
          navigate(docsRoute(null, next), { replace: true });
        }, SEARCH_DELAY_MS);
      },

      refreshWorkspace,
    };
  });

  const reset = (initial?: DocsRouteData, urlActiveId: PublicId | null = null) => {
    clearTimeout(runtime.saveTimer ?? undefined);
    clearTimeout(runtime.searchTimer ?? undefined);
    Object.assign(runtime, {
      editorRuntimeId: null,
      loader: null,
      saveTimer: null,
      savePromise: null,
      saveDocumentId: null,
      searchTimer: null,
    });
    runtime.childrenActivity = new Map();
    useStore.setState(initialData(initial, urlActiveId));
  };

  useStore.subscribe((state, previous) => {
    if (state.documentModes === previous.documentModes) return;
    try {
      window.sessionStorage.setItem(EDITOR_MODE_STORAGE_KEY, JSON.stringify(state.documentModes));
    } catch {
      // 会话存储不可用时，当前页面的编辑模式仍然有效
    }
  });

  return { useStore, runtime, reset };
}

export const selectDocumentMode = (state: WorkspaceData): DocumentMode =>
  state.activeId !== null &&
  (state.createdDocumentId === state.activeId || state.documentModes[state.activeId] === 'edit')
    ? 'edit'
    : 'read';

const workspace = createWorkspace();
export const useWorkspaceStore = workspace.useStore;
export const workspaceRuntime = workspace.runtime;
export const resetWorkspace = workspace.reset;
