import { App, Button, type MenuProps } from 'antd';
import { useShallow } from 'zustand/react/shallow';
import {
  ClipboardCopy,
  Clock3,
  Copy,
  Braces,
  FileCode2,
  FileDown,
  Info,
  Link2,
  Link2Off,
  Paperclip,
  Pin,
  Printer,
  Share2,
  Star,
  Trash2,
} from 'lucide-react';

import {
  copyMarkdown,
  displayTitle,
  downloadHtml,
  downloadJson,
  downloadMarkdown,
} from './document-utils';
import { useWorkspaceStore } from './store';
import type { PublicId } from '@/shared/ids';
import type { DocumentSummary } from '@/shared/types';

export function useDocumentActions() {
  const { message, modal, notification } = App.useApp();
  const ws = useWorkspaceStore(
    useShallow((state) => ({
      activeDocument: state.activeDocument,
      editor: state.editor,
      editorTitle: state.editorTitle,
      batchBusy: state.batchBusy,
      deletingDocumentId: state.deletingDocumentId,
      purgingId: state.purgingId,
      batchDeleteDocuments: state.batchDeleteDocuments,
      copyShareLink: state.copyShareLink,
      createShareLink: state.createShareLink,
      deleteDocument: state.deleteDocument,
      duplicateDocument: state.duplicateDocument,
      patch: state.patch,
      permanentlyDeleteDocument: state.permanentlyDeleteDocument,
      restoreBatchDocuments: state.restoreBatchDocuments,
      revokeShareLink: state.revokeShareLink,
      toggleFavorite: state.toggleFavorite,
      togglePinned: state.togglePinned,
    })),
  );
  const { activeDocument, editor, editorTitle } = ws;

  const requestDeleteDocument = (document: Pick<DocumentSummary, 'id' | 'title'>) => {
    if (ws.deletingDocumentId !== null) return;
    modal.confirm({
      title: '将这篇文档移入回收站？',
      content: document.title,
      okText: '移入回收站',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => ws.deleteDocument(document),
    });
  };

  const requestBatchDelete = (ids: PublicId[]) => {
    if (ws.batchBusy || ids.length === 0) return;
    modal.confirm({
      title: `将 ${ids.length} 篇文档移入回收站？`,
      content: '删除后仍可在通知中撤销，或稍后从回收站恢复。',
      okText: '移入回收站',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        const count = await ws.batchDeleteDocuments(ids);
        if (count === null) return;
        if (count === 0) {
          message.info('所选文档已不在当前列表中');
          return;
        }

        const notificationKey = `batch-delete-${Date.now()}`;
        notification.info({
          key: notificationKey,
          message: `已将 ${count} 篇文档移入回收站`,
          description: '可以在通知消失前撤销。',
          duration: 8,
          btn: (
            <Button
              size="small"
              onClick={() => {
                notification.destroy(notificationKey);
                void ws.restoreBatchDocuments(ids);
              }}
            >
              撤销
            </Button>
          ),
        });
      },
    });
  };

  const requestPermanentDelete = (document: DocumentSummary) => {
    if (ws.purgingId !== null) return;
    modal.confirm({
      title: '永久删除这篇文档？',
      content: `“${document.title}”及其历史版本、附件都会被删除，无法恢复。`,
      okText: '永久删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => ws.permanentlyDeleteDocument(document),
    });
  };

  const documentActionItems: MenuProps['items'] = [
    {
      key: 'pin',
      label: activeDocument?.pinned ? '取消置顶' : '置顶文档',
      icon: (
        <Pin
          className="swan-icon-tone-blue"
          aria-hidden="true"
          size={15}
          strokeWidth={1.8}
          fill={activeDocument?.pinned ? 'currentColor' : 'none'}
        />
      ),
    },
    {
      key: 'favorite',
      label: activeDocument?.favorite ? '取消收藏' : '收藏文档',
      icon: (
        <Star
          className="swan-icon-tone-amber"
          aria-hidden="true"
          size={15}
          strokeWidth={1.8}
          fill={activeDocument?.favorite ? 'currentColor' : 'none'}
        />
      ),
    },
    {
      key: 'copy-link',
      label: '复制文档链接',
      icon: (
        <Link2 className="swan-icon-tone-blue" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    ...(activeDocument?.shareId
      ? [
          {
            key: 'copy-share',
            label: '复制只读分享链接',
            icon: (
              <Share2
                className="swan-icon-tone-teal"
                aria-hidden="true"
                size={15}
                strokeWidth={1.8}
              />
            ),
          },
          {
            key: 'revoke-share',
            label: '停止分享',
            icon: (
              <Link2Off
                className="swan-icon-tone-rose"
                aria-hidden="true"
                size={15}
                strokeWidth={1.8}
              />
            ),
          },
        ]
      : [
          {
            key: 'create-share',
            label: '创建只读分享',
            icon: (
              <Share2
                className="swan-icon-tone-teal"
                aria-hidden="true"
                size={15}
                strokeWidth={1.8}
              />
            ),
          },
        ]),
    {
      key: 'copy-markdown',
      label: '复制 Markdown',
      icon: (
        <ClipboardCopy
          className="swan-icon-tone-blue"
          aria-hidden="true"
          size={15}
          strokeWidth={1.8}
        />
      ),
    },
    {
      key: 'export-markdown',
      label: '导出 Markdown',
      icon: (
        <FileDown className="swan-icon-tone-teal" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    {
      key: 'export-html',
      label: '导出 HTML',
      icon: (
        <FileCode2
          className="swan-icon-tone-violet"
          aria-hidden="true"
          size={15}
          strokeWidth={1.8}
        />
      ),
    },
    {
      key: 'export-json',
      label: '导出 JSON',
      icon: (
        <Braces className="swan-icon-tone-amber" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    { type: 'divider' },
    {
      key: 'info',
      label: '文档信息',
      icon: (
        <Info className="swan-icon-tone-violet" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    {
      key: 'attachments',
      label: '附件',
      icon: (
        <Paperclip className="swan-icon-tone-teal" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    {
      key: 'history',
      label: '版本历史',
      icon: (
        <Clock3 className="swan-icon-tone-teal" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    {
      key: 'duplicate',
      label: '创建副本',
      icon: <Copy className="swan-icon-tone-blue" aria-hidden="true" size={15} strokeWidth={1.8} />,
    },
    {
      key: 'print',
      label: '打印',
      icon: (
        <Printer className="swan-icon-tone-slate" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    { type: 'divider' },
    {
      key: 'delete',
      label: '移入回收站',
      danger: true,
      icon: (
        <Trash2 className="swan-icon-tone-danger" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
  ];

  const runDocumentAction = async (key: string) => {
    if (!activeDocument || !editor) return;

    if (key === 'copy-link') {
      const url = new URL(window.location.href);
      url.searchParams.delete('view');
      url.searchParams.delete('q');
      url.searchParams.delete('id');
      url.pathname = `/docs/${activeDocument.id}`;
      try {
        await navigator.clipboard.writeText(url.toString());
        message.success('文档链接已复制');
      } catch {
        message.error('复制链接失败，请检查浏览器权限');
      }
      return;
    }

    if (key === 'pin') {
      void ws.togglePinned(activeDocument);
      return;
    }

    if (key === 'favorite') {
      void ws.toggleFavorite(activeDocument);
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
      } catch {
        message.error('生成 Markdown 失败');
      } finally {
        hideLoading();
      }
      return;
    }

    if (key === 'export-html') {
      const title = displayTitle(editorTitle, activeDocument.title);
      downloadHtml(editor, title);
      message.success('HTML 已下载');
      return;
    }

    if (key === 'export-json') {
      const title = displayTitle(editorTitle, activeDocument.title);
      downloadJson(editor, title);
      message.success('JSON 已下载');
      return;
    }

    if (key === 'info') {
      ws.patch({ documentInfoOpen: true });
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
    requestBatchDelete,
    requestPermanentDelete,
    documentActionItems,
    runDocumentAction,
  };
}
