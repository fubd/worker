import type { MenuProps } from 'antd';
import {
  FileText,
  Folder,
  FolderPlus,
  Pencil,
  Pin,
  Plus,
  Star,
  Trash2,
  UsersRound,
} from 'lucide-react';

import { getFolderPathLabel, isFolderInSubtree } from '../../folder-utils';
import { isDocumentInSubtree } from '../../workspace/document-utils';
import type { DocumentSummary, FolderSummary } from '@/shared/types';

function folderMoveTargets(folders: FolderSummary[], folder: FolderSummary) {
  if (folder.parentId === null) return [];
  return folders
    .filter(
      (target) =>
        target.id !== folder.id &&
        target.id !== folder.parentId &&
        !isFolderInSubtree(folders, target.id, folder.id),
    )
    .map((target) => ({
      key: `move:${target.id}`,
      label: getFolderPathLabel(folders, target.id),
    }));
}

export function folderMenuItems(
  folders: FolderSummary[],
  folder: FolderSummary,
): MenuProps['items'] {
  const moveTargets = [
    ...(folder.parentId === null ? [] : [{ key: 'move:none', label: '顶层' }]),
    ...folderMoveTargets(folders, folder),
  ];

  return [
    {
      key: 'view',
      label: '查看分组文档',
      icon: (
        <FileText className="swan-icon-tone-blue" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
    {
      key: 'create-child',
      label: '新建分组',
      icon: (
        <FolderPlus
          className="swan-icon-tone-amber"
          aria-hidden="true"
          size={15}
          strokeWidth={1.8}
        />
      ),
    },
    {
      key: 'share',
      label: '共享分组',
      icon: (
        <UsersRound
          className="swan-icon-tone-blue"
          aria-hidden="true"
          size={15}
          strokeWidth={1.8}
        />
      ),
    },
    ...(moveTargets.length
      ? [
          {
            key: 'move',
            label: '移动到分组',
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
        ]
      : []),
    { type: 'divider' as const },
    {
      key: 'rename',
      label: '重命名',
      icon: (
        <Pencil className="swan-icon-tone-violet" aria-hidden="true" size={15} strokeWidth={1.8} />
      ),
    },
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

function documentMoveTargets(
  folders: FolderSummary[],
  documents: DocumentSummary[],
  allChildDocuments: DocumentSummary[],
  document: DocumentSummary,
) {
  const allDocuments = [
    ...new Map(
      [...documents, ...allChildDocuments].map((target) => [target.id, target] as const),
    ).values(),
  ];
  return [
    ...(document.parentId === null && document.folderId === null
      ? []
      : [{ key: 'move:none', label: '根目录' }]),
    ...folders.map((folder) => ({
      key: `move:folder:${folder.id}`,
      label: getFolderPathLabel(folders, folder.id),
    })),
    ...allDocuments
      .filter(
        (target) =>
          target.id !== document.id && !isDocumentInSubtree(allDocuments, document.id, target.id),
      )
      .map((target) => ({ key: `move:document:${target.id}`, label: target.title })),
  ];
}

export function documentMenuItems(
  folders: FolderSummary[],
  documents: DocumentSummary[],
  allChildDocuments: DocumentSummary[],
  document: DocumentSummary,
): MenuProps['items'] {
  const moveTargets = documentMoveTargets(folders, documents, allChildDocuments, document);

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
        ]
      : []),
    ...(moveTargets.length ? [{ type: 'divider' as const }] : []),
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
