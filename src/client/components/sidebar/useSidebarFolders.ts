import { useEffect, useState } from 'react';

import { isPublicId, type PublicId } from '@/shared/ids';
import type { DocumentSummary, FolderSummary } from '@/shared/types';
import { getFolderAncestors } from '../../folder-utils';
import type { DocumentView, FolderScope } from '../../workspace-utils';

const STORAGE_KEY = 'swan:expanded-folders';

export function useSidebarFolders({
  activeId,
  activeFolderId,
  documents,
  folderScope,
  folders,
  searchValue,
  view,
}: {
  activeId: PublicId | null;
  activeFolderId: PublicId | null;
  documents: DocumentSummary[];
  folderScope: FolderScope;
  folders: FolderSummary[];
  searchValue: string;
  view: DocumentView;
}) {
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<PublicId>>(() => {
    if (typeof window === 'undefined') return new Set();
    try {
      const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown;
      return new Set(Array.isArray(value) ? value.filter(isPublicId) : []);
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...expandedFolderIds]));
  }, [expandedFolderIds]);
  useEffect(() => {
    if (view !== 'documents' || searchValue.trim()) return;
    setExpandedFolderIds((current) => {
      const wanted = new Set(
        isPublicId(folderScope)
          ? getFolderAncestors(folders, folderScope).map((folder) => folder.id)
          : [],
      );
      const listedFolderId = documents.find((document) => document.id === activeId)?.folderId;
      const folderId = activeFolderId ?? listedFolderId ?? null;
      if (folderId) {
        for (const folder of getFolderAncestors(folders, folderId)) wanted.add(folder.id);
      }
      if ([...wanted].every((id) => current.has(id))) return current;
      return new Set([...current, ...wanted]);
    });
  }, [activeFolderId, activeId, documents, folderScope, folders, searchValue, view]);

  const setFolderExpanded = (folderId: PublicId, expanded: boolean) => {
    setExpandedFolderIds((current) => {
      if (current.has(folderId) === expanded) return current;
      const next = new Set(current);
      if (expanded) next.add(folderId);
      else next.delete(folderId);
      return next;
    });
  };

  return { expandedFolderIds, setExpandedFolderIds, setFolderExpanded };
}
