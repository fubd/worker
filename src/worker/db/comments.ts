import type { PublicId } from '../../shared/ids';
import type { DocumentComment, DocumentCommentAuthor } from '../../shared/types';
import type { DocumentRole } from '../authz/documents';
import type { D1Queryable } from '../types';
import { createPublicId } from './public-ids';
import { toIso } from './documents/columns';

interface CommentRow {
  id: number;
  public_id: PublicId;
  author_id: number;
  body_text: string;
  status: 'open' | 'resolved';
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
}

const COMMENT_COLUMNS = `
  c.id, c.public_id, c.author_id, c.body_text, c.status,
  c.created_at, c.updated_at, c.deleted_at,
  u.username, u.display_name, u.avatar_url
`;

function toAuthor(row: CommentRow): DocumentCommentAuthor {
  return {
    username: row.username,
    name: row.display_name ?? row.username ?? '已注销用户',
    avatarUrl: row.avatar_url ?? '',
  };
}

export function toDocumentComment(
  row: CommentRow,
  actorId: number,
  role: DocumentRole,
): DocumentComment {
  const deleted = row.deleted_at !== null;
  const authoredByActor = row.author_id === actorId;
  return {
    id: row.public_id,
    bodyText: deleted ? '' : row.body_text,
    status: row.status,
    author: toAuthor(row),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    deleted,
    canEdit: !deleted && authoredByActor,
    canDelete: !deleted && (authoredByActor || role === 'owner'),
  };
}

function commentSelect(db: D1Queryable, documentId: number, publicId: PublicId) {
  return db
    .prepare(
      `SELECT ${COMMENT_COLUMNS}
       FROM document_comments c
       LEFT JOIN users u ON u.id = c.author_id
       WHERE c.document_id = ? AND c.public_id = ?`,
    )
    .bind(documentId, publicId);
}

export async function listDocumentComments(
  db: D1Queryable,
  documentId: number,
  actorId: number,
  role: DocumentRole,
  options: { limit?: number; offset?: number } = {},
) {
  const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);
  const result = await db
    .prepare(
      `SELECT ${COMMENT_COLUMNS}
       FROM document_comments c
       LEFT JOIN users u ON u.id = c.author_id
       WHERE c.document_id = ?
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT ? OFFSET ?`,
    )
    .bind(documentId, limit + 1, offset)
    .all<CommentRow>();
  const rows = result.results ?? [];
  const items = rows.slice(0, limit).map((row) => toDocumentComment(row, actorId, role));
  return {
    items,
    nextOffset: rows.length > limit ? offset + limit : null,
    canComment: role !== 'viewer',
    canResolve: role === 'owner' || role === 'editor',
  };
}

export async function createDocumentComment(
  db: D1Queryable,
  documentId: number,
  authorId: number,
  role: DocumentRole,
  bodyText: string,
): Promise<DocumentComment> {
  const publicId = createPublicId();
  const bodyJson = JSON.stringify({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: bodyText }],
      },
    ],
  });
  await db
    .prepare(
      `INSERT INTO document_comments
         (public_id, document_id, author_id, body_json, body_text)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(publicId, documentId, authorId, bodyJson, bodyText)
    .run();

  const row = await commentSelect(db, documentId, publicId).first<CommentRow>();
  if (!row) throw new Error('评论创建后未能读取');
  return toDocumentComment(row, authorId, role);
}

export async function updateDocumentComment(
  db: D1Queryable,
  documentId: number,
  commentId: PublicId,
  authorId: number,
  role: DocumentRole,
  bodyText: string,
): Promise<DocumentComment | null> {
  const bodyJson = JSON.stringify({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: bodyText }],
      },
    ],
  });
  const updated = await db
    .prepare(
      `UPDATE document_comments
       SET body_json = ?,
           body_text = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE document_id = ?
         AND public_id = ?
         AND author_id = ?
         AND deleted_at IS NULL
       RETURNING public_id`,
    )
    .bind(bodyJson, bodyText, documentId, commentId, authorId)
    .first<{ public_id: PublicId }>();
  if (!updated) return null;
  const row = await commentSelect(db, documentId, updated.public_id).first<CommentRow>();
  return row ? toDocumentComment(row, authorId, role) : null;
}

export async function deleteDocumentComment(
  db: D1Queryable,
  documentId: number,
  commentId: PublicId,
  actorId: number,
  canDeleteAny: boolean,
): Promise<boolean> {
  const authorCondition = canDeleteAny ? '' : 'AND author_id = ?';
  const statement = db
    .prepare(
      `UPDATE document_comments
       SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE document_id = ?
         AND public_id = ?
         AND deleted_at IS NULL
         ${authorCondition}`,
    )
    .bind(documentId, commentId, ...(canDeleteAny ? [] : [actorId]));
  const result = await statement.run();
  return (result.meta.changes ?? 0) > 0;
}

export async function setDocumentCommentStatus(
  db: D1Queryable,
  documentId: number,
  commentId: PublicId,
  actorId: number,
  role: DocumentRole,
  status: 'open' | 'resolved',
): Promise<DocumentComment | null> {
  const updated = await db
    .prepare(
      `UPDATE document_comments
       SET status = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE document_id = ? AND public_id = ? AND deleted_at IS NULL
       RETURNING public_id`,
    )
    .bind(status, documentId, commentId)
    .first<{ public_id: PublicId }>();
  if (!updated) return null;
  const row = await commentSelect(db, documentId, updated.public_id).first<CommentRow>();
  return row ? toDocumentComment(row, actorId, role) : null;
}
