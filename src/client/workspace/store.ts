import { create } from 'zustand';

import type { DocsRouteData } from '../docs-loader';
import type { DocumentMode } from '../workspace-utils';
import type { PublicId } from '@/shared/ids';
import { createBatchSlice } from './store/batch';
import { createStoreHelpers, EDITOR_MODE_STORAGE_KEY, initialData } from './store/context';
import { createCrudSlice } from './store/crud';
import { createDocumentsSlice } from './store/documents';
import { createFoldersSlice } from './store/folders';
import { createSaveSlice } from './store/save';
import type { WorkspaceData, WorkspaceRuntime, WorkspaceState } from './store/types';

export type {
  PendingContent,
  WorkspaceData,
  WorkspaceRoute,
  WorkspaceRuntime,
  WorkspaceState,
} from './store/types';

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

  const useStore = create<WorkspaceState>()((set, get) => {
    const helpers = createStoreHelpers(set, get, runtime);
    const ctx = { set, get, runtime, helpers };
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

      ...createDocumentsSlice(ctx),
      ...createSaveSlice(ctx),
      ...createCrudSlice(ctx),
      ...createBatchSlice(ctx),
      ...createFoldersSlice(ctx),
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
