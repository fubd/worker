/**
 * 工作区的展示模型和权限规则。这里不是通用工具集合；
 * 只有被多个工作区模块共用的规则才放在这里。
 */
import { isPublicId, type PublicId } from '@/shared/ids';
import type { DocumentRole } from '@/shared/types';
import { formatDate, formatElapsedTime } from './format';

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';
export type DocumentMode = 'read' | 'edit';
export type DocumentView = 'documents' | 'recent' | 'favorites' | 'shared' | 'trash';
export type FolderScope = 'all' | 'unfiled' | PublicId;

export function parseFolderScope(value: string | null): FolderScope {
  if (value === 'unfiled') return 'unfiled';
  return isPublicId(value) ? value : 'all';
}

export function parseDocumentView(value: string | null): DocumentView {
  if (value === 'trash') return 'trash';
  if (value === 'favorites') return 'favorites';
  if (value === 'recent') return 'recent';
  if (value === 'shared') return 'shared';
  return 'documents';
}

function documentAccessRole(role: DocumentRole | undefined): DocumentRole {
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
  return formatDate(value, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatLastEditedAt(value: string, now: number): string {
  return (formatElapsedTime(value, now) ?? formatUpdatedAt(value)) || '未知';
}

export function documentWordCount(contentText: string): number {
  return Array.from(contentText.replace(/\n/g, '')).length;
}
