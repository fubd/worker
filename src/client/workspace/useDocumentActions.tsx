import { App, Grid, type MenuProps } from 'antd';
import { useShallow } from 'zustand/react/shallow';
import {
  Activity,
  ClipboardCopy,
  Clock3,
  Copy,
  Braces,
  FileCode2,
  FileDown,
  Info,
  Link2,
  Link2Off,
  MessageSquareText,
  Paperclip,
  Presentation,
  Printer,
  Share2,
  Trash2,
  UsersRound,
} from 'lucide-react';

import {
  copyMarkdown,
  displayTitle,
  downloadHtml,
  downloadJson,
  downloadMarkdown,
  documentWebUrl,
} from './document-utils';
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
      purgingId: state.purgingId,
      copyShareLink: state.copyShareLink,
      createShareLink: state.createShareLink,
      deleteDocument: state.deleteDocument,
      duplicateDocument: state.duplicateDocument,
      patch: state.patch,
      permanentlyDeleteDocument: state.permanentlyDeleteDocument,
      revokeShareLink: state.revokeShareLink,
    })),
  );
  const { activeDocument, editor, editorTitle } = ws;
  const owner = canManageDocumentMembers(activeDocument?.accessRole);
  const commenter = canCommentOnDocument(activeDocument?.accessRole);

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

  const shareActionItems: MenuProps['items'] = [
    {
      key: 'members',
      label: '成员与权限',
      icon: (
        <UsersRound
          className="swan-icon-tone-blue"
          aria-hidden="true"
          size={15}
          strokeWidth={1.8}
        />
      ),
    },
    { type: 'divider' },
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
  ];

  const exportActionItems: MenuProps['items'] = [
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
      label: '导出雨燕文档文件',
      icon: (
        <Braces className="swan-icon-tone-amber" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
  ];

  const documentActionItems: MenuProps['items'] = [
    ...(compactActions && owner
      ? [
          {
            key: 'share',
            label: '分享与权限',
            icon: (
              <Share2
                className="swan-icon-tone-teal"
                aria-hidden="true"
                size={15}
                strokeWidth={1.8}
              />
            ),
            children: shareActionItems,
          },
        ]
      : []),
    ...(!owner
      ? [
          {
            key: 'copy-link',
            label: '复制文档链接',
            icon: (
              <Link2
                className="swan-icon-tone-blue"
                aria-hidden="true"
                size={15}
                strokeWidth={1.8}
              />
            ),
          },
        ]
      : []),
    ...(compactActions
      ? [
          {
            key: 'present',
            label: '演示',
            icon: (
              <Presentation
                className="swan-icon-tone-violet"
                aria-hidden="true"
                size={15}
                strokeWidth={1.8}
              />
            ),
          },
        ]
      : []),
    ...(compactActions && commenter
      ? [
          {
            key: 'comments',
            label: '页面评论',
            icon: (
              <MessageSquareText
                className="swan-icon-tone-blue"
                aria-hidden="true"
                size={15}
                strokeWidth={1.8}
              />
            ),
          },
        ]
      : []),
    {
      key: 'info',
      label: '文档信息',
      icon: (
        <Info className="swan-icon-tone-violet" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    {
      key: 'history',
      label: '版本历史',
      icon: (
        <Clock3 className="swan-icon-tone-teal" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    ...(owner
      ? [
          {
            key: 'collaboration-diagnostics',
            label: '实时协作状态',
            icon: (
              <Activity
                className="swan-icon-tone-teal"
                aria-hidden="true"
                size={15}
                strokeWidth={1.8}
              />
            ),
          },
        ]
      : []),
    {
      key: 'attachments',
      label: '附件',
      icon: (
        <Paperclip className="swan-icon-tone-teal" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    {
      key: 'export',
      label: '导出',
      icon: (
        <FileDown className="swan-icon-tone-teal" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
      children: exportActionItems,
    },
    ...(owner
      ? [
          {
            key: 'duplicate',
            label: '创建副本',
            icon: (
              <Copy
                className="swan-icon-tone-blue"
                aria-hidden="true"
                size={15}
                strokeWidth={1.8}
              />
            ),
          },
        ]
      : []),
    {
      key: 'print',
      label: '打印',
      icon: (
        <Printer className="swan-icon-tone-slate" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    ...(owner
      ? [
          { type: 'divider' as const },
          {
            key: 'delete',
            label: '移入回收站',
            danger: true,
            icon: (
              <Trash2
                className="swan-icon-tone-danger"
                aria-hidden="true"
                size={15}
                strokeWidth={1.8}
              />
            ),
          },
        ]
      : []),
  ];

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
      } catch {
        message.error('生成 Markdown 失败');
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
      ws.patch({ presentationOpen: true });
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
    requestPermanentDelete,
    documentActionItems,
    shareActionItems,
    runDocumentAction,
  };
}
