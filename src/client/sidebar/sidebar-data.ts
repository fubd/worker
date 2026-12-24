import type { PublicId } from '@/shared/ids';
import type { DocumentSummary } from '@/shared/types';
import type { DocumentView } from '../workspace-utils';

interface SidebarDataOptions {
  documentChildren: Record<PublicId, DocumentSummary[]>;
  documents: DocumentSummary[];
  hasSearch: boolean;
  view: DocumentView;
}

interface SidebarData {
  allChildDocuments: DocumentSummary[];
  rootDocuments: DocumentSummary[];
  sectionSummary: string | null;
  sectionTitle: string;
  showDocumentTree: boolean;
}

/** 扁平结果行只显示标题时无法区分同名/深层文档，这里生成“父文档 / …”位置提示。 */
export function buildFlatDocumentLocations(documents: DocumentSummary[]): Map<PublicId, string> {
  const locations = new Map<PublicId, string>();
  for (const document of documents) {
    if (!document.parentId || !document.ancestorTitles?.length) continue;
    locations.set(document.id, document.ancestorTitles.join(' / '));
  }
  return locations;
}

export function buildSidebarData({
  documentChildren,
  documents,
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
  const rootDocuments = documents.filter(
    (document) => view === 'shared' || document.parentId === null,
  );
  return {
    allChildDocuments: Object.values(documentChildren).flat(),
    rootDocuments,
    sectionSummary: null,
    sectionTitle,
    showDocumentTree: !hasSearch && view === 'documents',
  };
}
