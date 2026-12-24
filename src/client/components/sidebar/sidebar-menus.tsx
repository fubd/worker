import type { MenuProps } from 'antd';
import { Folder, Pin, Plus, Star, Trash2 } from 'lucide-react';

import type { DocumentSummary } from '@/shared/types';
import { isDocumentInSubtree } from '../../workspace/document-utils';

export function documentMoveTargets(
  documents: DocumentSummary[],
  allChildDocuments: DocumentSummary[],
  document: DocumentSummary,
  allMoveTargets?: DocumentSummary[] | null,
): Array<{ key: string; label: string }> {
  const pool = [...documents, ...allChildDocuments];
  const candidates = allMoveTargets ?? pool;
  const targets = [
    ...(document.parentId === null ? [] : [{ key: 'move:none', label: '根目录' }]),
    ...candidates
      .filter(
        (target) =>
          target.id !== document.id &&
          target.id !== document.parentId &&
          !isDocumentInSubtree(pool, document.id, target.id),
      )
      .map((target) => ({
        key: `move:${target.id}`,
        label: target.ancestorTitles?.length
          ? [...target.ancestorTitles, target.title].join(' / ')
          : target.title,
      })),
  ];
  return targets;
}

export function documentMenuItems(
  documents: DocumentSummary[],
  allChildDocuments: DocumentSummary[],
  document: DocumentSummary,
  allMoveTargets?: DocumentSummary[] | null,
): MenuProps['items'] {
  const moveTargets = documentMoveTargets(documents, allChildDocuments, document, allMoveTargets);

  return [
    {
      key: 'create-child',
      label: '新建子文档',
      icon: <Plus className="swan-icon-tone-blue" aria-hidden="true" size={15} strokeWidth={1.8} />,
    },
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
    ...(moveTargets.length
      ? [
          {
            key: 'move',
            label: '移动到',
            icon: (
              <Folder
                className="swan-icon-tone-blue"
                aria-hidden="true"
                size={15}
                strokeWidth={1.8}
              />
            ),
            children: moveTargets,
          },
          { type: 'divider' as const },
        ]
      : []),
    {
      key: 'delete',
      label: '移入回收站',
      danger: true,
      icon: (
        <Trash2 className="swan-icon-tone-danger" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
  ];
}
