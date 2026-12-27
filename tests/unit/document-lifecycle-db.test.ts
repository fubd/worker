import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import {
  deleteDocument,
  permanentlyDeleteDocument,
  restoreDocument,
} from '../../src/worker/db/documents/lifecycle';
import type { D1Queryable } from '../../src/worker/types';

type Stmt = {
  sql: string;
  params: unknown[];
  bind: (...params: unknown[]) => Stmt;
  all: <T>() => Promise<{ results: T[] }>;
  first: <T>() => Promise<T | null>;
  run: () => Promise<{ success: true; meta: { changes: number } }>;
};

function d1(database: Database): D1Queryable {
  const statement = (sql: string, params: unknown[] = []): Stmt => ({
    sql,
    params,
    bind: (...next) => statement(sql, next),
    all: async <T>() => ({ results: database.query(sql).all(...params) as T[] }),
    first: async <T>() => database.query(sql).get(...params) as T | null,
    run: async () => ({
      success: true,
      meta: { changes: database.query(sql).run(...params).changes },
    }),
  });
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: Stmt[]) =>
      database.transaction(() =>
        statements.map((item) => {
          if (/\bRETURNING\b/i.test(item.sql)) {
            const results = database.query(item.sql).all(...item.params);
            return {
              success: true,
              meta: { changes: results.length },
              results,
            };
          }
          return {
            success: true,
            meta: { changes: database.query(item.sql).run(...item.params).changes },
          };
        }),
      )(),
  } as unknown as D1Queryable;
}

