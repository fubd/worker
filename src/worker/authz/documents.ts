import type { Context } from 'hono';

import type { PublicId } from '../../shared/ids';
import type { DocumentRecord, DocumentRole, PublicUserProfile } from '../../shared/types';
import { resolveDocumentFolderRole } from '../db/folder-members';
import { chunkForD1 } from '../chunk';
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

interface OwnedDocumentRow {
  public_id: PublicId;
  owner_id: number;
  deleted_at: string | null;
}

export interface DocumentAuthorizationError {
  status: 403 | 404;
  error: string;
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

function isAssignableRole(value: string): value is Exclude<DocumentRole, 'owner'> {
  return value === 'editor' || value === 'commenter' || value === 'viewer';
}

export async function resolveDocumentRole(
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
      member && isAssignableRole(member.role)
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

export async function authorizeOwnedDocuments(
  db: D1Queryable,
  userId: number,
  publicIds: PublicId[],
  options: { includeDeleted?: boolean } = {},
): Promise<DocumentAuthorizationError | null> {
  if (publicIds.length === 0) return null;
  for (const chunk of chunkForD1(publicIds)) {
    const placeholders = chunk.map(() => '?').join(', ');
    const result = await db
      .prepare(
        `SELECT public_id, owner_id, deleted_at
         FROM documents
         WHERE public_id IN (${placeholders})`,
      )
      .bind(...chunk)
      .all<OwnedDocumentRow>();
    const rows = new Map((result.results ?? []).map((row) => [row.public_id, row]));

    for (const id of chunk) {
      const row = rows.get(id);
      if (!row || (!options.includeDeleted && row.deleted_at !== null)) {
        return { status: 404, error: '文档不存在' };
      }
      if (row.owner_id !== userId) {
        return { status: 403, error: '没有权限执行此操作' };
      }
    }
  }
  return null;
}
