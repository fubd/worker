import type { StoreContext } from './types';

import type { PublicId } from '@/shared/ids';
import type { DocumentSummary } from '@/shared/types';
import { api } from '../../api/client';
import { invalidateDocsRouteCache } from '../../docs-loader';
import { errorMessage, isUnauthorized } from '../../errors';
import {
  compareManualDocuments,
  docsRoute,
  insertDocumentInManualOrder,
  toSummary,
} from '../document-utils';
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
    presentCreatedDocument,
    updateActiveDocument,
  } = ctx.helpers;

  /** 新建/导入后的刷新延后到空闲时执行，避开编辑器首帧与自动保存竞争网络。 */
  const scheduleIdleRefresh = () => {
    const run = () => {
      void refreshWorkspace();
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 1_500 });
    } else {
      setTimeout(run, 300);
    }
  };

  return {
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
        // 目标分组优先用调用方传入；否则跟随当前路由的分组视图（空态/命令面板新建），
        // 避免在分组里新建的文档悄悄落到根目录。
        const routeFolder =
          runtime.route.folderScope === 'all' || runtime.route.folderScope === 'unfiled'
            ? null
            : runtime.route.folderScope;
        const folderId =
          targetFolderId !== undefined
            ? targetFolderId
            : parent
              ? (parent.folderId ?? null)
              : routeFolder;
        const document = await api.createDocument('无标题文档', folderId, parent?.id ?? null);
        const summary = toSummary(document);
        const hadParentChildren = parent ? get().documentChildren[parent.id] !== undefined : true;
        set((state) => {
          const additions: DocumentSummary[] = [];
          const current = state.activeDocument;
          // 在分组里新建时，当前文档若不在列表里（如从搜索结果进入），一并放进该分组
          if (
            !parent &&
            folderId &&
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
          // 与 Worker 的 manual 排序保持一致（置顶 > 收藏 > sort_order），
          // 不能简单 prepend：否则新建的普通文档会先出现在置顶文档之上，刷新后再跳走。
          // 子文档只进入父节点的 children 缓存；documents 始终是顶层列表。
          const documents = parent
            ? state.documents
            : insertDocumentInManualOrder(state.documents, summary);
          for (const addition of additions) documents.unshift(addition);
          const documentChildren: Record<PublicId, DocumentSummary[]> = {
            ...state.documentChildren,
          };
          const key = parent?.id ?? folderId;
          if (key) {
            documentChildren[key] = insertDocumentInManualOrder(
              documentChildren[key] ?? [],
              summary,
            );
          }
          const folders = folderId
            ? state.folders.map((folder) =>
                folder.id === folderId
                  ? { ...folder, documentCount: folder.documentCount + 1 }
                  : folder,
              )
            : state.folders;
          if (parent) {
            const incrementChildCount = (items: DocumentSummary[]) =>
              items.map((item) =>
                item.id === parent.id ? { ...item, childCount: item.childCount + 1 } : item,
              );
            for (const parentKey of Object.keys(documentChildren) as PublicId[]) {
              documentChildren[parentKey] = incrementChildCount(documentChildren[parentKey] ?? []);
            }
            return {
              documents: incrementChildCount(state.documents),
              documentChildren,
              folders,
              expandedDocumentIds: new Set(state.expandedDocumentIds).add(parent.id),
              documentModes: { ...state.documentModes, [document.id]: 'edit' },
            };
          }
          return {
            documents,
            documentChildren,
            folders,
            documentModes: { ...state.documentModes, [document.id]: 'edit' },
          };
        });
        if (parent && !hadParentChildren) {
          void loadDocumentChildren(parent.id).catch(() => {});
        }
        const nextSearch = searchParamsWithoutList();
        if (runtime.route.view === 'shared') nextSearch.set('view', 'shared');
        presentCreatedDocument(document, true, nextSearch);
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
          documents: insertDocumentInManualOrder(state.documents, toSummary(document)),
          documentModes: { ...state.documentModes, [document.id]: 'edit' },
        }));
        presentCreatedDocument(document, false);
        scheduleIdleRefresh();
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
          const folders = duplicate.folderId
            ? state.folders.map((folder) =>
                folder.id === duplicate.folderId
                  ? { ...folder, documentCount: folder.documentCount + 1 }
                  : folder,
              )
            : state.folders;
          const documentModes = { ...state.documentModes, [duplicate.id]: 'edit' };
          if (parentId) {
            const documentChildren: Record<PublicId, DocumentSummary[]> = {
              ...state.documentChildren,
              [parentId]: insertDocumentInManualOrder(
                state.documentChildren[parentId] ?? [],
                summary,
              ),
            };
            const incrementChildCount = (items: DocumentSummary[]) =>
              items.map((item) =>
                item.id === parentId ? { ...item, childCount: item.childCount + 1 } : item,
              );
            for (const key of Object.keys(documentChildren) as PublicId[]) {
              documentChildren[key] = incrementChildCount(documentChildren[key] ?? []);
            }
            return {
              documents: incrementChildCount(state.documents),
              documentChildren,
              folders,
              expandedDocumentIds: new Set(state.expandedDocumentIds).add(parentId),
              documentModes,
            };
          }
          return {
            documents: insertDocumentInManualOrder(state.documents, summary),
            folders,
            documentModes,
          };
        });
        if (parentId && !hadParentChildren) {
          void loadDocumentChildren(parentId).catch(() => {});
        }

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
        const allBefore = [...before.documents, ...Object.values(before.documentChildren).flat()];
        const decrementChildCount = (items: DocumentSummary[]) =>
          items.map((item) => {
            const removedChildren = [...deletedIds].filter(
              (id) => allBefore.find((doc) => doc.id === id)?.parentId === item.id,
            ).length;
            return removedChildren > 0 && item.childCount > 0
              ? { ...item, childCount: Math.max(0, item.childCount - removedChildren) }
              : item;
          });
        const remaining = decrementChildCount(
          before.documents.filter((item) => !deletedIds.has(item.id)),
        );
        set((state) => {
          const documentChildren = Object.fromEntries(
            Object.entries(state.documentChildren).map(([parentId, items]) => [
              parentId,
              decrementChildCount(items.filter((item) => !deletedIds.has(item.id))),
            ]),
          );
          for (const id of deletedIds) delete documentChildren[id];
          const expandedDocumentIds = new Set(state.expandedDocumentIds);
          for (const id of deletedIds) expandedDocumentIds.delete(id);
          return {
            documents: remaining,
            documentChildren,
            expandedDocumentIds,
            documentModes: [...deletedIds].reduce(omitMode, state.documentModes),
            hydratedDocument:
              state.hydratedDocument && deletedIds.has(state.hydratedDocument.id)
                ? null
                : state.hydratedDocument,
          };
        });

        if (isActive || (before.activeId !== null && deletedIds.has(before.activeId))) {
          const nextActiveId = remaining[0]?.id ?? null;
          set({ activeId: nextActiveId, activeDocument: null });
          const next = new URLSearchParams(runtime.route.searchParams);
          next.delete('id');
          runtime.route.navigate(docsRoute(nextActiveId, next), { replace: true });
        }
        scheduleIdleRefresh();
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
