import { getFolderPathLabel } from '../folder-utils';
import { isDocumentInSubtree } from '../workspace/document-utils';
import type { DocumentSummary, FolderSummary } from '@/shared/types';

export function documentMoveTargets(
  folders: FolderSummary[],
  documents: DocumentSummary[],
  allChildDocuments: DocumentSummary[],
  document: DocumentSummary,
  allTargets?: DocumentSummary[] | null,
) {
  const loadedDocuments = [
    ...new Map(
      [...documents, ...allChildDocuments].map((target) => [target.id, target] as const),
    ).values(),
  ];
  const allDocuments = allTargets ?? loadedDocuments;
  const knownDocuments = new Map(
    [...loadedDocuments, ...allDocuments].map((target) => [target.id, target] as const),
  );
  const folderIds = new Set(folders.map((folder) => folder.id));
  const targetLabel = (target: DocumentSummary) => {
    const folderLabel =
      target.folderId && folderIds.has(target.folderId)
        ? getFolderPathLabel(folders, target.folderId)
        : '根目录';
    let ancestorTitles = target.ancestorTitles;
    if (!ancestorTitles && target.parentId) {
      const titles: string[] = [];
      const visited = new Set<string>();
      let current: DocumentSummary | undefined = target;
      while (current?.parentId && !visited.has(current.id)) {
        visited.add(current.id);
        const parent = knownDocuments.get(current.parentId);
        if (!parent) break;
        titles.unshift(parent.title);
        current = parent;
      }
      ancestorTitles = titles;
    }
    return [folderLabel, ...(ancestorTitles ?? []), target.title].join(' / ');
  };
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
      .map((target) => ({ key: `move:document:${target.id}`, label: targetLabel(target) }))
      .sort((left, right) => left.label.localeCompare(right.label, 'zh-CN')),
  ];
}
