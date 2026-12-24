import type { StoreContext } from './types';

import type { PublicId } from '@/shared/ids';
import type { DocumentPlacement, DocumentSummary } from '@/shared/types';
import { SEARCH_DELAY_MS } from './context';
import { api } from '../../api/client';
import { errorMessage, isUnauthorized } from '../../errors';
import { getFolderSubtreeIds } from '../../folder-utils';
import { isFolderInSubtree } from '../../folder-utils';
import {
  compareManualDocuments,
  docsRoute,
  insertDocumentInManualOrder,
  toSummary,
} from '../document-utils';
import type { WorkspaceState } from './types';

export function createFoldersSlice(
  ctx: StoreContext,
): Pick<
  WorkspaceState,
  | 'selectFolder'
  | 'navigateFromCommandPalette'
  | 'createFromCommandPalette'
  | 'openCreateFolder'
  | 'cancelCreateFolder'
  | 'openEditFolder'
  | 'requestDeleteFolder'
  | 'createFolder'
  | 'renameFolder'
  | 'deleteFolder'
  | 'moveFolder'
  | 'moveDocument'
  | 'reorderDocument'
  | 'changeSearch'
> {
  const { set, get, runtime } = ctx;
  const {
    feedback,
    hasUnsavedChanges,
    refreshWorkspace,
    revealDocumentBranch,
    savePendingForCommandPalette,
    updateActiveDocument,
  } = ctx.helpers;

  const findDocumentSummary = (state: WorkspaceState, id: PublicId) =>
    state.documents.find((item) => item.id === id) ??
    Object.values(state.documentChildren)
      .flat()
      .find((item) => item.id === id);

  const applyMovedDocument = (
    state: WorkspaceState,
    summary: DocumentSummary,
    parentId: PublicId | null,
  ) => {
    const documents = state.documents.filter((item) => item.id !== summary.id);
    const documentChildren = Object.fromEntries(
      Object.entries(state.documentChildren).map(([key, items]) => [
        key,
        items.filter((item) => item.id !== summary.id),
      ]),
    );
    const expandedDocumentIds = parentId
      ? new Set(state.expandedDocumentIds).add(parentId)
      : state.expandedDocumentIds;
    if (parentId) {
      documentChildren[parentId] = insertDocumentInManualOrder(
        documentChildren[parentId] ?? [],
        summary,
      );
      return { documents, documentChildren, expandedDocumentIds };
    }
    // 移动文档保留原 sort_order；用与 Worker manual 排序一致的比较器插入到目标位置，
    // 不能直接 push 到末尾等刷新再跳。
    return {
      documents: [...documents, summary].sort(compareManualDocuments),
      documentChildren,
      expandedDocumentIds,
    };
  };

  const applyReorderedDocument = (
    state: WorkspaceState,
    summary: DocumentSummary,
    target: Pick<DocumentSummary, 'id'>,
    placement: DocumentPlacement,
    parentId: PublicId | null,
  ) => {
    const moveWithin = (items: DocumentSummary[]) => {
      const sourceIndex = items.findIndex((item) => item.id === summary.id);
      const targetIndex = items.findIndex((item) => item.id === target.id);
      if (targetIndex < 0) {
        return sourceIndex < 0 ? items : items.filter((item) => item.id !== summary.id);
      }
      const next = items.filter((item) => item.id !== summary.id);
      const nextTargetIndex = next.findIndex((item) => item.id === target.id);
      next.splice(nextTargetIndex + (placement === 'after' ? 1 : 0), 0, summary);
      return next;
    };
    const documentChildren = Object.fromEntries(
      Object.entries(state.documentChildren).map(([parentKey, items]) => [
        parentKey,
        moveWithin(items),
      ]),
    );
    if (parentId) {
      documentChildren[parentId] = moveWithin(documentChildren[parentId] ?? []);
    }
    return {
      documents: moveWithin(state.documents),
      documentChildren,
      expandedDocumentIds: parentId
        ? new Set(state.expandedDocumentIds).add(parentId)
        : state.expandedDocumentIds,
    };
  };

  return {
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
      route.navigate(docsRoute(null, next), { replace: true });
    },

    navigateFromCommandPalette: async (path) => {
      if (!(await savePendingForCommandPalette())) return;
      set({ commandPaletteOpen: false });
      runtime.route.navigate(path, { replace: true });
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
          runtime.route.navigate(docsRoute(null, next), { replace: true });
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

      const previous = {
        documents: get().documents,
        documentChildren: get().documentChildren,
        expandedDocumentIds: get().expandedDocumentIds,
      };
      const source = findDocumentSummary(get(), document.id);
      if (!source) return;
      const optimisticSummary: DocumentSummary = { ...source, folderId, parentId };
      set({ moving: true });
      set((state) => applyMovedDocument(state, optimisticSummary, parentId));
      try {
        const updated = await api.moveDocument(document.id, folderId, parentId);
        updateActiveDocument(updated);
        const summary = toSummary(updated);
        set((state) => applyMovedDocument(state, summary, updated.parentId));
        void refreshWorkspace();
        if (updated.parentId) {
          void revealDocumentBranch(updated.parentId, {
            requireActive: false,
            expandDocument: true,
          });
        }
        feedback().message.success(folderId === null ? '文档已移到根目录' : '文档已移动');
      } catch (error) {
        set(previous);
        if (isUnauthorized(error)) {
          runtime.markUnauthenticated();
          return;
        }
        feedback().message.error(errorMessage(error, '移动文档失败'));
      } finally {
        set({ moving: false });
      }
    },

    reorderDocument: async (document, target, placement) => {
      if (get().moving || document.id === target.id) return;

      const previous = {
        documents: get().documents,
        documentChildren: get().documentChildren,
        expandedDocumentIds: get().expandedDocumentIds,
      };
      const source = findDocumentSummary(get(), document.id);
      if (!source) return;
      const optimisticSummary: DocumentSummary = {
        ...source,
        folderId: target.folderId,
        parentId: target.parentId,
      };
      set({ moving: true });
      set((state) =>
        applyReorderedDocument(state, optimisticSummary, target, placement, target.parentId),
      );
      try {
        const updated = await api.reorderDocument(document.id, target.id, placement);
        updateActiveDocument(updated);
        const summary = toSummary(updated);
        set((state) => applyReorderedDocument(state, summary, target, placement, updated.parentId));
        void refreshWorkspace();
        if (updated.parentId) {
          void revealDocumentBranch(updated.parentId, {
            requireActive: false,
            expandDocument: true,
          });
        }
      } catch (error) {
        set(previous);
        if (isUnauthorized(error)) {
          runtime.markUnauthenticated();
          return;
        }
        feedback().message.error(errorMessage(error, '调整文档顺序失败'));
      } finally {
        set({ moving: false });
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
  };
}
