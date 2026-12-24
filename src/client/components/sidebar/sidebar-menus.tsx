import type { MenuProps } from 'antd';
import {
  Copy,
  FileCode2,
  FileDown,
  FileText,
  Folder,
  LayoutTemplate,
  Pencil,
  Pin,
  Star,
  Trash2,
} from 'lucide-react';

import type { DocumentSummary } from '@/shared/types';
import { DOCUMENT_TEMPLATES } from '../../document-templates';

export function documentMenuItems(document: DocumentSummary): MenuProps['items'] {
  return [
    {
      key: 'rename',
      label: '重命名',
      icon: (
        <Pencil className="swan-icon-tone-violet" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    {
      key: 'duplicate',
      label: '创建副本',
      icon: <Copy className="swan-icon-tone-blue" aria-hidden="true" size={15} strokeWidth={1.8} />,
    },
    {
      key: 'move',
      label: '移动...',
      icon: (
        <Folder className="swan-icon-tone-blue" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    {
      key: 'export',
      label: '导出...',
      icon: (
        <FileDown className="swan-icon-tone-teal" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
      children: [
        { key: 'export-markdown', label: '导出 Markdown' },
        {
          key: 'export-html',
          label: '导出 HTML',
          icon: (
            <FileCode2
              className="swan-icon-tone-violet"
              aria-hidden="true"
              size={14}
              strokeWidth={1.8}
            />
          ),
        },
        { key: 'export-json', label: '导出雨燕文档文件' },
      ],
    },
    { type: 'divider' as const },
    {
      key: 'pin',
      label: document.pinned ? '取消置顶' : '置顶文档',
      icon: (
        <Pin
          className="swan-icon-tone-blue"
          aria-hidden="true"
          size={15}
          strokeWidth={1.8}
          fill={document.pinned ? 'currentColor' : 'none'}
        />
      ),
    },
    {
      key: 'favorite',
      label: document.favorite ? '取消收藏' : '收藏',
      icon: (
        <Star
          className="swan-icon-tone-amber"
          aria-hidden="true"
          size={15}
          strokeWidth={1.8}
          fill={document.favorite ? 'currentColor' : 'none'}
        />
      ),
    },
    { type: 'divider' as const },
    {
      key: 'delete',
      label: '删除',
      danger: true,
      icon: (
        <Trash2 className="swan-icon-tone-danger" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
  ];
}

/** 行内加号与语雀一致：点击打开创建菜单，而不是直接创建。 */
export function documentCreateMenuItems(): MenuProps['items'] {
  return [
    {
      key: 'create-child',
      label: '新建子文档',
      icon: (
        <FileText className="swan-icon-tone-blue" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    {
      key: 'template',
      label: '从模板新建',
      icon: (
        <LayoutTemplate
          className="swan-icon-tone-violet"
          aria-hidden="true"
          size={15}
          strokeWidth={1.8}
        />
      ),
      children: DOCUMENT_TEMPLATES.map((template) => ({
        key: `template:${template.id}`,
        label: template.name,
      })),
    },
    {
      key: 'import-child',
      label: '导入文档',
      icon: (
        <FileDown className="swan-icon-tone-teal" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
  ];
}
