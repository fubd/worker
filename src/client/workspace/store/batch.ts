import type { JSONContent } from '@tiptap/react';
import type { StoreContext } from './types';

import { api } from '../../api/client';
import { invalidateDocsRouteCache } from '../../docs-loader';
import { errorMessage, isUnauthorized } from '../document-utils';
import type { WorkspaceState } from './types';

export function createBatchSlice(
  ctx: StoreContext,
): Pick<
  WorkspaceState,
  | 'toggleDocumentSelection'
  | 'toggleSelectAllDocuments'
  | 'toggleSelectionMode'
  | 'clearDocumentSelection'
  | 'batchMoveDocuments'
  | 'batchFavoriteDocuments'
  | 'batchExportDocuments'
  | 'restoreBatchDocuments'
  | 'batchDeleteDocuments'
  | 'createCheckpoint'
  | 'restoreVersion'
  | 'createShareLink'
  | 'copyShareLink'
  | 'revokeShareLink'
> {
  const { set, get, runtime } = ctx;
  const {
    feedback,
    patchDocumentSummaries,
    refreshWorkspace,
    prepareBatchOperation,
    applyBatchDocumentResult,
    updateActiveDocument,
  } = ctx.helpers;

  return {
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
        invalidateDocsRouteCache();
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
          /* webpackChunkName: "batch-export" */ '../../batch-export'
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
      invalidateDocsRouteCache();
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
  };
}
