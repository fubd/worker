import type { Context } from 'hono';

import type { PublicId } from '../../shared/ids';
import type { AppEnv, D1Queryable } from '../types';

export type DocumentRole = 'owner' | 'editor' | 'commenter' | 'viewer';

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
}

export interface DocumentAccess {
  id: number;
  publicId: PublicId;
  ownerId: number;
  role: DocumentRole;
  deletedAt: string | null;
}

export function roleAllows(actual: DocumentRole, required: DocumentRole): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[required];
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
      `SELECT id, public_id, owner_id, deleted_at
       FROM documents
       WHERE public_id = ? ${deletedCondition}`,
    )
    .bind(publicId)
    .first<DocumentAccessRow>();

  if (!row?.owner_id) return null;

  // 成员权限会在 C2 扩展为文档成员查询；当前阶段只有 owner 能访问。
  if (row.owner_id !== userId) return null;

  return {
    id: row.id,
    publicId: row.public_id,
    ownerId: row.owner_id,
    role: 'owner',
    deletedAt: row.deleted_at,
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
