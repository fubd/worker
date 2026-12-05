import type { PublicId } from '../../shared/ids';
import type {
  AssignableDocumentRole,
  NotificationItem,
  NotificationType,
} from '../../shared/types';
import type { D1Queryable } from '../types';
import { createPublicId } from './public-ids';
import { toIso } from './documents/columns';

interface NotificationRow {
  public_id: PublicId;
  type: NotificationType;
  payload_json: string;
  read_at: string | null;
  created_at: string;
  actor_username: string | null;
  actor_name: string;
  actor_avatar_url: string;
  document_public_id: PublicId;
  document_title: string;
  comment_public_id: PublicId | null;
  access_role: string | null;
}

function parsePayload(value: string): NotificationItem['payload'] {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const role = (parsed as { role?: unknown }).role;
    const excerpt = (parsed as { excerpt?: unknown }).excerpt;
    return {
      ...(role === 'editor' || role === 'commenter' || role === 'viewer' ? { role } : {}),
      ...(typeof excerpt === 'string' ? { excerpt: excerpt.slice(0, 180) } : {}),
    };
  } catch {
    return {};
  }
}

function accessRole(value: string | null): NotificationItem['document']['accessRole'] {
  return value === 'owner' || value === 'editor' || value === 'commenter' || value === 'viewer'
    ? value
    : null;
}

function toNotification(row: NotificationRow): NotificationItem {
  return {
    id: row.public_id,
    type: row.type,
    actor: {
      username: row.actor_username ?? '',
      name: row.actor_name,
      avatarUrl: row.actor_avatar_url,
    },
    document: {
      id: row.document_public_id,
      title: row.document_title,
      accessRole: accessRole(row.access_role),
    },
    commentId: row.comment_public_id,
    payload: parsePayload(row.payload_json),
    readAt: row.read_at ? toIso(row.read_at) : null,
    createdAt: toIso(row.created_at),
  };
}

