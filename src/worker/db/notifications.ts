import type { PublicId } from '../../shared/ids';
import type {
  AssignableDocumentRole,
  DocumentRole,
  NotificationItem,
  NotificationListResponse,
  NotificationPreferences,
  NotificationType,
  NotificationTypeFilter,
} from '../../shared/types';
import type { D1Queryable } from '../types';
import { chunkForD1 } from '../chunk';
import { createPublicId } from './public-ids';
import { toIso } from './row-values';

interface NotificationRow {
  public_id: PublicId;
  type: NotificationType;
  payload_json: string;
  read_at: string | null;
  created_at: string;
  actor_username: string | null;
  actor_name: string;
  actor_avatar_url: string;
  document_id: number | null;
  document_public_id: PublicId | null;
  document_title: string | null;
  comment_public_id: PublicId | null;
  folder_id: number | null;
  folder_public_id: PublicId | null;
  folder_name: string | null;
  folder_owner_id: number | null;
  access_role: string | null;
}

function parsePayload(value: string): NotificationItem['payload'] {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const role = (parsed as { role?: unknown }).role;
    const excerpt = (parsed as { excerpt?: unknown }).excerpt;
    const removed = (parsed as { removed?: unknown }).removed;
    const reply = (parsed as { reply?: unknown }).reply;
    return {
      ...(role === 'editor' || role === 'commenter' || role === 'viewer' ? { role } : {}),
      ...(typeof excerpt === 'string' ? { excerpt: excerpt.slice(0, 180) } : {}),
      ...(removed === true ? { removed: true } : {}),
      ...(reply === true ? { reply: true } : {}),
    };
  } catch {
    return {};
  }
}

function accessRole(value: string | null): DocumentRole | null {
  return value === 'owner' || value === 'editor' || value === 'commenter' || value === 'viewer'
    ? value
    : null;
}

export async function getNotificationPreferences(
  db: D1Queryable,
  userId: number,
): Promise<NotificationPreferences> {
  const row = await db
    .prepare(
      `SELECT comments_enabled, mentions_enabled, member_changes_enabled
       FROM notification_preferences
       WHERE user_id = ?`,
    )
    .bind(userId)
    .first<{
      comments_enabled: number;
      mentions_enabled: number;
      member_changes_enabled: number;
    }>();
  return {
    comments: row ? row.comments_enabled === 1 : true,
    mentions: row ? row.mentions_enabled === 1 : true,
    memberChanges: row ? row.member_changes_enabled === 1 : true,
  };
}

async function getNotificationPreferencesMap(
  db: D1Queryable,
  userIds: number[],
): Promise<Map<number, NotificationPreferences>> {
  const uniqueIds = [...new Set(userIds)];
  if (uniqueIds.length === 0) return new Map();
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const result = await db
    .prepare(
      `SELECT user_id, comments_enabled, mentions_enabled, member_changes_enabled
       FROM notification_preferences
       WHERE user_id IN (${placeholders})`,
    )
    .bind(...uniqueIds)
    .all<{
      user_id: number;
      comments_enabled: number;
      mentions_enabled: number;
      member_changes_enabled: number;
    }>();
  const preferences = new Map<number, NotificationPreferences>();
  for (const id of uniqueIds) {
    preferences.set(id, { comments: true, mentions: true, memberChanges: true });
  }
  for (const row of result.results ?? []) {
    preferences.set(row.user_id, {
      comments: row.comments_enabled === 1,
      mentions: row.mentions_enabled === 1,
      memberChanges: row.member_changes_enabled === 1,
    });
  }
  return preferences;
}

export async function updateNotificationPreferences(
  db: D1Queryable,
  userId: number,
  preferences: NotificationPreferences,
): Promise<NotificationPreferences> {
  await db
    .prepare(
      `INSERT INTO notification_preferences
         (user_id, comments_enabled, mentions_enabled, member_changes_enabled, updated_at)
       VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
       ON CONFLICT (user_id) DO UPDATE SET
         comments_enabled = excluded.comments_enabled,
         mentions_enabled = excluded.mentions_enabled,
         member_changes_enabled = excluded.member_changes_enabled,
         updated_at = excluded.updated_at`,
    )
    .bind(
      userId,
      preferences.comments ? 1 : 0,
      preferences.mentions ? 1 : 0,
      preferences.memberChanges ? 1 : 0,
    )
    .run();
  return preferences;
}

