import { apiPath } from '@/shared/api-config';
import type { PublicId } from '@/shared/ids';
import type { DocumentListSort } from '@/shared/types';

export interface WorkspaceRequestOptions {
  activeId?: PublicId;
  folderId?: PublicId | null;
  query?: string;
  favoriteOnly?: boolean;
  recentOnly?: boolean;
  sort?: DocumentListSort;
  trash?: boolean;
  dayStart?: string;
}

function localDayStartIso(): string {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date.toISOString();
}

export function workspaceRequestPath(options: WorkspaceRequestOptions): string {
  const query = new URLSearchParams();
  if (options.activeId) query.set('activeId', options.activeId);
  if (options.folderId === null) query.set('folder', 'unfiled');
  if (options.folderId) query.set('folder', options.folderId);
  if (options.query?.trim()) query.set('q', options.query.trim());
  if (options.favoriteOnly) query.set('favorite', '1');
  if (options.recentOnly) query.set('recent', '1');
  if (options.sort) query.set('sort', options.sort);
  if (options.trash) {
    query.set('trash', '1');
    query.set('dayStart', options.dayStart ?? localDayStartIso());
  }
  const search = query.toString();
  return apiPath(`/workspace${search ? `?${search}` : ''}`);
}
