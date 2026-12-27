import type { PublicId } from '@/shared/ids';
import type { StoreContext, WorkspaceState } from './types';

import { SEARCH_DELAY_MS } from './context';
import { api } from '../../api/client';
import { invalidateDocsRouteCache } from '../../docs-loader';
import { errorMessage, isUnauthorized } from '../../errors';
import { docsRoute, toSummary } from '../document-utils';
import {
  addSummaryToTree,
  findDocumentSummary,
  moveSummaryInTree,
  reorderSummaryInTree,
} from './tree';

/**
 * 文档树的移动/排序/重命名/副本与搜索动作。
 * 所有对 documents/documentChildren 的变更都调用 tree.ts 的纯函数，
 * 不在 slice 内重复手写父子列表与 childCount 更新。
 */
export function createOrderingSlice(
  ctx: StoreContext,
): Pick<
  WorkspaceState,
  | 'navigateFromCommandPalette'
  | 'createFromCommandPalette'
  | 'moveDocument'
  | 'renameDocument'
  | 'duplicateDocumentById'
  | 'reorderDocument'
  | 'changeSearch'
> {
  const { set, get, runtime } = ctx;
  const {
    feedback,
    revealDocumentBranch,
    savePendingForCommandPalette,
    presentCreatedDocument,
    searchParamsWithoutList,
    updateActiveDocument,
    loadDocumentChildren,
    invalidateDocumentChildren,
  } = ctx.helpers;

  const expandParent = (state: WorkspaceState, parentId: PublicId | null) =>
    parentId ? new Set(state.expandedDocumentIds).add(parentId) : state.expandedDocumentIds;

  const applySortOrderUpdates = (
    tree: Pick<WorkspaceState, 'documents' | 'documentChildren'>,
    updates: NonNullable<Awaited<ReturnType<typeof api.reorderDocument>>['sortOrderUpdates']>,
  ) => {
    const sortOrders = new Map(updates.map((update) => [update.id, update.sortOrder]));
    const patchItems = (items: WorkspaceState['documents']) =>
      items.map((item) => {
        const sortOrder = sortOrders.get(item.id);
        return sortOrder === undefined ? item : { ...item, sortOrder };
      });
    return {
      documents: patchItems(tree.documents),
      documentChildren: Object.fromEntries(
        Object.entries(tree.documentChildren).map(([parentId, items]) => [
          parentId,
          patchItems(items),
        ]),
      ),
    };
  };

  return {
    navigateFromCommandPalette: async (path) => {
      if (!(await savePendingForCommandPalette())) return;
      set({ commandPaletteOpen: false });
      runtime.route.navigate(path, { replace: true });
    },
    createFromCommandPalette: async () => {
      set({ commandPaletteOpen: false });
      if (await savePendingForCommandPalette()) await get().createDocument();
    },

    moveDocument: async (document, parentId) => {
      if (get().moving) return;
      const source = findDocumentSummary(get(), document.id);
      if (!source || source.parentId === parentId) return;
      const previous = {
        documents: get().documents,
        documentChildren: get().documentChildren,
        expandedDocumentIds: get().expandedDocumentIds,
      };
      const targetParentWasLoaded =
        parentId === null || get().documentChildren[parentId] !== undefined;
      const sourceParentId = source.parentId;
      const optimisticSummary = { ...source, parentId };
      set({ moving: true });
      set((state) => ({
        ...moveSummaryInTree(state, optimisticSummary, parentId),
        expandedDocumentIds: expandParent(state, parentId),
      }));
      invalidateDocumentChildren(sourceParentId);
      invalidateDocumentChildren(parentId);
      try {
        const updated = await api.moveDocument(document.id, parentId);
        updateActiveDocument(updated);
        set((state) => ({
          ...moveSummaryInTree(state, toSummary(updated), updated.parentId),
          expandedDocumentIds: expandParent(state, updated.parentId),
        }));
        invalidateDocumentChildren(updated.parentId);
        invalidateDocsRouteCache();
        if (updated.parentId) {
          // 目标父级此前未加载时，乐观插入只放了被移动节点；必须重新拉取完整子树，
          // 否则目标父级原有的其他子文档会从侧栏消失。
          if (!targetParentWasLoaded) {
            void loadDocumentChildren(updated.parentId).catch(() => {});
          }
          void revealDocumentBranch(updated.parentId, {
            requireActive: false,
            expandDocument: true,
          });
        }
        feedback().message.success(parentId === null ? '文档已移到根目录' : '文档已移动');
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

    renameDocument: async (document, rawTitle) => {
      const title = rawTitle.trim() || '无标题文档';
      const current = findDocumentSummary(get(), document.id);
      if (!current || current.title === title) return;
      if (get().activeDocument?.id === document.id) {
        const saved = await get().savePendingChanges();
        if (!saved) {
          feedback().message.error('当前文档保存失败，请重试后再重命名');
          return;
        }
      }
      try {
        // 保存未落盘内容会推进版本号，重命名必须使用保存后的最新版本。
        const latest = findDocumentSummary(get(), document.id) ?? current;
        const updated = await api.updateDocument(document.id, {
          version: latest.version,
          title,
        });
        updateActiveDocument(updated);
        if (get().activeDocument?.id === updated.id) set({ editorTitle: updated.title });
        feedback().message.success('已重命名');
      } catch (error) {
        if (isUnauthorized(error)) {
          runtime.markUnauthenticated();
          return;
        }
        feedback().message.error(errorMessage(error, '重命名失败'));
      }
    },

    duplicateDocumentById: async (document) => {
      if (get().saveState === 'conflict') return;
      if (get().activeDocument?.id === document.id) {
        const saved = await get().savePendingChanges();
        if (!saved) {
          feedback().message.error('当前文档保存失败，请重试后再创建副本');
          return;
        }
      }
      try {
        const duplicate = await api.duplicateDocument(document.id);
        const summary = toSummary(duplicate);
        const parentId = duplicate.parentId;
        const hadParentChildren = parentId ? get().documentChildren[parentId] !== undefined : true;
        set((state) => ({
          ...addSummaryToTree(state, summary, parentId),
          expandedDocumentIds: expandParent(state, parentId),
          documentModes: { ...state.documentModes, [duplicate.id]: 'edit' },
        }));
        invalidateDocumentChildren(parentId);
        if (parentId && !hadParentChildren) {
          void loadDocumentChildren(parentId).catch(() => {});
        }
        const next = searchParamsWithoutList();
        if (runtime.route.view === 'shared') next.set('view', 'shared');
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

    reorderDocument: async (document, target, placement) => {
      if (get().moving || document.id === target.id) return;
      const source = findDocumentSummary(get(), document.id);
      if (!source) return;
      const previous = {
        documents: get().documents,
        documentChildren: get().documentChildren,
        expandedDocumentIds: get().expandedDocumentIds,
      };
      const targetParentId = target.parentId;
      const targetParentWasLoaded =
        targetParentId === null || get().documentChildren[targetParentId] !== undefined;
      const sourceParentId = source.parentId;
      const optimisticSummary = { ...source, parentId: targetParentId };
      set({ moving: true });
      set((state) => ({
        ...reorderSummaryInTree(state, optimisticSummary, target.id, placement, targetParentId),
        expandedDocumentIds: expandParent(state, targetParentId),
      }));
      invalidateDocumentChildren(sourceParentId);
      invalidateDocumentChildren(targetParentId);
      try {
        const updated = await api.reorderDocument(document.id, target.id, placement);
        updateActiveDocument(updated);
        set((state) => {
          const reordered = reorderSummaryInTree(
            state,
            toSummary(updated),
            target.id,
            placement,
            updated.parentId,
          );
          return {
            ...(updated.sortOrderUpdates
              ? applySortOrderUpdates(reordered, updated.sortOrderUpdates)
              : reordered),
            expandedDocumentIds: expandParent(state, updated.parentId),
          };
        });
        invalidateDocumentChildren(updated.parentId);
        invalidateDocsRouteCache();
        if (updated.parentId) {
          if (!targetParentWasLoaded) {
            void loadDocumentChildren(updated.parentId).catch(() => {});
          }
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
