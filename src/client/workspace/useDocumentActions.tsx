import { App, Grid } from 'antd';
import { useShallow } from 'zustand/react/shallow';

import {
  copyMarkdown,
  displayTitle,
  downloadHtml,
  downloadJson,
  downloadMarkdown,
  documentWebUrl,
} from './document-utils';
import {
  buildDocumentActionItems,
  buildExportActionItems,
  buildShareActionItems,
} from './document-action-menus';
import { useWorkspaceStore } from './store';
import type { DocumentSummary } from '@/shared/types';
import { canCommentOnDocument, canManageDocumentMembers } from '../workspace-utils';

export function useDocumentActions({
  onOpenCollaborationDiagnostics,
}: {
  onOpenCollaborationDiagnostics: () => void;
}) {
  const { message, modal } = App.useApp();
  const screens = Grid.useBreakpoint();
  const compactActions = screens.sm === false;
  const ws = useWorkspaceStore(
    useShallow((state) => ({
      activeDocument: state.activeDocument,
      editor: state.editor,
      editorTitle: state.editorTitle,
      deletingDocumentId: state.deletingDocumentId,
      copyShareLink: state.copyShareLink,
      createShareLink: state.createShareLink,
      deleteDocument: state.deleteDocument,
      duplicateDocument: state.duplicateDocument,
      patch: state.patch,
      revokeShareLink: state.revokeShareLink,
    })),
  );
  const { activeDocument, editor, editorTitle } = ws;
  const owner = canManageDocumentMembers(activeDocument?.accessRole);
  const commenter = canCommentOnDocument(activeDocument?.accessRole);

  const requestDeleteDocument = (
    document: Pick<DocumentSummary, 'id' | 'title' | 'childCount'>,
  ) => {
    if (ws.deletingDocumentId !== null) return;
    const hasChildren = (document.childCount ?? 0) > 0;
    modal.confirm({
      title: hasChildren ? '将这篇文档及其子文档移入回收站？' : '将这篇文档移入回收站？',
      content: hasChildren
        ? `“${document.title}”下所有层级的子文档会一并移入回收站，之后可以在回收站整批恢复。`
        : document.title,
      okText: '移入回收站',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => ws.deleteDocument(document),
    });
  };

  const shareActionItems = buildShareActionItems(Boolean(activeDocument?.shareId));
  const exportActionItems = buildExportActionItems();
  const documentActionItems = buildDocumentActionItems({
    commenter,
    compactActions,
    exportActionItems,
    owner,
    shareActionItems,
  });

  const runDocumentAction = async (key: string) => {
    if (!activeDocument) return;

    if (key === 'copy-link') {
      try {
        await navigator.clipboard.writeText(documentWebUrl(activeDocument.id));
        message.success('文档链接已复制');
      } catch {
        message.error('复制链接失败，请稍后重试');
      }
      return;
    }

    if (key === 'create-share') {
      void ws.createShareLink();
      return;
    }

    if (key === 'copy-share' && activeDocument.shareId) {
      void ws.copyShareLink(activeDocument.shareId);
      return;
    }

    if (key === 'revoke-share') {
      ws.revokeShareLink();
      return;
    }

    if (key === 'copy-markdown' || key === 'export-markdown') {
      if (!editor) {
        message.warning('编辑器仍在加载，请稍后再试');
        return;
      }
      const hideLoading = message.loading('正在生成 Markdown...', 0);
      try {
        const title = displayTitle(editorTitle, activeDocument.title);
        if (key === 'copy-markdown') {
          await copyMarkdown(editor, title);
          message.success('Markdown 已复制');
        } else {
          await downloadMarkdown(editor, title);
          message.success('Markdown 已下载');
        }
      } catch (error) {
        message.error(
          key === 'copy-markdown' &&
            error instanceof Error &&
            error.message === 'clipboard_unavailable'
            ? '无法访问剪贴板，请允许剪贴板权限或改用导出 Markdown'
            : '生成 Markdown 失败',
        );
      } finally {
        hideLoading();
      }
      return;
    }

    if (key === 'export-html') {
      if (!editor) {
        message.warning('编辑器仍在加载，请稍后再试');
        return;
      }
      const title = displayTitle(editorTitle, activeDocument.title);
      downloadHtml(editor, title);
      message.success('HTML 已下载');
      return;
    }

    if (key === 'export-json') {
      if (!editor) {
        message.warning('编辑器仍在加载，请稍后再试');
        return;
      }
      const title = displayTitle(editorTitle, activeDocument.title);
      downloadJson(editor, title);
      message.success('雨燕文档文件已下载');
      return;
    }

    if (key === 'info') {
      ws.patch({ documentInfoOpen: true });
      return;
    }

    if (key === 'comments') {
      ws.patch({ commentsOpen: true, commentsFocusId: null });
      return;
    }

    if (key === 'members') {
      ws.patch({ membersOpen: true });
      return;
    }

    if (key === 'attachments') {
      ws.patch({ attachmentsOpen: true });
      return;
    }

    if (key === 'history') {
      ws.patch({ historyOpen: true });
      return;
    }

    if (key === 'collaboration-diagnostics') {
      onOpenCollaborationDiagnostics();
      return;
    }

    if (key === 'present') {
      ws.patch({
        presentationOpen: true,
        presentationPaged: false,
        presentationFontScale: 1,
        presentationPageIndex: 0,
      });
      return;
    }

    if (key === 'duplicate') {
      void ws.duplicateDocument();
      return;
    }

    if (key === 'print') {
      window.requestAnimationFrame(() => window.print());
      return;
    }

    if (key === 'delete') requestDeleteDocument(activeDocument);
  };

  return {
    requestDeleteDocument,
    documentActionItems,
    shareActionItems,
    runDocumentAction,
  };
}
