import type { Context } from 'hono';

import type { PublicId } from '../../shared/ids';
import type { DocumentRole, PublicUserProfile } from '../../shared/types';
import { resolveFolderAncestorRole } from '../db/folder-members';
import type { AppEnv, D1Queryable } from '../types';
import { roleAllows } from './documents';

interface FolderAccessRow {
  id: number;
  public_id: PublicId;
  owner_id: number;
  parent_id: number | null;
  owner_username: string | null;
  owner_name: string | null;
  owner_avatar_url: string | null;
}

export interface FolderAccess {
  id: number;
  publicId: PublicId;
  ownerId: number;
  parentId: number | null;
  role: DocumentRole;
  owner: PublicUserProfile;
}

export async function resolveFolderRole(
  db: D1Queryable,
  userId: number,
  publicId: PublicId,
): Promise<FolderAccess | null> {
  const row = await db
    .prepare(
      `SELECT f.id, f.public_id, f.owner_id, f.parent_id,
              u.username AS owner_username,
              u.display_name AS owner_name,
              u.avatar_url AS owner_avatar_url
       FROM folders f
       LEFT JOIN users u ON u.id = f.owner_id
       WHERE f.public_id = ?`,
    )
    .bind(publicId)
    .first<FolderAccessRow>();
  if (!row) return null;

  const owner = {
    username: row.owner_username ?? '',
    name: row.owner_name ?? '未知用户',
    avatarUrl: row.owner_avatar_url ?? '',
  };
  const role =
    row.owner_id === userId ? 'owner' : await resolveFolderAncestorRole(db, userId, row.id);
  if (!role) return null;

  return {
    id: row.id,
    publicId: row.public_id,
    ownerId: row.owner_id,
    parentId: row.parent_id,
    role,
    owner,
  };
}

export async function authorizeFolder(
  c: Context<AppEnv>,
  publicId: PublicId,
  required: DocumentRole,
): Promise<FolderAccess | Response> {
  const access = await resolveFolderRole(c.get('db'), c.get('user').id, publicId);
  if (!access) return c.json({ error: '分组不存在' }, 404);
  if (!roleAllows(access.role, required)) {
    return c.json({ error: '没有权限执行此操作' }, 403);
  }
  return access;
}
