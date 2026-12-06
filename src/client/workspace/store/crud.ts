import type { StoreContext } from './types';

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
  | 'restoreDocument'
  | 'permanentlyDeleteDocument'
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
        const nextSearch = searchParamsWithoutList();
        if (runtime.route.view === 'shared') nextSearch.set('view', 'shared');
        presentCreatedDocument(document, true, nextSearch);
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
