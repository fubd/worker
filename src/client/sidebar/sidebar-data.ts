import type { PublicId } from '@/shared/ids';
import type { DocumentSummary, FolderSummary } from '@/shared/types';
import { buildFolderTree, getFolderPathLabel, type FolderTreeNode } from '../folder-utils';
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

/** 扁平结果行只显示标题时无法区分同名/深层文档，这里生成“分组 / 父文档 / …”位置提示。 */
export function buildFlatDocumentLocations(
  documents: DocumentSummary[],
  folders: FolderSummary[],
): Map<PublicId, string> {
  const locations = new Map<PublicId, string>();
  const folderIds = new Set(folders.map((folder) => folder.id));
  for (const document of documents) {
    if (!document.parentId && !document.folderId) continue;
    const parts: string[] = [];
    if (document.folderId && folderIds.has(document.folderId)) {
      parts.push(getFolderPathLabel(folders, document.folderId));
    }
    if (document.parentId && document.ancestorTitles?.length) {
      parts.push(...document.ancestorTitles);
    }
    if (parts.length > 0) locations.set(document.id, parts.join(' / '));
  }
  return locations;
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
  const folderIds = new Set(folders.map((folder) => folder.id));
  for (const document of documents) {
    // 共享视图是扁平清单：直接共享的文档可能位于未共享的私有分组，而共享分组里的
    // 子文档由接口一并返回。只有文档树需要跳过带父节点的条目。
    if (view !== 'shared' && document.parentId !== null) continue;
    if (document.folderId === null || !folderIds.has(document.folderId)) {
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