export async function listNotifications(
  db: D1Queryable,
  recipientUserId: number,
  options: { limit?: number; offset?: number; unreadOnly?: boolean } = {},
): Promise<{ items: NotificationItem[]; nextCursor: string | null; unreadCount: number }> {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);
  const conditions = ['n.recipient_user_id = ?'];
  if (options.unreadOnly) conditions.push('n.read_at IS NULL');

  const [result, unread] = await Promise.all([
    db
      .prepare(
        `SELECT n.public_id, n.type, n.payload_json, n.read_at, n.created_at,
                actor.username AS actor_username,
                actor.display_name AS actor_name,
                actor.avatar_url AS actor_avatar_url,
                d.public_id AS document_public_id,
                d.title AS document_title,
                c.public_id AS comment_public_id,
                CASE
                  WHEN d.deleted_at IS NOT NULL THEN NULL
                  WHEN d.owner_id = n.recipient_user_id THEN 'owner'
                  ELSE (
                    SELECT m.role
                    FROM document_members m
                    WHERE m.document_id = n.document_id
                      AND m.user_id = n.recipient_user_id
                  )
                END AS access_role
         FROM notifications n
         JOIN users actor ON actor.id = n.actor_user_id
         JOIN documents d ON d.id = n.document_id
         LEFT JOIN document_comments c ON c.id = n.comment_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY n.created_at DESC, n.id DESC
         LIMIT ? OFFSET ?`,
      )
      .bind(recipientUserId, limit + 1, offset)
      .all<NotificationRow>(),
    db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM notifications
         WHERE recipient_user_id = ? AND read_at IS NULL`,
      )
      .bind(recipientUserId)
      .first<{ count: number }>(),
  ]);

  const rows = result.results ?? [];
  return {
    items: rows.slice(0, limit).map(toNotification),
    nextCursor: rows.length > limit ? String(offset + limit) : null,
    unreadCount: Number(unread?.count ?? 0),
  };
}

export async function getUnreadNotificationCount(
  db: D1Queryable,
  recipientUserId: number,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM notifications
       WHERE recipient_user_id = ? AND read_at IS NULL`,
    )
    .bind(recipientUserId)
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

export async function markNotificationRead(
  db: D1Queryable,
  recipientUserId: number,
  publicId: PublicId,
): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE notifications
       SET read_at = COALESCE(read_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
       WHERE public_id = ? AND recipient_user_id = ?`,
    )
    .bind(publicId, recipientUserId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

export async function markAllNotificationsRead(
  db: D1Queryable,
  recipientUserId: number,
): Promise<number> {
  const result = await db
    .prepare(
      `UPDATE notifications
       SET read_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE recipient_user_id = ? AND read_at IS NULL`,
    )
    .bind(recipientUserId)
    .run();
  return result.meta.changes ?? 0;
}

interface NotificationInsert {
  recipientUserId: number;
  actorUserId: number;
  type: NotificationType;
  documentId: number;
  commentId?: number;
  payload: Record<string, unknown>;
  dedupeKey: string;
}

function insertNotification(db: D1Queryable, input: NotificationInsert) {
  return db
    .prepare(
      `INSERT INTO notifications
         (public_id, recipient_user_id, actor_user_id, type, document_id, comment_id,
          payload_json, dedupe_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (recipient_user_id, dedupe_key) DO NOTHING`,
    )
    .bind(
      createPublicId(),
      input.recipientUserId,
      input.actorUserId,
      input.type,
      input.documentId,
      input.commentId ?? null,
      JSON.stringify(input.payload),
      input.dedupeKey,
    );
}

export async function createMemberNotification(
  db: D1Queryable,
  input: {
    documentId: number;
    ownerId: number;
    actorUserId: number;
    username: string;
    type: 'invite' | 'role_changed';
    role: AssignableDocumentRole;
  },
): Promise<void> {
  const target = await db
    .prepare(
      `SELECT u.id, d.title
       FROM users u
       JOIN document_members m ON m.user_id = u.id AND m.document_id = ?
       JOIN documents d ON d.id = m.document_id
       WHERE u.username = ? COLLATE NOCASE
         AND d.owner_id = ?`,
    )
    .bind(input.documentId, input.username, input.ownerId)
    .first<{ id: number; title: string }>();
  if (!target || target.id === input.actorUserId) return;
  const eventId = createPublicId();
  await insertNotification(db, {
    recipientUserId: target.id,
    actorUserId: input.actorUserId,
    type: input.type,
    documentId: input.documentId,
    payload: { role: input.role, excerpt: target.title },
    dedupeKey: `${input.type}:${eventId}`,
  }).run();
}

export async function createCommentNotifications(
  db: D1Queryable,
  input: {
    documentId: number;
    ownerId: number;
    actorUserId: number;
    commentPublicId: PublicId;
    bodyText: string;
    mentionUsernames: string[];
  },
): Promise<void> {
  const document = await db
    .prepare('SELECT title FROM documents WHERE id = ? AND owner_id = ?')
    .bind(input.documentId, input.ownerId)
    .first<{ title: string }>();
  if (!document) return;
  const comment = await db
    .prepare('SELECT id FROM document_comments WHERE document_id = ? AND public_id = ?')
    .bind(input.documentId, input.commentPublicId)
    .first<{ id: number }>();
  if (!comment) return;

  const usernames = [
    ...new Set(input.mentionUsernames.map((username) => username.trim()).filter(Boolean)),
  ].slice(0, 20);
  let mentioned: Array<{ id: number }> = [];
  if (usernames.length > 0) {
    const placeholders = usernames.map(() => '?').join(', ');
    const result = await db
      .prepare(
        `SELECT u.id
         FROM users u
         WHERE u.username COLLATE NOCASE IN (${placeholders})
           AND (
             u.id = ?
             OR EXISTS (
               SELECT 1 FROM document_members m
               WHERE m.document_id = ? AND m.user_id = u.id
             )
           )`,
      )
      .bind(...usernames, input.ownerId, input.documentId)
      .all<{ id: number }>();
    mentioned = result.results ?? [];
  }

  const mentionedIds = new Set(mentioned.map((user) => user.id));
  const excerpt = input.bodyText.trim().slice(0, 180);
  const statements = [];
  if (input.ownerId !== input.actorUserId && !mentionedIds.has(input.ownerId)) {
    statements.push(
      insertNotification(db, {
        recipientUserId: input.ownerId,
        actorUserId: input.actorUserId,
        type: 'comment',
        documentId: input.documentId,
        commentId: comment.id,
        payload: { excerpt },
        dedupeKey: `comment:${input.commentPublicId}:owner`,
      }),
    );
  }
  for (const user of mentioned) {
    if (user.id === input.actorUserId) continue;
    statements.push(
      insertNotification(db, {
        recipientUserId: user.id,
        actorUserId: input.actorUserId,
        type: 'mention',
        documentId: input.documentId,
        commentId: comment.id,
        payload: { excerpt },
        dedupeKey: `mention:${input.commentPublicId}:${user.id}`,
      }),
    );
  }
  if (statements.length > 0) await db.batch(statements);
}
