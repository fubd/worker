import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import {
  createCommentNotifications,
  getUnreadNotificationCount,
} from '../../src/worker/db/notifications';
import type { D1Queryable } from '../../src/worker/types';

type SqliteStatement = {
  sql: string;
  params: unknown[];
  bind: (...params: unknown[]) => SqliteStatement;
  first: <T>() => Promise<T | null>;
  all: <T>() => Promise<{ results: T[] }>;
  run: () => Promise<{ success: true; meta: { changes: number } }>;
};

function sqliteD1(database: Database): D1Queryable {
  const statement = (sql: string, params: unknown[] = []): SqliteStatement => ({
    sql,
    params,
    bind: (...nextParams) => statement(sql, nextParams),
    first: async <T>() => database.query(sql).get(...params) as T | null,
    all: async <T>() => ({ results: database.query(sql).all(...params) as T[] }),
    run: async () => {
      const result = database.query(sql).run(...params);
      return { success: true, meta: { changes: result.changes } };
    },
  });
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: SqliteStatement[]) =>
      database.transaction(() =>
        statements.map((item) => {
          const result = database.query(item.sql).run(...item.params);
          return { success: true, meta: { changes: result.changes } };
        }),
      )(),
  } as unknown as D1Queryable;
}

function createSchema(): Database {
  const database = new Database(':memory:');
  database.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY,
      username TEXT,
      display_name TEXT NOT NULL,
      avatar_url TEXT NOT NULL
    );
    CREATE TABLE folders (
      id INTEGER PRIMARY KEY,
      public_id TEXT NOT NULL,
      parent_id INTEGER,
      name TEXT NOT NULL,
      owner_id INTEGER NOT NULL
    );
    CREATE TABLE documents (
      id INTEGER PRIMARY KEY,
      public_id TEXT NOT NULL,
      title TEXT NOT NULL,
      owner_id INTEGER NOT NULL,
      folder_id INTEGER,
      deleted_at TEXT
    );
    CREATE TABLE document_comments (
      id INTEGER PRIMARY KEY,
      public_id TEXT NOT NULL,
      document_id INTEGER NOT NULL,
      author_id INTEGER NOT NULL,
      parent_comment_id INTEGER
    );
    CREATE TABLE notification_preferences (
      user_id INTEGER PRIMARY KEY,
      comments_enabled INTEGER NOT NULL,
      mentions_enabled INTEGER NOT NULL,
      member_changes_enabled INTEGER NOT NULL
    );
    CREATE TABLE document_members (
      document_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL
    );
    CREATE TABLE folder_members (
      folder_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL
    );
    CREATE TABLE notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      recipient_user_id INTEGER NOT NULL,
      actor_user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      document_id INTEGER,
      folder_id INTEGER,
      comment_id INTEGER,
      payload_json TEXT NOT NULL,
      dedupe_key TEXT NOT NULL,
      read_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (recipient_user_id, dedupe_key)
    );
    INSERT INTO users (id, username, display_name, avatar_url) VALUES
      (1, 'owner', '所有者', ''),
      (2, 'editor', '协作者', ''),
      (3, 'commenter', '回复者', '');
    INSERT INTO documents (id, public_id, title, owner_id, folder_id, deleted_at)
      VALUES (10, 'DocumentAAAAAAAAAAAAAA', '评论通知测试', 1, NULL, NULL);
    INSERT INTO document_members (document_id, user_id, role) VALUES
      (10, 2, 'editor'),
      (10, 3, 'commenter');
    INSERT INTO document_comments (id, public_id, document_id, author_id, parent_comment_id) VALUES
      (100, 'CommentRootAAAAAAAAAAAAA', 10, 2, NULL),
      (101, 'CommentReplyAAAAAAAAAAAA', 10, 3, 100);
    INSERT INTO folders (id, public_id, parent_id, name, owner_id) VALUES
      (2, 'FolderBBBBBBBBBBBBBBBBBB', NULL, '共享分组', 1);
    INSERT INTO folder_members (folder_id, user_id, role) VALUES (2, 2, 'editor');
    INSERT INTO notifications (
      public_id, recipient_user_id, actor_user_id, type, folder_id,
      payload_json, dedupe_key, created_at
    ) VALUES
      ('NotificationAAAAAAAAAAAA', 2, 1, 'invite', 2, '{"role":"editor"}', 'invite:1', '2026-12-14T00:00:00.000Z'),
      ('NotificationBBBBBBBBBBBB', 2, 1, 'invite', 99, '{"role":"editor"}', 'invite:2', '2026-12-14T00:01:00.000Z');
  `);
  return database;
}

describe('notification listing', () => {
  test('回复别人的评论时通知原评论作者，同时不重复通知所有者', async () => {
    const database = createSchema();
    const db = sqliteD1(database);
    await createCommentNotifications(db, {
      documentId: 10,
      ownerId: 1,
      actorUserId: 3,
      commentPublicId: 'CommentReplyAAAAAAAAAAAA' as PublicId,
      bodyText: '同意，我稍后补充',
      mentionUsernames: [],
    });
    const rows = database
      .query(
        `SELECT recipient_user_id AS recipient, type, payload_json AS payload
         FROM notifications WHERE recipient_user_id IN (1, 2)
           AND type = 'comment'
         ORDER BY recipient_user_id`,
      )
      .all() as Array<{ recipient: number; type: string; payload: string }>;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ recipient: 1, type: 'comment' });
    expect(JSON.parse(rows[0].payload)).toEqual({ excerpt: '同意，我稍后补充' });
    expect(rows[1]).toMatchObject({ recipient: 2, type: 'comment' });
    expect(JSON.parse(rows[1].payload)).toEqual({ excerpt: '同意，我稍后补充', reply: true });
  });

  test('未读数量只统计仍存在的文档通知', async () => {
    const database = createSchema();
    database
      .query(
        `INSERT INTO notifications (
           public_id, recipient_user_id, actor_user_id, type, document_id,
           payload_json, dedupe_key, created_at
         ) VALUES (?, 2, 1, 'comment', 10, '{}', 'comment:1', ?)`,
      )
      .run('NotificationCCCCCCCCCCCC', '2026-12-14T00:02:00.000Z');

    expect(await getUnreadNotificationCount(sqliteD1(database), 2)).toBe(1);
  });
});
