import type { PublicId } from '@/shared/ids';
import type { DocumentRole } from '@/shared/types';

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';
export type DocumentMode = 'read' | 'edit';
export type DocumentView = 'documents' | 'recent' | 'favorites' | 'shared' | 'trash';
export type FolderScope = 'all' | 'unfiled' | PublicId;

export function parseDocumentView(value: string | null): DocumentView {
  if (value === 'trash') return 'trash';
  if (value === 'favorites') return 'favorites';
  if (value === 'recent') return 'recent';
  if (value === 'shared') return 'shared';
  return 'documents';
}

export function documentAccessRole(role: DocumentRole | undefined): DocumentRole {
  return role ?? 'owner';
}

export function canEditDocument(role: DocumentRole | undefined): boolean {
  return role === undefined || role === 'owner' || role === 'editor';
}

export function canCommentOnDocument(role: DocumentRole | undefined): boolean {
  return role === undefined || role === 'owner' || role === 'editor' || role === 'commenter';
}

export function canManageDocumentMembers(role: DocumentRole | undefined): boolean {
  return role === undefined || role === 'owner';
}

export function isSharedDocument(role: DocumentRole | undefined): boolean {
  return role !== undefined && role !== 'owner';
}

export function documentRoleLabel(role: DocumentRole | undefined): string {
  switch (documentAccessRole(role)) {
    case 'owner':
      return '所有者';
    case 'editor':
      return '可编辑';
    case 'commenter':
      return '可评论';
    case 'viewer':
      return '仅查看';
  }
}

export function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatLastEditedAt(value: string, now: number): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '未知';

  const elapsed = Math.max(0, now - date.getTime());
  if (elapsed < 60_000) return '刚刚';
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)} 分钟前`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)} 小时前`;
  return formatUpdatedAt(value);
}
