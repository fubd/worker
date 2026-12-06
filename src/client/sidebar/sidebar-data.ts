import type { PublicId } from '@/shared/ids';
import type { DocumentSummary, FolderSummary } from '@/shared/types';
import { buildFolderTree, type FolderTreeNode } from '../folder-utils';
import type { DocumentView, FolderScope } from '../workspace-utils';

interface SidebarDataOptions {
  documentChildren: Record<PublicId, DocumentSummary[]>;
  documents: DocumentSummary[];
  folderScope: FolderScope;
  folders: FolderSummary[];
  hasSearch: boolean;
  view: DocumentView;
}

export interface SidebarData {
  allChildDocuments: DocumentSummary[];
  currentFolder: FolderSummary | undefined;
  documentsByFolder: Map<PublicId, DocumentSummary[]>;
  folderTree: FolderTreeNode[];
  rootDocuments: DocumentSummary[];
  sectionSummary: string | null;
  sectionTitle: string;
  showDocumentTree: boolean;
}

export function buildSidebarData({
  documentChildren,
  documents,
  folderScope,
  folders,
  hasSearch,
  view,
}: SidebarDataOptions): SidebarData {
  const sectionTitle =
    view === 'documents'
      ? hasSearch
        ? '搜索结果'
        : '文档树'
      : view === 'trash'
        ? '已删除'
        : view === 'favorites'
          ? '收藏'
          : view === 'recent'
            ? '最近浏览'
            : view === 'shared'
              ? '共享给我'
              : '文档';
  const currentFolder =
    folderScope === 'all' || folderScope === 'unfiled'
      ? undefined
      : folders.find((folder) => folder.id === folderScope);
  const directChildFolderCount = currentFolder
    ? folders.filter((folder) => folder.parentId === currentFolder.id).length
    : 0;
  const sectionSummary =
    view === 'documents' && currentFolder && !hasSearch
      ? `${directChildFolderCount} 个分组 · ${currentFolder.documentCount} 篇文档`
      : null;
  const documentsByFolder = new Map<PublicId, DocumentSummary[]>();
  const rootDocuments: DocumentSummary[] = [];
  for (const document of documents) {
    if (document.parentId !== null) continue;
    if (document.folderId === null) {
      rootDocuments.push(document);
      continue;
    }
    const folderDocuments = documentsByFolder.get(document.folderId);
    if (folderDocuments) folderDocuments.push(document);
    else documentsByFolder.set(document.folderId, [document]);
  }
  for (const node of folders) {
    const items = documentChildren[node.id];
    if (!items) continue;
    const topLevel = items.filter((document) => document.parentId === null);
    if (topLevel.length > 0) {
      const known = documentsByFolder.get(node.id) ?? [];
      const folderItems = [
        ...known,
        ...topLevel.filter((item) => !known.some((document) => document.id === item.id)),
      ];
      documentsByFolder.set(node.id, view === 'documents' ? folderItems : known);
    }
  }

  return {
    allChildDocuments: Object.values(documentChildren).flat(),
    currentFolder,
    documentsByFolder,
    folderTree: buildFolderTree(folders),
    rootDocuments,
    sectionSummary,
    sectionTitle,
    showDocumentTree:
      !hasSearch && (view === 'documents' || (view === 'shared' && folders.length > 0)),
  };
}
