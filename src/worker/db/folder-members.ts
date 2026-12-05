import type { PublicId } from '../../shared/ids';
import type { AssignableDocumentRole, FolderMember, FolderSummary } from '../../shared/types';
import type { D1Queryable } from '../types';
import { toIso } from './documents/columns';

interface FolderMemberRow {
  user_id: number;
  username: string | null;
  display_name: string;
  avatar_url: string;
  role: AssignableDocumentRole;
  created_at: string;
  updated_at: string;
}

interface FolderOwnerRow {
  user_id: number;
  username: string | null;
  display_name: string;
  avatar_url: string;
  created_at: string;
  updated_at: string;
}

interface SharedFolderRow {
  public_id: PublicId;
  parent_public_id: PublicId | null;
  name: string;
  document_count: number;
  role: AssignableDocumentRole;
  created_at: string;
  updated_at: string;
}

function toMember(row: FolderMemberRow): FolderMember {
  return {
    user: {
      username: row.username ?? '',
      name: row.display_name,
      avatarUrl: row.avatar_url,
    },
    role: row.role,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function isAssignableRole(value: string): value is AssignableDocumentRole {
  return value === 'editor' || value === 'commenter' || value === 'viewer';
}

export async function resolveFolderAncestorRole(
  db: D1Queryable,
  userId: number,
  folderId: number,
): Promise<AssignableDocumentRole | null> {
  const row = await db
    .prepare(
      `WITH RECURSIVE ancestors(id, parent_id, depth) AS (
         SELECT id, parent_id, 0
         FROM folders
         WHERE id = ?
         UNION ALL
         SELECT f.id, f.parent_id, ancestors.depth + 1
         FROM folders f
         JOIN ancestors ON f.id = ancestors.parent_id
       )
       SELECT fm.role
       FROM ancestors a
       JOIN folder_members fm ON fm.folder_id = a.id AND fm.user_id = ?
       ORDER BY a.depth ASC
       LIMIT 1`,
    )
    .bind(folderId, userId)
    .first<{ role: string }>();
  return row && isAssignableRole(row.role) ? row.role : null;
}

export async function resolveDocumentFolderRole(
  db: D1Queryable,
  userId: number,
  documentId: number,
): Promise<AssignableDocumentRole | null> {
  const row = await db
    .prepare(
      `WITH RECURSIVE ancestors(id, parent_id, depth) AS (
         SELECT f.id, f.parent_id, 0
         FROM documents d
         JOIN folders f ON f.id = d.folder_id
         WHERE d.id = ?
         UNION ALL
         SELECT f.id, f.parent_id, ancestors.depth + 1
         FROM folders f
         JOIN ancestors ON f.id = ancestors.parent_id
       )
       SELECT fm.role
       FROM ancestors a
       JOIN folder_members fm ON fm.folder_id = a.id AND fm.user_id = ?
       ORDER BY a.depth ASC
       LIMIT 1`,
    )
    .bind(documentId, userId)
    .first<{ role: string }>();
  return row && isAssignableRole(row.role) ? row.role : null;
}

export async function listFolderMembers(
  db: D1Queryable,
  folderId: number,
  ownerId: number,
): Promise<FolderMember[]> {
  const [owner, result] = await Promise.all([
    db
      .prepare(
        `SELECT f.owner_id AS user_id, u.username, u.display_name, u.avatar_url,
                f.created_at, f.updated_at
         FROM folders f
         JOIN users u ON u.id = f.owner_id
         WHERE f.id = ? AND f.owner_id = ?`,
      )
      .bind(folderId, ownerId)
      .first<FolderOwnerRow>(),
    db
      .prepare(
        `SELECT m.user_id, u.username, u.display_name, u.avatar_url,
                m.role, m.created_at, m.updated_at
         FROM folder_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.folder_id = ?
         ORDER BY m.created_at, m.id`,
      )
      .bind(folderId)
      .all<FolderMemberRow>(),
  ]);

  const items: FolderMember[] = [];
  if (owner) {
    items.push({
      user: {
        username: owner.username ?? '',
        name: owner.display_name,
        avatarUrl: owner.avatar_url,
      },
      role: 'owner',
      createdAt: toIso(owner.created_at),
      updatedAt: toIso(owner.updated_at),
    });
  }
  items.push(...(result.results ?? []).filter((row) => row.username).map(toMember));
  return items;
}

export type AddFolderMemberResult =
  | { kind: 'added'; member: FolderMember }
  | { kind: 'user_not_found' }
  | { kind: 'owner' }
  | { kind: 'conflict' };

export async function addFolderMember(
  db: D1Queryable,
  folderId: number,
  ownerId: number,
  username: string,
  role: AssignableDocumentRole,
  createdBy: number,
): Promise<AddFolderMemberResult> {
  const user = await db
    .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE')
    .bind(username)
    .first<{ id: number }>();
  if (!user) return { kind: 'user_not_found' };
  if (user.id === ownerId) return { kind: 'owner' };

  try {
    await db
      .prepare(
        `INSERT INTO folder_members (folder_id, user_id, role, created_by)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(folderId, user.id, role, createdBy)
      .run();
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE')) return { kind: 'conflict' };
    throw error;
  }

  const member = await db
    .prepare(
      `SELECT m.user_id, u.username, u.display_name, u.avatar_url,
              m.role, m.created_at, m.updated_at
       FROM folder_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.folder_id = ? AND u.username = ? COLLATE NOCASE`,
    )
    .bind(folderId, username)
    .first<FolderMemberRow>();
  if (!member) throw new Error('分组成员创建后未能读取');
  return { kind: 'added', member: toMember(member) };
}

export async function updateFolderMemberRole(
  db: D1Queryable,
  folderId: number,
  username: string,
  role: AssignableDocumentRole,
): Promise<FolderMember | null> {
  const updated = await db
    .prepare(
      `UPDATE folder_members
       SET role = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE folder_id = ?
         AND user_id = (SELECT id FROM users WHERE username = ? COLLATE NOCASE)
       RETURNING user_id`,
    )
    .bind(role, folderId, username)
    .first<{ user_id: number }>();
  if (!updated) return null;

  const member = await db
    .prepare(
      `SELECT m.user_id, u.username, u.display_name, u.avatar_url,
              m.role, m.created_at, m.updated_at
       FROM folder_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.folder_id = ? AND m.user_id = ?`,
    )
    .bind(folderId, updated.user_id)
    .first<FolderMemberRow>();
  return member ? toMember(member) : null;
}

export async function removeFolderMember(
  db: D1Queryable,
  folderId: number,
  username: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      `DELETE FROM folder_members
       WHERE folder_id = ?
         AND user_id = (SELECT id FROM users WHERE username = ? COLLATE NOCASE)`,
    )
    .bind(folderId, username)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

export async function listDocumentPublicIdsUnderFolder(
  db: D1Queryable,
  folderPublicId: PublicId,
): Promise<PublicId[]> {
  const result = await db
    .prepare(
      `WITH RECURSIVE subtree(id) AS (
         SELECT id
         FROM folders
         WHERE public_id = ?
         UNION ALL
         SELECT child.id
         FROM folders child
         JOIN subtree ON child.parent_id = subtree.id
       )
       SELECT d.public_id
       FROM documents d
       JOIN subtree ON subtree.id = d.folder_id
       WHERE d.deleted_at IS NULL`,
    )
    .bind(folderPublicId)
    .all<{ public_id: PublicId }>();
  return (result.results ?? []).map((row) => row.public_id);
}

export async function listSharedFolders(db: D1Queryable, userId: number): Promise<FolderSummary[]> {
  const result = await db
    .prepare(
      `WITH RECURSIVE access(id, owner_id, role, source_depth) AS (
         SELECT f.id, f.owner_id, fm.role, 0
         FROM folder_members fm
         JOIN folders f ON f.id = fm.folder_id
         WHERE fm.user_id = ?
         UNION ALL
         SELECT child.id, child.owner_id, access.role, access.source_depth + 1
         FROM folders child
         JOIN access ON child.parent_id = access.id
         WHERE child.owner_id = access.owner_id
       ),
       ranked AS (
         SELECT id, owner_id, role, source_depth,
                ROW_NUMBER() OVER (
                  PARTITION BY id
                  ORDER BY source_depth ASC
                ) AS row_number
         FROM access
       ),
       effective AS (
         SELECT id, owner_id, role
         FROM ranked
         WHERE row_number = 1
       )
       SELECT f.public_id,
              CASE
                WHEN parent.id IS NULL THEN NULL
                ELSE parent.public_id
              END AS parent_public_id,
              f.name,
              effective.role,
              f.created_at,
              f.updated_at,
              (
                SELECT COUNT(id)
                FROM documents d
                WHERE d.owner_id = f.owner_id
                  AND d.folder_id = f.id
                  AND d.deleted_at IS NULL
              ) AS document_count
       FROM effective
       JOIN folders f ON f.id = effective.id
       LEFT JOIN effective parent_access ON parent_access.id = f.parent_id
       LEFT JOIN folders parent ON parent.id = parent_access.id
       ORDER BY f.name COLLATE NOCASE ASC, f.id ASC`,
    )
    .bind(userId)
    .all<SharedFolderRow>();

  return (result.results ?? []).map((row) => ({
    id: row.public_id,
    parentId: row.parent_public_id,
    name: row.name,
    documentCount: Number(row.document_count ?? 0),
    accessRole: row.role,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  }));
}
