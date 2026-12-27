import type { PublicId } from '../../shared/ids';
import type {
  AssignableDocumentRole,
  DocumentMember,
  DocumentRole,
  PublicUserProfile,
  SharedDocumentListResponse,
} from '../../shared/types';
import type { D1Queryable } from '../types';
import { toIso } from './row-values';
import { buildDocumentSearchClause } from './documents/search';
import { loadDocumentAncestorTitles } from './documents/queries';

interface MemberRow {
  username: string | null;
  display_name: string;
  avatar_url: string;
  role: DocumentRole;
}

interface OwnerRow {
  username: string | null;
  display_name: string;
  avatar_url: string;
}

function toMember(row: MemberRow): DocumentMember {
  return {
    user: {
      username: row.username ?? '',
      name: row.display_name,
      avatarUrl: row.avatar_url,
    },
    role: row.role,
  };
}

export async function listDocumentMembers(
  db: D1Queryable,
  documentId: number,
  ownerId: number,
): Promise<DocumentMember[]> {
  const [owner, result] = await Promise.all([
    db
      .prepare(
        `SELECT u.username, u.display_name, u.avatar_url
         FROM documents d
         JOIN users u ON u.id = d.owner_id
         WHERE d.id = ? AND d.owner_id = ?`,
      )
      .bind(documentId, ownerId)
      .first<OwnerRow>(),
    db
      .prepare(
        `SELECT u.username, u.display_name, u.avatar_url, m.role
         FROM document_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.document_id = ?
         ORDER BY m.created_at, m.id`,
      )
      .bind(documentId)
      .all<MemberRow>(),
  ]);

  const items: DocumentMember[] = [];
  if (owner) {
    items.push({
      user: {
        username: owner.username ?? '',
        name: owner.display_name,
        avatarUrl: owner.avatar_url,
      },
      role: 'owner',
    });
  }
  items.push(...(result.results ?? []).filter((row) => row.username).map(toMember));
  return items;
}

