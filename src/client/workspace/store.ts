import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { DocsRouteData } from '../docs-loader';
import { canEditDocument, type DocumentMode } from '../workspace-utils';
import type { PublicId } from '@/shared/ids';
import { createBatchSlice } from './store/batch';
import { createStoreHelpers, EDITOR_MODE_STORAGE_KEY, initialData } from './store/context';
import { createCrudSlice } from './store/crud';
import { createDocumentsSlice } from './store/documents';
import { createOrderingSlice } from './store/ordering';
import { createSaveSlice } from './store/save';
import type { WorkspaceData, WorkspaceRuntime, WorkspaceState } from './store/types';

function createMemoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, value),
  };
}

const memoryStorage = typeof window === 'undefined' ? createMemoryStorage() : window.sessionStorage;

export function createWorkspace() {
  const runtime: WorkspaceRuntime = {
    route: {
      view: 'documents',
      searchQuery: '',
      searchParams: new URLSearchParams(),
      navigate: () => {},
    },
    currentUser: null,
    feedback: null,
    markUnauthenticated: () => {},
    editorRuntimeId: null,
    loader: null,
    prefetchedDocument: null,
    prefetchTimer: null,
    saveTimer: null,
    savePromise: null,
    saveDocumentId: null,
    presentedDocumentId: null,
    searchTimer: null,
    childrenVersions: new Map(),
    childrenLoads: new Map(),
    workspaceRefreshRequestId: 0,
    workspaceRefreshGeneration: 0,
  };

  const useStore = create<WorkspaceState>()(
    persist(
      (set, get) => {
        const helpers = createStoreHelpers(set, get, runtime);
        const ctx = { set, get, runtime, helpers };
        return {
          ...initialData(undefined, null),

          patch: (partial) => set(partial),

          bumpCollaborationPresenceVersion: () =>
            set((state) => ({
              collaborationPresenceVersion: state.collaborationPresenceVersion + 1,
            })),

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

          ...createDocumentsSlice(ctx),
          ...createSaveSlice(ctx),
          ...createCrudSlice(ctx),
          ...createBatchSlice(ctx),
          ...createOrderingSlice(ctx),
        };
      },
      {
        name: EDITOR_MODE_STORAGE_KEY,
        storage: createJSONStorage(() => memoryStorage),
        partialize: (state) => ({ documentModes: state.documentModes }),
        version: 1,
      },
    ),
  );

  const reset = (initial?: DocsRouteData, urlActiveId: PublicId | null = null) => {
    runtime.workspaceRefreshRequestId += 1;
    clearTimeout(runtime.saveTimer ?? undefined);
    clearTimeout(runtime.searchTimer ?? undefined);
    clearTimeout(runtime.prefetchTimer ?? undefined);
    runtime.prefetchedDocument?.controller.abort();
    Object.assign(runtime, {
      editorRuntimeId: null,
      loader: null,
      prefetchedDocument: null,
      prefetchTimer: null,
      saveTimer: null,
      savePromise: null,
      saveDocumentId: null,
      presentedDocumentId: null,
      searchTimer: null,
    });
    runtime.childrenVersions = new Map();
    runtime.childrenLoads = new Map();
    // 编辑模式由 persist 从会话存储水合，重置状态时保留
    const documentModes = useStore.getState().documentModes;
    useStore.setState({ ...initialData(initial, urlActiveId), documentModes });
  };

  return { useStore, runtime, reset };
}

export const selectDocumentMode = (state: WorkspaceData): DocumentMode =>
  state.activeId !== null &&
  canEditDocument(state.activeDocument?.accessRole) &&
  (state.createdDocumentId === state.activeId || state.documentModes[state.activeId] === 'edit')
    ? 'edit'
    : 'read';

const workspace = createWorkspace();
export const useWorkspaceStore = workspace.useStore;
export const workspaceRuntime = workspace.runtime;
export const resetWorkspace = workspace.reset;