function toNotification(
  row: NotificationRow,
  recipientUserId: number,
  folderRoles: ReadonlyMap<number, AssignableDocumentRole>,
): NotificationItem | null {
  const payload = parsePayload(row.payload_json);
  const documentRole = accessRole(row.access_role);
  const folderRole =
    row.folder_owner_id !== null
      ? row.folder_owner_id === recipientUserId
        ? 'owner'
        : (folderRoles.get(row.folder_id ?? -1) ?? null)
      : null;
  const common = {
    id: row.public_id,
    type: row.type,
    actor: {
      username: row.actor_username ?? '',
      name: row.actor_name,
      avatarUrl: row.actor_avatar_url,
    },
    payload: {
      ...payload,
      ...(documentRole === null && folderRole === null ? { excerpt: undefined } : {}),
    },
    readAt: row.read_at ? toIso(row.read_at) : null,
    createdAt: toIso(row.created_at),
  };
  if (row.folder_public_id) {
    return {
      ...common,
      target: {
        kind: 'folder',
        folder: {
          id: row.folder_public_id,
          name: folderRole ? row.folder_name : null,
          accessRole: folderRole,
        },
      },
    };
  }
  if (!row.document_public_id) return null;
  return {
    ...common,
    target: {
      kind: 'document',
      document: {
        id: row.document_public_id,
        title: documentRole ? (row.document_title ?? '未命名文档') : '这篇文档',
        accessRole: documentRole,
      },
      commentId: row.comment_public_id,
    },
  };
}

async function resolveFolderRoles(
  db: D1Queryable,
  recipientUserId: number,
  folderIds: number[],
): Promise<Map<number, AssignableDocumentRole>> {
  const roles = new Map<number, AssignableDocumentRole>();
  for (const chunk of chunkForD1([...new Set(folderIds)])) {
    const placeholders = chunk.map(() => '?').join(', ');
    const result = await db
      .prepare(
        `WITH RECURSIVE ancestors(root_id, folder_id, parent_id, depth) AS (
           SELECT id, id, parent_id, 0
           FROM folders
           WHERE id IN (${placeholders})
           UNION ALL
           SELECT ancestors.root_id, parent.id, parent.parent_id, ancestors.depth + 1
           FROM ancestors
           JOIN folders parent ON parent.id = ancestors.parent_id
         ),
         ranked AS (
           SELECT ancestors.root_id, fm.role, ancestors.depth,
                  ROW_NUMBER() OVER (
                    PARTITION BY ancestors.root_id
                    ORDER BY ancestors.depth ASC
                  ) AS row_number
           FROM ancestors
           JOIN folder_members fm
             ON fm.folder_id = ancestors.folder_id
            AND fm.user_id = ?
         )
         SELECT root_id, role
         FROM ranked
         WHERE row_number = 1`,
      )
      .bind(...chunk, recipientUserId)
      .all<{ root_id: number; role: AssignableDocumentRole }>();
    for (const row of result.results ?? []) {
      roles.set(Number(row.root_id), row.role);
    }
  }
  return roles;
}

async function resolveDocumentRoles(
  db: D1Queryable,
  recipientUserId: number,
  documentIds: number[],
): Promise<Map<number, AssignableDocumentRole>> {
  const roles = new Map<number, AssignableDocumentRole>();
  for (const chunk of chunkForD1([...new Set(documentIds)])) {
    const placeholders = chunk.map(() => '?').join(', ');
    const result = await db
      .prepare(
        `WITH RECURSIVE ancestors(root_id, folder_id, parent_id, depth) AS (
           SELECT d.id, f.id, f.parent_id, 0
           FROM documents d
           JOIN folders f ON f.id = d.folder_id
           WHERE d.id IN (${placeholders}) AND d.deleted_at IS NULL
           UNION ALL
           SELECT ancestors.root_id, parent.id, parent.parent_id, ancestors.depth + 1
           FROM ancestors
           JOIN folders parent ON parent.id = ancestors.parent_id
         ),
         ranked AS (
           SELECT ancestors.root_id, fm.role, ancestors.depth,
                  ROW_NUMBER() OVER (
                    PARTITION BY ancestors.root_id
                    ORDER BY ancestors.depth ASC
                  ) AS row_number
           FROM ancestors
           JOIN folder_members fm
             ON fm.folder_id = ancestors.folder_id
            AND fm.user_id = ?
         )
         SELECT root_id, role
         FROM ranked
         WHERE row_number = 1`,
      )
      .bind(...chunk, recipientUserId)
      .all<{ root_id: number; role: AssignableDocumentRole }>();
    for (const row of result.results ?? []) {
      roles.set(Number(row.root_id), row.role);
    }
  }
  return roles;
}

