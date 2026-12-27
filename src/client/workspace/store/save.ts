import type { JSONContent } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import type { StoreContext } from './types';

import { api } from '../../api/client';
import { ApiError } from '../../api/client';
import { invalidateDocsRouteCache } from '../../docs-loader';
import { errorMessage, isUnauthorized } from '../../errors';
import type { WorkspaceState } from './types';
import type { DocumentRecord } from '@/shared/types';
import { canEditDocument } from '../../workspace-utils';

function editorContent(
  editor: Editor,
): Pick<DocumentRecord, 'content' | 'contentHtml' | 'contentText'> {
  return {
    content: editor.getJSON() as Record<string, unknown>,
    contentHtml: editor.getHTML(),
    contentText: editor.getText(),
  };
}

export function createSaveSlice(
  ctx: StoreContext,
): Pick<
  WorkspaceState,
  | 'markDirty'
  | 'saveDocument'
  | 'savePendingChanges'
  | 'reloadActiveDocument'
  | 'changeTitle'
  | 'enterEditMode'
  | 'finishEditing'
  | 'syncEditorContent'
> {
  const { set, get, runtime } = ctx;
  const {
    feedback,
    hasUnsavedChanges,
    clearSaveTimer,
    omitMode,
    scheduleSave,
    patchDocumentSummaries,
  } = ctx.helpers;

  return {
    markDirty: () => {
      set((state) => ({
        revision: state.revision + 1,
        saveState:
          state.saveState === 'saving' || state.saveState === 'conflict'
            ? state.saveState
            : 'dirty',
      }));
      scheduleSave();
    },

    saveDocument: async () => {
      const pending = runtime.savePromise;
      if (pending) {
        if (runtime.saveDocumentId === get().activeDocument?.id) return pending;
        if (!(await pending)) return false;
        return get().saveDocument();
      }
      const document = get().activeDocument;
      const editor = get().editor;
      if (!document || !editor || !canEditDocument(document.accessRole)) return false;
      runtime.saveDocumentId = document.id;

      const revision = get().revision;
      clearSaveTimer();
      set({ saveQueued: false, saveState: 'saving' });

      const task = (async () => {
        try {
          const collaborative = Boolean(editor.storage?.collaboration);
          const savedBody = collaborative ? null : editorContent(editor);
          const localBody = collaborative ? editorContent(editor) : savedBody;
          const savedTitle = get().editorTitle.trim() || '无标题文档';
          const updated = await api.updateDocument(document.id, {
            version: document.version,
            title: savedTitle,
            ...(collaborative ? { collaboration: true } : {}),
            ...(savedBody ?? {}),
          });

          invalidateDocsRouteCache();
          patchDocumentSummaries(updated);

          if (get().activeId === document.id) {
            const typedTitle = get().editorTitle.trim() || '无标题文档';
            const current = {
              ...updated,
              title: typedTitle,
              ...(localBody ?? {}),
            };
            // 保存期间又有输入时保留服务端那份作为基线，避免把未保存的内容当成已加载
            const baseline = get().revision > revision ? updated : current;
            const dirty = get().revision > revision;
            set({
              activeDocument: current,
              hydratedDocument: { id: baseline.id, data: baseline },
              editorTitle: typedTitle,
              savedRevision: revision,
              saveState: dirty ? 'dirty' : 'saved',
            });
            patchDocumentSummaries(current);
            if (dirty) scheduleSave();
          }
          return true;
        } catch (error) {
          if (isUnauthorized(error)) {
            runtime.markUnauthenticated();
            return false;
          }
          if (get().activeId === document.id) {
            set({
              saveState: error instanceof ApiError && error.status === 409 ? 'conflict' : 'error',
            });
          }
          return false;
        }
      })();

      runtime.savePromise = task;
      try {
        return await task;
      } finally {
        if (runtime.savePromise === task) {
          runtime.savePromise = null;
          runtime.saveDocumentId = null;
        }
      }
    },

    savePendingChanges: async () => {
      while (hasUnsavedChanges(get())) {
        const saved = await get().saveDocument();
        if (!saved) return false;
      }
      return true;
    },

    reloadActiveDocument: async () => {
      const activeId = get().activeId;
      if (!activeId) return;
      set({ editorLoading: true });
      try {
        const document = await api.getDocument(activeId);
        const editor = get().editor;
        set({
          activeDocument: document,
          hydratedDocument: { id: document.id, data: document },
          editorTitle: document.title,
          revision: 0,
          savedRevision: 0,
          saveState: 'idle',
        });
        if (editor && !editor.storage?.collaboration) {
          editor.commands.setContent(document.content as JSONContent, { emitUpdate: false });
        }
        feedback().message.success('已加载其他页面的最新版本');
      } catch (error) {
        if (isUnauthorized(error)) {
          runtime.markUnauthenticated();
          return;
        }
        feedback().message.error(errorMessage(error, '重新加载失败'));
      } finally {
        set({ editorLoading: false });
      }
    },

    changeTitle: (value) => {
      invalidateDocsRouteCache();
      const current = get().activeDocument;
      const title = value.trim() || '无标题文档';
      set((state) => ({
        editorTitle: value,
        documents: state.documents.map((document) =>
          current && document.id === current.id ? { ...document, title } : document,
        ),
        documentChildren: Object.fromEntries(
          Object.entries(state.documentChildren).map(([parentId, items]) => [
            parentId,
            items.map((item) => (current && item.id === current.id ? { ...item, title } : item)),
          ]),
        ),
        activeDocument: current ? { ...current, title } : current,
        hydratedDocument:
          state.hydratedDocument && current && state.hydratedDocument.id === current.id
            ? {
                id: current.id,
                data: { ...state.hydratedDocument.data, title },
              }
            : state.hydratedDocument,
      }));
      get().markDirty();
    },

    enterEditMode: () => {
      if (get().saveState === 'conflict') {
        feedback().message.error('请先重新加载最新内容，再继续操作');
        return;
      }
      const document = get().activeDocument;
      if (!document || !canEditDocument(document.accessRole)) return;
      set((state) => ({ documentModes: { ...state.documentModes, [document.id]: 'edit' } }));
    },

    syncEditorContent: () => {
      const editor = get().editor;
      const document = get().activeDocument;
      if (!editor || !document) return;
      const updated = { ...document, ...editorContent(editor) };
      set((state) => ({
        activeDocument: updated,
        hydratedDocument:
          state.hydratedDocument?.id === document.id
            ? { id: document.id, data: updated }
            : state.hydratedDocument,
      }));
      patchDocumentSummaries(updated);
    },

    finishEditing: async () => {
      if (get().saveState === 'conflict') {
        feedback().message.error('请先重新加载最新内容，再继续操作');
        return;
      }
      const saved = await get().savePendingChanges();
      if (!saved) {
        feedback().message.error('保存失败，暂时无法退出编辑模式');
        return;
      }
      const document = get().activeDocument;
      if (document) {
        get().syncEditorContent();
        set((state) => ({
          documentModes: omitMode(state.documentModes, document.id),
          createdDocumentId: null,
        }));
      }
    },
  };
}
