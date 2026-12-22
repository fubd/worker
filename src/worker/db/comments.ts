import type { PublicId } from '../../shared/ids';
import type {
  DocumentComment,
  DocumentCommentAnchor,
  DocumentCommentAuthor,
  DocumentCommentListResponse,
  DocumentRole,
} from '../../shared/types';
import type { D1Queryable } from '../types';
import { createPublicId } from './public-ids';
import { toIso } from './row-values';

interface CommentRow {
  id: number;
  public_id: PublicId;
  author_id: number;
  body_json: string;
  body_text: string;
  anchor_json: string | null;
  parent_comment_id: number | null;
  parent_public_id: PublicId | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
}

const COMMENT_COLUMNS = `
  c.id, c.public_id, c.author_id, c.body_json, c.body_text, c.anchor_json, c.parent_comment_id,
  parent.public_id AS parent_public_id,
  c.created_at, c.updated_at, c.deleted_at,
  u.username, u.display_name, u.avatar_url
`;

const COMMENT_JOINS = `
  LEFT JOIN users u ON u.id = c.author_id
  LEFT JOIN document_comments parent ON parent.id = c.parent_comment_id
`;

function extractMentionUsernames(value: string): string[] {
  try {
    const root = JSON.parse(value) as unknown;
    const usernames = new Set<string>();
    const visit = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      const record = node as Record<string, unknown>;
      if (record.type === 'mention') {
        const attrs = record.attrs;
        if (attrs && typeof attrs === 'object' && !Array.isArray(attrs)) {
          const id = (attrs as Record<string, unknown>).id;
          if (typeof id === 'string' && id.trim()) usernames.add(id.trim());
        }
      }
      const content = record.content;
      if (Array.isArray(content)) content.forEach(visit);
    };
    visit(root);
    return [...usernames];
  } catch {
    return [];
  }
}

export function buildCommentBodyJson(bodyText: string, mentionUsernames: string[] = []) {
  const mentions = [
    ...new Set(mentionUsernames.map((username) => username.trim()).filter(Boolean)),
  ].sort((left, right) => right.length - left.length);
  if (mentions.length === 0) {
    return JSON.stringify({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: bodyText }],
        },
      ],
    });
  }

  const matcher = new RegExp(
    `(@(?:${mentions.map((username) => username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))`,
    'gi',
  );
  const content: Array<Record<string, unknown>> = [];
  let cursor = 0;
  for (const match of bodyText.matchAll(matcher)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      content.push({ type: 'text', text: bodyText.slice(cursor, index) });
    }
    const label = match[0];
    const username = label.slice(1);
    content.push({
      type: 'mention',
      attrs: { id: username, label },
    });
    cursor = index + label.length;
  }
  if (cursor < bodyText.length) {
    content.push({ type: 'text', text: bodyText.slice(cursor) });
  }
  return JSON.stringify({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content,
      },
    ],
  });
}

export function parseCommentAnchor(value: string | null): DocumentCommentAnchor | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<DocumentCommentAnchor>;
    if (!parsed || typeof parsed !== 'object') return null;
    const { quote, prefix, suffix, start, end } = parsed;
    if (
      typeof quote !== 'string' ||
      !quote.trim() ||
      quote.length > 500 ||
      typeof prefix !== 'string' ||
      prefix.length > 80 ||
      typeof suffix !== 'string' ||
      suffix.length > 80 ||
      typeof start !== 'number' ||
      !Number.isInteger(start) ||
      start < 0 ||
      typeof end !== 'number' ||
      !Number.isInteger(end) ||
      end <= start ||
      end - start !== quote.length
    ) {
      return null;
    }
    return { quote, prefix, suffix, start, end };
  } catch {
    return null;
  }
}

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
    mentionUsernames: deleted ? [] : extractMentionUsernames(row.body_json),
    anchor: deleted ? null : parseCommentAnchor(row.anchor_json),
    parentId: row.parent_public_id ?? null,
    replies: [],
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
       ${COMMENT_JOINS}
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
): Promise<DocumentCommentListResponse> {
  const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);
  const result = await db
    .prepare(
      `SELECT ${COMMENT_COLUMNS}
       FROM document_comments c
       ${COMMENT_JOINS}
       WHERE c.document_id = ? AND c.parent_comment_id IS NULL
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT ? OFFSET ?`,
    )
    .bind(documentId, limit + 1, offset)
    .all<CommentRow>();
  const rows = result.results ?? [];
  const pageRows = rows.slice(0, limit);
  const items = pageRows.map((row) => toDocumentComment(row, actorId, role));

  if (pageRows.length > 0) {
    const placeholders = pageRows.map(() => '?').join(', ');
    const replies = await db
      .prepare(
        `SELECT ${COMMENT_COLUMNS}
         FROM document_comments c
         ${COMMENT_JOINS}
         WHERE c.parent_comment_id IN (${placeholders})
         ORDER BY c.created_at ASC, c.id ASC`,
      )
      .bind(...pageRows.map((row) => row.id))
      .all<CommentRow>();
    const rootsById = new Map(items.map((item) => [item.id, item]));
    for (const row of replies.results ?? []) {
      const root = row.parent_public_id ? rootsById.get(row.parent_public_id) : undefined;
      if (root) root.replies.push(toDocumentComment(row, actorId, role));
    }
  }

  return {
    items,
    nextOffset: rows.length > limit ? offset + limit : null,
    canComment: role !== 'viewer',
  };
}

export async function createDocumentComment(
  db: D1Queryable,
  documentId: number,
  authorId: number,
  role: DocumentRole,
  bodyText: string,
  mentionUsernames: string[] = [],
  options: { parentId?: PublicId | null; anchor?: DocumentCommentAnchor | null } = {},
): Promise<DocumentComment | null> {
  let parentCommentId: number | null = null;
  if (options.parentId) {
    const parent = await db
      .prepare(
        `SELECT c.id, c.parent_comment_id
         FROM document_comments c
         WHERE c.document_id = ? AND c.public_id = ? AND c.deleted_at IS NULL`,
      )
      .bind(documentId, options.parentId)
      .first<{ id: number; parent_comment_id: number | null }>();
    if (!parent) return null;
    parentCommentId = parent.parent_comment_id ?? parent.id;
  }

  const publicId = createPublicId();
  const bodyJson = buildCommentBodyJson(bodyText, mentionUsernames);
  const anchorJson =
    parentCommentId === null && options.anchor ? JSON.stringify(options.anchor) : null;
  await db
    .prepare(
      `INSERT INTO document_comments
         (public_id, document_id, author_id, body_json, body_text, anchor_json, parent_comment_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(publicId, documentId, authorId, bodyJson, bodyText, anchorJson, parentCommentId)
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
  mentionUsernames: string[] = [],
): Promise<DocumentComment | null> {
  const bodyJson = buildCommentBodyJson(bodyText, mentionUsernames);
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
