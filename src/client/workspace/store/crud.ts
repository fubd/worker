import type { StoreContext } from './types';

import type { PublicId } from '@/shared/ids';
import type { DocumentSummary } from '@/shared/types';
import { api } from '../../api/client';
import { invalidateDocsRouteCache } from '../../docs-loader';
import { errorMessage, isUnauthorized } from '../../errors';
import { docsRoute, toSummary } from '../document-utils';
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
    presentCreatedDocument,
    updateActiveDocument,
  } = ctx.helpers;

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
        const folderId = targetFolderId !== undefined ? targetFolderId : (parent?.folderId ?? null);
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
          const documents = [
            ...additions,
            ...state.documents.filter((item) => !additions.some(({ id }) => id === item.id)),
          ];
          const documentChildren: Record<PublicId, DocumentSummary[]> = {
            ...state.documentChildren,
          };
          const key = parent?.id ?? folderId;
          if (key) {
            documentChildren[key] = [
              summary,
              ...(documentChildren[key] ?? []).filter((item) => item.id !== summary.id),
            ];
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
              documents: incrementChildCount(documents),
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
          folders: duplicate.folderId
            ? state.folders.map((folder) =>
                folder.id === duplicate.folderId
                  ? { ...folder, documentCount: folder.documentCount + 1 }
                  : folder,
              )
            : state.folders,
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
        await api.deleteDocument(document.id);
        const before = get();
        const documentSummary =
          before.documents.find((item) => item.id === document.id) ??
          Object.values(before.documentChildren)
            .flat()
            .find((item) => item.id === document.id);
        const deletedParentId = documentSummary?.parentId ?? null;
        const remaining = before.documents.filter((item) => item.id !== document.id);
        const decrementChildCount = (items: DocumentSummary[]) =>
          items.map((item) =>
            item.id === deletedParentId && item.childCount > 0
              ? { ...item, childCount: item.childCount - 1 }
              : item,
          );
        set((state) => {
          const documentChildren = Object.fromEntries(
            Object.entries(state.documentChildren).map(([parentId, items]) => [
              parentId,
              decrementChildCount(items.filter((item) => item.id !== document.id)),
            ]),
          );
          // 被删除文档若是展开的父节点，移除其子树缓存并收起，避免留下旧子节点。
          delete documentChildren[document.id];
          const expandedDocumentIds = new Set(state.expandedDocumentIds);
          expandedDocumentIds.delete(document.id);
          return {
            documents: decrementChildCount(remaining),
            documentChildren,
            expandedDocumentIds,
            documentModes: omitMode(state.documentModes, document.id),
            hydratedDocument:
              state.hydratedDocument?.id === document.id ? null : state.hydratedDocument,
          };
        });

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
