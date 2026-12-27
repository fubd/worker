import type { StoreContext } from './types';

import type { PublicId } from '@/shared/ids';
import { api } from '../../api/client';
import { invalidateDocsRouteCache } from '../../docs-loader';
import { errorMessage, isUnauthorized } from '../../errors';
import { compareManualDocuments, docsRoute, toSummary } from '../document-utils';
import { addSummaryToTree, findDocumentSummary, removeSummariesFromTree } from './tree';
import type { WorkspaceState } from './types';

export function createCrudSlice(
  ctx: StoreContext,
): Pick<
  WorkspaceState,
  | 'createDocument'
  | 'importDocument'
  | 'duplicateDocument'
  | 'deleteDocument'
  | 'toggleFavorite'
  | 'togglePinned'
  | 'refreshWorkspace'
> {
  const { set, get, runtime } = ctx;
  const {
    feedback,
    hasUnsavedChanges,
    omitMode,
    searchParamsWithoutList,
    patchDocumentSummaries,
    refreshWorkspace,
    loadDocumentChildren,
    invalidateDocumentChildren,
    presentCreatedDocument,
    updateActiveDocument,
  } = ctx.helpers;

  return {
    createDocument: async (parent = null) => {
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
        const document = await api.createDocument('无标题文档', parent?.id ?? null);
        const summary = toSummary(document);
        const hadParentChildren = parent ? get().documentChildren[parent.id] !== undefined : true;
        set((state) => {
          const nextTree = addSummaryToTree(state, summary, parent?.id ?? null);
          return {
            ...nextTree,
            expandedDocumentIds: parent
              ? new Set(state.expandedDocumentIds).add(parent.id)
              : state.expandedDocumentIds,
            documentModes: { ...state.documentModes, [document.id]: 'edit' },
          };
        });
        invalidateDocumentChildren(parent?.id ?? null);
        if (parent && !hadParentChildren) {
          void loadDocumentChildren(parent.id).catch(() => {});
        }
        const nextSearch = searchParamsWithoutList();
        if (runtime.route.view === 'shared') nextSearch.set('view', 'shared');
        presentCreatedDocument(document, true, nextSearch);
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
        const parentId = input.parentId ?? get().importParentId;
        const document = await api.importDocument({ ...input, parentId });
        const summary = toSummary(document);
        const hadParentChildren = parentId ? get().documentChildren[parentId] !== undefined : true;
        set((state) => {
          const nextTree = addSummaryToTree(state, summary, parentId);
          return {
            ...nextTree,
            expandedDocumentIds: parentId
              ? new Set(state.expandedDocumentIds).add(parentId)
              : state.expandedDocumentIds,
            documentModes: { ...state.documentModes, [document.id]: 'edit' },
          };
        });
        invalidateDocumentChildren(parentId);
        if (parentId && !hadParentChildren) {
          void loadDocumentChildren(parentId).catch(() => {});
        }
        presentCreatedDocument(document, false);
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
        const summary = toSummary(duplicate);
        const parentId = duplicate.parentId;
        const hadParentChildren = parentId ? get().documentChildren[parentId] !== undefined : true;
        set((state) => {
          const nextTree = addSummaryToTree(state, summary, parentId);
          return {
            ...nextTree,
            expandedDocumentIds: parentId
              ? new Set(state.expandedDocumentIds).add(parentId)
              : state.expandedDocumentIds,
            documentModes: { ...state.documentModes, [duplicate.id]: 'edit' },
          };
        });
        invalidateDocumentChildren(parentId);
        if (parentId && !hadParentChildren) {
          void loadDocumentChildren(parentId).catch(() => {});
        }

        const next = searchParamsWithoutList();
        presentCreatedDocument(duplicate, true, next);
        feedback().message.success('副本已创建');
      } catch (error) {
        if (isUnauthorized(error)) {
          runtime.markUnauthenticated();
          return;
        }
        feedback().message.error(errorMessage(error, '创建副本失败'));
      }
    },

    deleteDocument: async (document) => {
      if (get().deletingDocumentId !== null) return;
      const isActive = get().activeDocument?.id === document.id;
      if (isActive && get().saveState === 'conflict') {
        feedback().message.error('请先重新加载最新内容，再继续操作');
        return;
      }

      set({ deletingDocumentId: document.id });
      try {
        if (isActive && runtime.savePromise) await runtime.savePromise;
        const response = await api.deleteDocument(document.id);
        const deletedIds = new Set<PublicId>(response.deletedIds ?? [document.id]);
        const before = get();
        const affectedParents = new Set<PublicId>();
        for (const deletedId of deletedIds) {
          const removed =
            findDocumentSummary(before, deletedId) ??
            (before.activeDocument?.id === deletedId ? before.activeDocument : null);
          if (removed?.parentId) affectedParents.add(removed.parentId);
        }
        const nextTree = removeSummariesFromTree(before, deletedIds);
        const remaining = nextTree.documents;
        set((state) => {
          const tree = removeSummariesFromTree(state, deletedIds);
          const expandedDocumentIds = new Set(state.expandedDocumentIds);
          for (const id of deletedIds) expandedDocumentIds.delete(id);
          return {
            ...tree,
            expandedDocumentIds,
            documentModes: [...deletedIds].reduce(omitMode, state.documentModes),
            hydratedDocument:
              state.hydratedDocument && deletedIds.has(state.hydratedDocument.id)
                ? null
                : state.hydratedDocument,
          };
        });
        for (const deletedId of deletedIds) invalidateDocumentChildren(deletedId);
        for (const parentId of affectedParents) invalidateDocumentChildren(parentId);

        if (isActive || (before.activeId !== null && deletedIds.has(before.activeId))) {
          const nextActiveId = remaining[0]?.id ?? null;
          set({ activeId: nextActiveId, activeDocument: null });
          const next = new URLSearchParams(runtime.route.searchParams);
          next.delete('id');
          runtime.route.navigate(docsRoute(nextActiveId, next), { replace: true });
        }
        feedback().message.success(
          deletedIds.size > 1 ? `已移入回收站，共 ${deletedIds.size} 篇文档` : '文档已移入回收站',
        );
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

    toggleFavorite: async (document) => {
      try {
        const updated = await api.setDocumentFavorite(document.id, !document.favorite);
        invalidateDocsRouteCache();
        invalidateDocumentChildren(updated.parentId);
        if (get().activeDocument?.id === updated.id) set({ activeDocument: updated });
        if (runtime.route.view === 'favorites' && !updated.favorite) {
          set((state) => ({
            documents: state.documents.filter((item) => item.id !== updated.id),
          }));
        } else {
          patchDocumentSummaries(updated);
          set((state) => ({
            documents: [...state.documents].sort(compareManualDocuments),
            documentChildren: Object.fromEntries(
              Object.entries(state.documentChildren).map(([parentId, items]) => [
                parentId,
                [...items].sort(compareManualDocuments),
              ]),
            ),
          }));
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
        invalidateDocsRouteCache();
        invalidateDocumentChildren(updated.parentId);
        updateActiveDocument(updated);
        set((state) => ({
          documents: [...state.documents].sort(compareManualDocuments),
          documentChildren: Object.fromEntries(
            Object.entries(state.documentChildren).map(([parentId, items]) => [
              parentId,
              [...items].sort(compareManualDocuments),
            ]),
          ),
        }));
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

    refreshWorkspace,
  };
}