function schema(): Database {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE folders (id INTEGER PRIMARY KEY, public_id TEXT NOT NULL, owner_id INTEGER NOT NULL, name TEXT);
    CREATE TABLE documents (
      id INTEGER PRIMARY KEY, public_id TEXT NOT NULL UNIQUE, owner_id INTEGER NOT NULL,
      title TEXT NOT NULL, content_json TEXT NOT NULL DEFAULT '{}', content_html TEXT NOT NULL DEFAULT '',
      content_text TEXT NOT NULL DEFAULT '', folder_id INTEGER, parent_document_id INTEGER,
      is_favorite INTEGER NOT NULL DEFAULT 0, is_pinned INTEGER NOT NULL DEFAULT 0,
      sort_order REAL NOT NULL DEFAULT 0, last_viewed_at TEXT, share_id TEXT,
      version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT '2026-01-01T00:00:00Z',
      updated_at TEXT NOT NULL DEFAULT '2026-01-01T00:00:00Z', deleted_at TEXT
    );
    CREATE TABLE document_attachments (
      owner_id INTEGER NOT NULL, document_id INTEGER NOT NULL, object_key TEXT NOT NULL
    );
    CREATE TABLE document_collaboration_projections (document_id INTEGER NOT NULL);
    CREATE TABLE document_versions (owner_id INTEGER NOT NULL, document_id INTEGER NOT NULL);
    CREATE TABLE notifications (document_id INTEGER NOT NULL);
    CREATE TABLE document_members (document_id INTEGER NOT NULL);
    CREATE TABLE document_comments (document_id INTEGER NOT NULL);
    CREATE TABLE collaboration_tickets (document_id INTEGER NOT NULL);
  `);
  return db;
}

function insert(
  db: Database,
  id: number,
  publicId: string,
  parentId: number | null = null,
  deletedAt: string | null = null,
) {
  db.query(
    `INSERT INTO documents (id, public_id, owner_id, title, parent_document_id, sort_order, deleted_at)
     VALUES (?, ?, 1, ?, ?, ?, ?)`,
  ).run(id, publicId, `doc-${id}`, parentId, id * 1024, deletedAt);
}

const asId = (value: string) => value as PublicId;

describe('文档树生命周期', () => {
  test('删除父文档会级联软删除后代，不留下活跃的孤儿', async () => {
    const db = schema();
    insert(db, 1, 'parent000000000000000001');
    insert(db, 2, 'child1000000000000000002', 1);
    insert(db, 3, 'grandchild00000000000003', 2);
    const d = d1(db);
    const deleted = await deleteDocument(d, 1, asId('parent000000000000000001'));
    expect(deleted).toHaveLength(3);
    const rows = db.query('SELECT id, deleted_at FROM documents ORDER BY id').all() as Array<{
      id: number;
      deleted_at: string | null;
    }>;
    expect(rows.every((row) => row.deleted_at !== null)).toBe(true);
    // 同一批删除共享 deleted_at，恢复时可以按批次还原
    expect(new Set(rows.map((row) => row.deleted_at)).size).toBe(1);
  });

  test('恢复父文档会恢复同一批删除的后代，但不会复活更早单独删除的子文档', async () => {
    const db = schema();
    insert(db, 1, 'parent000000000000000001');
    insert(db, 2, 'child1000000000000000002', 1, '2026-01-01T00:00:00.000Z');
    insert(db, 3, 'child2000000000000000003', 1);
    const d = d1(db);
    await deleteDocument(d, 1, asId('parent000000000000000001'));
    const restored = await restoreDocument(d, 1, asId('parent000000000000000001'));
    expect(restored?.id).toBe('parent000000000000000001');
    const rows = db
      .query('SELECT public_id, deleted_at FROM documents ORDER BY id')
      .all() as Array<{ public_id: string; deleted_at: string | null }>;
    expect(rows[0]?.deleted_at).toBeNull();
    expect(rows[1]?.deleted_at).toBe('2026-01-01T00:00:00.000Z');
    expect(rows[2]?.deleted_at).toBeNull();
  });

  test('恢复随父文档被级联删除的子文档时，会一并恢复父级避免再次不可见', async () => {
    const db = schema();
    insert(db, 1, 'parent000000000000000001');
    insert(db, 2, 'child1000000000000000002', 1);
    const d = d1(db);
    await deleteDocument(d, 1, asId('parent000000000000000001'));
    const restored = await restoreDocument(d, 1, asId('child1000000000000000002'));
    expect(restored?.id).toBe('child1000000000000000002');
    const active = db
      .query('SELECT COUNT(*) AS count FROM documents WHERE deleted_at IS NULL')
      .get() as { count: number };
    expect(active.count).toBe(2);
  });

  test('恢复根节点按真实祖先层级选择，不依赖自增 id 大小', async () => {
    const db = schema();
    insert(db, 10, 'parent000000000000000010');
    insert(db, 1, 'child000000000000000001', 10);
    const d = d1(db);
    await deleteDocument(d, 1, asId('parent000000000000000010'));

    const restored = await restoreDocument(d, 1, asId('child000000000000000001'));
    expect(restored?.parentId).toBe('parent000000000000000010');
    const active = db
      .query('SELECT COUNT(*) AS count FROM documents WHERE deleted_at IS NULL')
      .get() as { count: number };
    expect(active.count).toBe(2);
  });

  test('永久删除执行前被恢复的子树不会被误删', async () => {
    const db = schema();
    insert(db, 1, 'parent000000000000000001');
    insert(db, 2, 'child1000000000000000002', 1);
    insert(db, 3, 'child2000000000000000003', 1);
    const base = d1(db);
    await deleteDocument(base, 1, asId('parent000000000000000001'));
    db.exec(`
      INSERT INTO document_attachments (owner_id, document_id, object_key)
      VALUES (1, 1, 'keep-parent'), (1, 2, 'keep-child'), (1, 3, 'delete-child');
      INSERT INTO document_comments (document_id) VALUES (1), (2), (3);
    `);
    const racing: D1Queryable = {
      prepare: (query) => base.prepare(query),
      batch: async (statements) => {
        db.query('UPDATE documents SET deleted_at = NULL WHERE id IN (1, 2)').run();
        return base.batch(statements);
      },
    };

    const result = await permanentlyDeleteDocument(racing, 1, asId('parent000000000000000001'));

    expect(result?.deletedIds).toEqual(['child2000000000000000003']);
    expect(result?.objectKeys).toEqual(['delete-child']);
    expect(db.query('SELECT id FROM documents ORDER BY id').all()).toEqual([{ id: 1 }, { id: 2 }]);
    expect(
      db.query('SELECT object_key FROM document_attachments ORDER BY object_key').all(),
    ).toEqual([{ object_key: 'keep-child' }, { object_key: 'keep-parent' }]);
    expect(
      db.query('SELECT document_id FROM document_comments ORDER BY document_id').all(),
    ).toEqual([{ document_id: 1 }, { document_id: 2 }]);
  });

  test('永久删除大量回收站后代时不受绑定参数数量限制', async () => {
    const db = schema();
    insert(db, 1, 'parent000000000000000001');
    for (let index = 2; index <= 150; index += 1) {
      insert(db, index, `child${String(index).padStart(19, '0')}`, 1);
    }
    const d = d1(db);
    await deleteDocument(d, 1, asId('parent000000000000000001'));

    const result = await permanentlyDeleteDocument(d, 1, asId('parent000000000000000001'));
    expect(result?.deletedIds).toHaveLength(150);
    const remaining = db.query('SELECT COUNT(*) AS count FROM documents').get() as {
      count: number;
    };
    expect(remaining.count).toBe(0);
  });
});