export async function listNotifications(
  db: D1Queryable,
  recipientUserId: number,
  options: {
    limit?: number;
    offset?: number;
    unreadOnly?: boolean;
    type?: NotificationTypeFilter;
  } = {},
): Promise<NotificationListResponse> {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);
  const conditions = ['n.recipient_user_id = ?'];
  if (options.unreadOnly) conditions.push('n.read_at IS NULL');
  if (options.type === 'membership') conditions.push(`n.type IN ('invite', 'role_changed')`);
  if (options.type === 'comments') conditions.push(`n.type = 'comment'`);
  if (options.type === 'mentions') conditions.push(`n.type = 'mention'`);

  const [result, unread] = await Promise.all([
    db
      .prepare(
        `SELECT n.public_id, n.type, n.payload_json, n.read_at, n.created_at,
                actor.username AS actor_username,
                actor.display_name AS actor_name,
                actor.avatar_url AS actor_avatar_url,
                n.document_id,
                d.public_id AS document_public_id,
                d.title AS document_title,
                n.folder_id,
                f.public_id AS folder_public_id,
                f.name AS folder_name,
                f.owner_id AS folder_owner_id,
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
         LEFT JOIN documents d ON d.id = n.document_id
         LEFT JOIN folders f ON f.id = n.folder_id
         LEFT JOIN document_comments c ON c.id = n.comment_id
         WHERE ${conditions.join(' AND ')}
           AND (d.id IS NOT NULL OR f.id IS NOT NULL)
         ORDER BY n.created_at DESC, n.id DESC
         LIMIT ? OFFSET ?`,
      )
      .bind(recipientUserId, limit + 1, offset)
      .all<NotificationRow>(),
    db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM notifications n
         LEFT JOIN documents d ON d.id = n.document_id
         LEFT JOIN folders f ON f.id = n.folder_id
         WHERE n.recipient_user_id = ?
           AND n.read_at IS NULL
           AND (d.id IS NOT NULL OR f.id IS NOT NULL)`,
      )
      .bind(recipientUserId)
      .first<{ count: number }>(),
  ]);

  const rows = result.results ?? [];
  const folderIds = [
    ...new Set(
      rows
        .filter((row) => row.folder_id !== null && row.folder_owner_id !== recipientUserId)
        .map((row) => row.folder_id as number),
    ),
  ];
  const inheritedDocumentIds = [
    ...new Set(
      rows
        .filter(
          (row) =>
            row.document_id !== null && row.document_public_id !== null && row.access_role === null,
        )
        .map((row) => row.document_id)
        .filter((id): id is number => id !== null),
    ),
  ];
  const [folderRoles, documentRoles] = await Promise.all([
    resolveFolderRoles(db, recipientUserId, folderIds),
    resolveDocumentRoles(db, recipientUserId, inheritedDocumentIds),
  ]);
  for (const row of rows) {
    if (row.access_role === null && row.document_id !== null) {
      row.access_role = documentRoles.get(row.document_id) ?? null;
    }
  }
  return {
    items: rows
      .slice(0, limit)
      .map((row) => toNotification(row, recipientUserId, folderRoles))
      .filter((item): item is NotificationItem => item !== null),
    nextOffset: rows.length > limit ? offset + limit : null,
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
       FROM notifications n
       LEFT JOIN documents d ON d.id = n.document_id
       LEFT JOIN folders f ON f.id = n.folder_id
       WHERE n.recipient_user_id = ?
         AND n.read_at IS NULL
         AND (d.id IS NOT NULL OR f.id IS NOT NULL)`,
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
  documentId?: number;
  folderId?: number;
  commentId?: number;
  payload: Record<string, unknown>;
  dedupeKey: string;
}

function insertNotification(db: D1Queryable, input: NotificationInsert) {
  return db
    .prepare(
      `INSERT INTO notifications
         (public_id, recipient_user_id, actor_user_id, type, document_id, folder_id, comment_id,
          payload_json, dedupe_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (recipient_user_id, dedupe_key) DO NOTHING`,
    )
    .bind(
      createPublicId(),
      input.recipientUserId,
      input.actorUserId,
      input.type,
      input.documentId ?? null,
      input.folderId ?? null,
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
    eventId?: PublicId;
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
  if (
    input.type === 'role_changed' &&
    !(await getNotificationPreferences(db, target.id)).memberChanges
  ) {
    return;
  }
  const eventId = input.eventId ?? createPublicId();
  await insertNotification(db, {
    recipientUserId: target.id,
    actorUserId: input.actorUserId,
    type: input.type,
    documentId: input.documentId,
    payload: { role: input.role, excerpt: target.title },
    dedupeKey: `${input.type}:${eventId}`,
  }).run();
}

export async function createFolderMemberNotification(
  db: D1Queryable,
  input: {
    folderId: number;
    actorUserId: number;
    username: string;
    type: 'invite' | 'role_changed';
    role?: AssignableDocumentRole;
    removed?: boolean;
    eventId?: PublicId;
  },
): Promise<void> {
  const target = await db
    .prepare(
      `SELECT u.id, f.name
       FROM users u
       JOIN folders f ON f.id = ?
       WHERE u.username = ? COLLATE NOCASE`,
    )
    .bind(input.folderId, input.username)
    .first<{ id: number; name: string }>();
  if (!target || target.id === input.actorUserId) return;
  if (
    input.type === 'role_changed' &&
    !(await getNotificationPreferences(db, target.id)).memberChanges
  ) {
    return;
  }
  const eventId = input.eventId ?? createPublicId();
  await insertNotification(db, {
    recipientUserId: target.id,
    actorUserId: input.actorUserId,
    type: input.type,
    folderId: input.folderId,
    payload: {
      ...(input.role ? { role: input.role } : {}),
      ...(input.removed ? { removed: true } : {}),
      excerpt: target.name,
    },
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
    .prepare(
      `SELECT c.id, parent.author_id AS parent_author_id
       FROM document_comments c
       LEFT JOIN document_comments parent ON parent.id = c.parent_comment_id
       WHERE c.document_id = ? AND c.public_id = ?`,
    )
    .bind(input.documentId, input.commentPublicId)
    .first<{ id: number; parent_author_id: number | null }>();
  if (!comment) return;

  const usernames = [
    ...new Set(input.mentionUsernames.map((username) => username.trim()).filter(Boolean)),
  ].slice(0, 20);
  let mentioned: Array<{ id: number }> = [];
  if (usernames.length > 0) {
    const placeholders = usernames.map(() => '?').join(', ');
    const result = await db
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
         ),
         folder_access AS (
           SELECT DISTINCT fm.user_id
           FROM ancestors a
           JOIN folder_members fm ON fm.folder_id = a.id
         )
         SELECT u.id
         FROM users u
         WHERE u.username COLLATE NOCASE IN (${placeholders})
           AND (
             u.id = ?
             OR EXISTS (
               SELECT 1 FROM document_members m
               WHERE m.document_id = ? AND m.user_id = u.id
             )
             OR EXISTS (
               SELECT 1 FROM folder_access a
               WHERE a.user_id = u.id
             )
           )`,
      )
      .bind(input.documentId, ...usernames, input.ownerId, input.documentId)
      .all<{ id: number }>();
    mentioned = result.results ?? [];
  }

  const mentionedIds = new Set(mentioned.map((user) => user.id));
  const preferenceMap = await getNotificationPreferencesMap(db, [
    input.ownerId,
    ...mentioned.map((user) => user.id),
    ...(comment.parent_author_id ? [comment.parent_author_id] : []),
  ]);
  const ownerPreferences = preferenceMap.get(input.ownerId) ?? {
    comments: true,
    mentions: true,
    memberChanges: true,
  };
  const excerpt = input.bodyText.trim().slice(0, 180);
  const statements = [];
  if (
    input.ownerId !== input.actorUserId &&
    (!mentionedIds.has(input.ownerId) || !ownerPreferences.mentions) &&
    ownerPreferences.comments
  ) {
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
  const parentAuthorId = comment.parent_author_id;
  if (
    parentAuthorId &&
    parentAuthorId !== input.actorUserId &&
    parentAuthorId !== input.ownerId &&
    !mentionedIds.has(parentAuthorId) &&
    preferenceMap.get(parentAuthorId)?.comments
  ) {
    statements.push(
      insertNotification(db, {
        recipientUserId: parentAuthorId,
        actorUserId: input.actorUserId,
        type: 'comment',
        documentId: input.documentId,
        commentId: comment.id,
        payload: { excerpt, reply: true },
        dedupeKey: `reply:${input.commentPublicId}:${parentAuthorId}`,
      }),
    );
  }
  for (const user of mentioned) {
    if (user.id === input.actorUserId) continue;
    const preferences = preferenceMap.get(user.id);
    if (!preferences?.mentions) continue;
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