export async function countDocumentCollaborators(
  db: D1Queryable,
  documentId: number,
  ownerId: number,
  currentUserId: number,
): Promise<number> {
  const row = await db
    .prepare(
      `WITH RECURSIVE chain(id, parent_document_id) AS (
         SELECT id, parent_document_id
         FROM documents
         WHERE id = ? AND owner_id = ? AND deleted_at IS NULL
         UNION ALL
         SELECT parent.id, parent.parent_document_id
         FROM documents parent
         JOIN chain ON parent.id = chain.parent_document_id
         WHERE parent.owner_id = ? AND parent.deleted_at IS NULL
       )
       SELECT COUNT(DISTINCT user_id) AS count
       FROM (
         SELECT ? AS user_id
         UNION
         SELECT dm.user_id
         FROM document_members dm
         JOIN users u ON u.id = dm.user_id
         WHERE dm.document_id IN (SELECT id FROM chain)
           AND u.username IS NOT NULL AND u.username != ''
       )
       WHERE user_id != ?`,
    )
    .bind(documentId, ownerId, ownerId, ownerId, currentUserId)
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

export async function listDocumentMentionCandidates(
  db: D1Queryable,
  documentId: number,
  ownerId: number,
): Promise<PublicUserProfile[]> {
  const result = await db
    .prepare(
      `SELECT u.username, u.display_name, u.avatar_url
       FROM users u
       WHERE u.id = ?
       UNION ALL
       SELECT u.username, u.display_name, u.avatar_url
       FROM document_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.document_id = ?
       ORDER BY display_name COLLATE NOCASE`,
    )
    .bind(ownerId, documentId)
    .all<{ username: string | null; display_name: string; avatar_url: string }>();
  return (result.results ?? [])
    .filter((row) => row.username)
    .map((row) => ({
      username: row.username!,
      name: row.display_name,
      avatarUrl: row.avatar_url,
    }));
}

async function findMember(
  db: D1Queryable,
  documentId: number,
  username: string,
): Promise<MemberRow | null> {
  return db
    .prepare(
      `SELECT u.username, u.display_name, u.avatar_url, m.role
       FROM document_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.document_id = ? AND u.username = ? COLLATE NOCASE`,
    )
    .bind(documentId, username)
    .first<MemberRow>();
}

type AddDocumentMemberResult =
  | { kind: 'added'; member: DocumentMember }
  | { kind: 'user_not_found' }
  | { kind: 'owner' }
  | { kind: 'conflict' };

export async function addDocumentMember(
  db: D1Queryable,
  documentId: number,
  ownerId: number,
  username: string,
  role: AssignableDocumentRole,
  createdBy: number,
): Promise<AddDocumentMemberResult> {
  const user = await db
    .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE')
    .bind(username)
    .first<{ id: number }>();
  if (!user) return { kind: 'user_not_found' };
  if (user.id === ownerId) return { kind: 'owner' };

  try {
    await db
      .prepare(
        `INSERT INTO document_members (document_id, user_id, role, created_by)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(documentId, user.id, role, createdBy)
      .run();
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE')) return { kind: 'conflict' };
    throw error;
  }

  const member = await findMember(db, documentId, username);
  if (!member) throw new Error('成员创建后未能读取');
  return { kind: 'added', member: toMember(member) };
}

export async function updateDocumentMemberRole(
  db: D1Queryable,
  documentId: number,
  username: string,
  role: AssignableDocumentRole,
): Promise<DocumentMember | null> {
  const user = await db
    .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE')
    .bind(username)
    .first<{ id: number }>();
  if (!user) return null;
  const updated = await db
    .prepare(
      `UPDATE document_members
       SET role = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE document_id = ? AND user_id = ?
       RETURNING id`,
    )
    .bind(role, documentId, user.id)
    .first<{ id: number }>();
  if (!updated) return null;
  const member = await findMember(db, documentId, username);
  return member ? toMember(member) : null;
}

export async function removeDocumentMember(
  db: D1Queryable,
  documentId: number,
  username: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      `DELETE FROM document_members
       WHERE document_id = ?
         AND user_id = (SELECT id FROM users WHERE username = ? COLLATE NOCASE)`,
    )
    .bind(documentId, username)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

interface SharedDocumentRow {
  role: AssignableDocumentRole;
  numeric_id: number;
  public_id: PublicId;
  title: string;
  content_text: string;
  parent_public_id: PublicId | null;
  child_count: number;
  version: number;
  created_at: string;
  updated_at: string;
  owner_username: string | null;
  owner_name: string;
  owner_avatar_url: string;
}

export async function listSharedDocuments(
  db: D1Queryable,
  userId: number,
  options: { limit?: number; offset?: number; query?: string } = {},
): Promise<SharedDocumentListResponse> {
  const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);
  const searchClause = buildDocumentSearchClause('d', options.query);
  const search = searchClause ? `AND ${searchClause.sql}` : '';
  const searchParams = searchClause?.params ?? [];
  const result = await db
    .prepare(
      `WITH RECURSIVE access(id, owner_id, role, source_depth) AS (
         SELECT m.document_id, d.owner_id, m.role, 0
         FROM document_members m
         JOIN documents d ON d.id = m.document_id
         WHERE m.user_id = ? AND d.deleted_at IS NULL
         UNION ALL
         SELECT child.id, child.owner_id, access.role, access.source_depth + 1
         FROM documents child
         JOIN access ON child.parent_document_id = access.id
         WHERE child.owner_id = access.owner_id AND child.deleted_at IS NULL
       ),
       ranked AS (
         SELECT id, owner_id, role, source_depth,
                ROW_NUMBER() OVER (
                  PARTITION BY id
                  ORDER BY CASE role
                    WHEN 'editor' THEN 3
                    WHEN 'commenter' THEN 2
                    WHEN 'viewer' THEN 1
                    ELSE 0
                  END DESC, source_depth ASC
                ) AS row_number
         FROM access
       )
       SELECT effective.role,
              d.id AS numeric_id, d.public_id, d.title, substr(d.content_text, 1, 140) AS content_text,
              parent.public_id AS parent_public_id,
              (
                SELECT COUNT(id)
                FROM documents child
                WHERE child.owner_id = d.owner_id
                  AND child.parent_document_id = d.id
                  AND child.deleted_at IS NULL
              ) AS child_count,
              d.version, d.created_at, d.updated_at,
              u.username AS owner_username,
              u.display_name AS owner_name,
              u.avatar_url AS owner_avatar_url
       FROM ranked effective
       JOIN documents d ON d.id = effective.id
       JOIN users u ON u.id = d.owner_id
       LEFT JOIN documents parent
         ON parent.id = d.parent_document_id
        AND parent.owner_id = d.owner_id
        AND parent.deleted_at IS NULL
       WHERE effective.row_number = 1 AND d.deleted_at IS NULL ${search}
       ORDER BY d.updated_at DESC, d.id DESC`,
    )
    .bind(userId, ...searchParams)
    .all<SharedDocumentRow>();
  const rows = [...(result.results ?? [])].sort(
    (left, right) =>
      right.updated_at.localeCompare(left.updated_at) ||
      right.public_id.localeCompare(left.public_id),
  );
  const accessibleIds = new Set(rows.map((row) => row.public_id));
  const pageRows = rows.slice(offset, offset + limit);
  const titlesByDocument = await loadDocumentAncestorTitles(
    db,
    pageRows
      .filter((row) => row.parent_public_id !== null && accessibleIds.has(row.parent_public_id))
      .map((row) => row.numeric_id),
    new Set(rows.map((row) => row.numeric_id)),
  );
  return {
    items: pageRows.map((row) => {
      const parentId =
        row.parent_public_id && accessibleIds.has(row.parent_public_id)
          ? row.parent_public_id
          : null;
      const ancestorTitles = parentId ? titlesByDocument.get(row.numeric_id) : undefined;
      return {
        id: row.public_id,
        title: row.title,
        excerpt: row.content_text.trim(),
        parentId,
        ...(ancestorTitles?.length ? { ancestorTitles } : {}),
        childCount: Number(row.child_count ?? 0),
        favorite: false,
        pinned: false,
        sortOrder: 0,
        lastViewedAt: null,
        shareId: null,
        version: row.version,
        createdAt: toIso(row.created_at),
        updatedAt: toIso(row.updated_at),
        deletedAt: null,
        accessRole: row.role,
        owner: {
          username: row.owner_username ?? '',
          name: row.owner_name,
          avatarUrl: row.owner_avatar_url,
        },
      };
    }),
    nextOffset: rows.length > offset + limit ? offset + limit : null,
  };
}
