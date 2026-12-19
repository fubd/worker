import type { Context } from 'hono';

import type { PublicId } from '../../shared/ids';
import type { DocumentRecord, DocumentRole, PublicUserProfile } from '../../shared/types';
import { isAssignableDocumentRole } from '../../shared/roles';
import { resolveDocumentFolderRole } from '../db/folder-members';
import type { AppEnv, D1Queryable } from '../types';

const ROLE_RANK: Record<DocumentRole, number> = {
  viewer: 1,
  commenter: 2,
  editor: 3,
  owner: 4,
};

interface DocumentAccessRow {
  id: number;
  public_id: PublicId;
  owner_id: number | null;
  deleted_at: string | null;
  owner_username: string | null;
  owner_name: string | null;
  owner_avatar_url: string | null;
}

interface DocumentMemberRow {
  role: string;
}

export interface DocumentAccess {
  id: number;
  publicId: PublicId;
  ownerId: number;
  role: DocumentRole;
  deletedAt: string | null;
  owner: PublicUserProfile;
}

export function roleAllows(actual: DocumentRole, required: DocumentRole): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[required];
}

interface DocumentAccessCacheEntry {
  value: DocumentAccess | null;
  at: number;
}

const DOCUMENT_ACCESS_CACHE_TTL_MS = 10_000;
const documentAccessCache = new Map<string, DocumentAccessCacheEntry>();

/** 成员/角色/账号/删除变更时主动作废所有文档权限短缓存。 */
export function clearDocumentAccessCache(): void {
  documentAccessCache.clear();
}

async function resolveDocumentRoleUncached(
  db: D1Queryable,
  userId: number,
  publicId: PublicId,
  options: { includeDeleted?: boolean } = {},
): Promise<DocumentAccess | null> {
  const deletedCondition = options.includeDeleted ? '' : 'AND deleted_at IS NULL';
  const row = await db
    .prepare(
      `SELECT d.id, d.public_id, d.owner_id, d.deleted_at,
              u.username AS owner_username,
              u.display_name AS owner_name,
              u.avatar_url AS owner_avatar_url
       FROM documents d
       LEFT JOIN users u ON u.id = d.owner_id
       WHERE d.public_id = ? ${deletedCondition}`,
    )
    .bind(publicId)
    .first<DocumentAccessRow>();

  if (!row?.owner_id) return null;
  const owner = {
    username: row.owner_username ?? '',
    name: row.owner_name ?? '未知用户',
    avatarUrl: row.owner_avatar_url ?? '',
  };

  if (row.owner_id !== userId) {
    const member = await db
      .prepare(
        `SELECT role
         FROM document_members
         WHERE document_id = ? AND user_id = ?`,
      )
      .bind(row.id, userId)
      .first<DocumentMemberRow>();
    const role =
      member && isAssignableDocumentRole(member.role)
        ? member.role
        : await resolveDocumentFolderRole(db, userId, row.id);
    if (!role) return null;
    return {
      id: row.id,
      publicId: row.public_id,
      ownerId: row.owner_id,
      role,
      deletedAt: row.deleted_at,
      owner,
    };
  }

  return {
    id: row.id,
    publicId: row.public_id,
    ownerId: row.owner_id,
    role: 'owner',
    deletedAt: row.deleted_at,
    owner,
  };
}

export async function resolveDocumentRole(
  db: D1Queryable,
  userId: number,
  publicId: PublicId,
  options: { includeDeleted?: boolean } = {},
): Promise<DocumentAccess | null> {
  const cacheKey = `${userId}:${publicId}:${options.includeDeleted ? 1 : 0}`;
  const cached = documentAccessCache.get(cacheKey);
  if (cached && Date.now() - cached.at < DOCUMENT_ACCESS_CACHE_TTL_MS) return cached.value;
  const value = await resolveDocumentRoleUncached(db, userId, publicId, options);
  documentAccessCache.set(cacheKey, { value, at: Date.now() });
  return value;
}

export function withDocumentAccess(
  document: DocumentRecord,
  access: DocumentAccess,
): DocumentRecord {
  return {
    ...document,
    accessRole: access.role,
    owner: access.owner,
  };
}

export async function authorizeDocument(
  c: Context<AppEnv>,
  publicId: PublicId,
  required: DocumentRole,
  options: { includeDeleted?: boolean } = {},
): Promise<DocumentAccess | Response> {
  const access = await resolveDocumentRole(c.get('db'), c.get('user').id, publicId, options);
  if (!access) return c.json({ error: '文档不存在' }, 404);
  if (!roleAllows(access.role, required)) {
    return c.json({ error: '没有权限执行此操作' }, 403);
  }
  return access;
}
