import type { MenuProps } from 'antd';
import {
  Activity,
  Braces,
  ClipboardCopy,
  Clock3,
  Copy,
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

export function buildShareActionItems(hasShareLink: boolean): MenuProps['items'] {
  return [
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
    ...(hasShareLink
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
}

export function buildExportActionItems(): MenuProps['items'] {
  return [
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
}

export function buildDocumentActionItems({
  commenter,
  compactActions,
  exportActionItems,
  owner,
  shareActionItems,
}: {
  commenter: boolean;
  compactActions: boolean;
  exportActionItems: MenuProps['items'];
  owner: boolean;
  shareActionItems: MenuProps['items'];
}): MenuProps['items'] {
  return [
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
}
