import type { PublicId } from '../../shared/ids';
import type {
  AssignableDocumentRole,
  DocumentMember,
  DocumentRole,
  DocumentSummary,
  PublicUserProfile,
} from '../../shared/types';
import type { D1Queryable } from '../types';
import { toIso } from './documents/columns';
import { buildDocumentSearchClause } from './documents/search';

interface MemberRow {
  user_id: number;
  username: string | null;
  display_name: string;
  avatar_url: string;
  role: DocumentRole;
  created_at: string;
  updated_at: string;
}

interface OwnerRow {
  user_id: number;
  username: string | null;
  display_name: string;
  avatar_url: string;
  created_at: string;
  updated_at: string;
}

function toMember(row: MemberRow): DocumentMember {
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

export async function listDocumentMembers(
  db: D1Queryable,
  documentId: number,
  ownerId: number,
): Promise<DocumentMember[]> {
  const [owner, result] = await Promise.all([
    db
      .prepare(
        `SELECT d.owner_id AS user_id, u.username, u.display_name, u.avatar_url,
                d.created_at, d.updated_at
         FROM documents d
         JOIN users u ON u.id = d.owner_id
         WHERE d.id = ? AND d.owner_id = ?`,
      )
      .bind(documentId, ownerId)
      .first<OwnerRow>(),
    db
      .prepare(
        `SELECT m.user_id, u.username, u.display_name, u.avatar_url,
                m.role, m.created_at, m.updated_at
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
      createdAt: toIso(owner.created_at),
      updatedAt: toIso(owner.updated_at),
    });
  }
  items.push(...(result.results ?? []).filter((row) => row.username).map(toMember));
  return items;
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
      `SELECT m.user_id, u.username, u.display_name, u.avatar_url,
              m.role, m.created_at, m.updated_at
       FROM document_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.document_id = ? AND u.username = ? COLLATE NOCASE`,
    )
    .bind(documentId, username)
    .first<MemberRow>();
}

export type AddDocumentMemberResult =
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
  member_updated_at: string;
  public_id: PublicId;
  title: string;
  content_text: string;
  folder_public_id: PublicId | null;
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
): Promise<{ items: DocumentSummary[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);
  const searchClause = buildDocumentSearchClause('d', options.query);
  const search = searchClause ? `AND ${searchClause.sql}` : '';
  const searchParams = searchClause?.params ?? [];
  const [directResult, inheritedResult] = await Promise.all([
    db
      .prepare(
        `SELECT m.role, m.updated_at AS member_updated_at,
                d.public_id, d.title, substr(d.content_text, 1, 140) AS content_text,
                f.public_id AS folder_public_id,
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
         FROM document_members m
         JOIN documents d ON d.id = m.document_id
         JOIN users u ON u.id = d.owner_id
         LEFT JOIN folders f ON f.id = d.folder_id AND f.owner_id = d.owner_id
         LEFT JOIN documents parent
           ON parent.id = d.parent_document_id
          AND parent.owner_id = d.owner_id
          AND parent.deleted_at IS NULL
         WHERE m.user_id = ? AND d.deleted_at IS NULL ${search}
         ORDER BY m.updated_at DESC, d.updated_at DESC, d.id DESC`,
      )
      .bind(userId, ...searchParams)
      .all<SharedDocumentRow>(),
    db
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
         SELECT effective.role, d.updated_at AS member_updated_at,
                d.public_id, d.title, substr(d.content_text, 1, 140) AS content_text,
                f.public_id AS folder_public_id,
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
         FROM effective
         JOIN documents d ON d.folder_id = effective.id AND d.owner_id = effective.owner_id
         JOIN folders f ON f.id = d.folder_id AND f.owner_id = d.owner_id
         JOIN users u ON u.id = d.owner_id
         LEFT JOIN documents parent
           ON parent.id = d.parent_document_id
          AND parent.owner_id = d.owner_id
          AND parent.deleted_at IS NULL
         WHERE d.deleted_at IS NULL ${search}
         ORDER BY d.updated_at DESC, d.id DESC`,
      )
      .bind(userId, ...searchParams)
      .all<SharedDocumentRow>(),
  ]);

  const merged = new Map<PublicId, SharedDocumentRow>();
  for (const row of inheritedResult.results ?? []) merged.set(row.public_id, row);
  for (const row of directResult.results ?? []) {
    const inherited = merged.get(row.public_id);
    merged.set(row.public_id, {
      ...row,
      folder_public_id: inherited?.folder_public_id ?? null,
      parent_public_id: inherited?.parent_public_id ?? null,
    });
  }

  const rows = [...merged.values()].sort(
    (left, right) =>
      right.updated_at.localeCompare(left.updated_at) ||
      right.public_id.localeCompare(left.public_id),
  );
  const accessibleIds = new Set(rows.map((row) => row.public_id));
  const pageRows = rows.slice(offset, offset + limit);
  return {
    items: pageRows.map((row) => ({
      id: row.public_id,
      title: row.title,
      excerpt: row.content_text.trim(),
      folderId: row.folder_public_id,
      parentId:
        row.parent_public_id && accessibleIds.has(row.parent_public_id)
          ? row.parent_public_id
          : null,
      childCount: Number(row.child_count ?? 0),
      favorite: false,
      pinned: false,
      lastViewedAt: null,
      shareId: null,
      sharedAt: null,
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
    })),
    nextCursor: rows.length > offset + limit ? String(offset + limit) : null,
  };
}
