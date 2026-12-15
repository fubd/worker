import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import { listNotifications } from '../../src/worker/db/notifications';
import type { D1Queryable } from '../../src/worker/types';

type SqliteStatement = {
  bind: (...params: unknown[]) => SqliteStatement;
  first: <T>() => Promise<T | null>;
  all: <T>() => Promise<{ results: T[] }>;
};

function sqliteD1(database: Database): D1Queryable {
  const statement = (sql: string, params: unknown[] = []): SqliteStatement => ({
    bind: (...nextParams) => statement(sql, nextParams),
    first: async <T>() => database.query(sql).get(...params) as T | null,
    all: async <T>() => ({ results: database.query(sql).all(...params) as T[] }),
  });
  return { prepare: (sql: string) => statement(sql) } as unknown as D1Queryable;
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
      public_id TEXT NOT NULL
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
      created_at TEXT NOT NULL
    );
    INSERT INTO users (id, username, display_name, avatar_url) VALUES
      (1, 'owner', '所有者', ''),
      (2, 'editor', '协作者', '');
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
  test('忽略目标已不存在的通知并解析分组成员角色', async () => {
    const database = createSchema();
    const result = await listNotifications(sqliteD1(database), 2, { limit: 20 });

    expect(result.items).toHaveLength(1);
    expect(result.unreadCount).toBe(1);
    expect(result.items[0]).toMatchObject({
      target: {
        kind: 'folder',
        folder: {
          id: 'FolderBBBBBBBBBBBBBBBBBB' as PublicId,
          name: '共享分组',
          accessRole: 'editor',
        },
      },
    });
  });
});
