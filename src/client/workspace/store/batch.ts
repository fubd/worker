import type { JSONContent } from '@tiptap/react';
import type { StoreContext } from './types';

import { api } from '../../api/client';
import { invalidateDocsRouteCache } from '../../docs-loader';
import { errorMessage, isUnauthorized } from '../../errors';
import type { WorkspaceState } from './types';

export function createBatchSlice(
  ctx: StoreContext,
): Pick<
  WorkspaceState,
  'createCheckpoint' | 'restoreVersion' | 'createShareLink' | 'copyShareLink' | 'revokeShareLink'
> {
  const { set, get, runtime } = ctx;
  const { feedback, patchDocumentSummaries, updateActiveDocument } = ctx.helpers;

  return {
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
          hydratedDocument: { id: restored.id, data: restored },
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
        feedback().message.error('复制分享链接失败，请稍后重试');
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
