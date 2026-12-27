import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import { decodeDocumentListCursor } from '../../src/shared/pagination';
import { createDocument } from '../../src/worker/db/documents/create';
import { reorderDocument } from '../../src/worker/db/documents/ordering';
import { listDocuments } from '../../src/worker/db/documents/queries';
import { DocumentQuotaExceededError } from '../../src/worker/quota';
import { USER_DOCUMENT_LIMIT } from '../../src/shared/limits';
import type { D1Queryable } from '../../src/worker/types';

type SqliteStatement = {
  bind: (...params: unknown[]) => SqliteStatement;
  first: <T>() => Promise<T | null>;
  all: <T>() => Promise<{ results: T[] }>;
  run: () => Promise<{ success: true; meta: { changes: number } }>;
};

function sqliteD1(database: Database): D1Queryable {
  const statement = (sql: string, params: unknown[] = []): SqliteStatement => ({
    bind: (...nextParams) => statement(sql, nextParams),
    first: async <T>() => database.query(sql).get(...params) as T | null,
    all: async <T>() => ({ results: database.query(sql).all(...params) as T[] }),
    run: async () => ({
      success: true,
      meta: { changes: database.query(sql).run(...params).changes },
    }),
  });

  return {
    prepare: (sql: string) => statement(sql),
  } as unknown as D1Queryable;
}

function createSchema(): Database {
  const database = new Database(':memory:');
  database.exec(`
    CREATE TABLE folders (
      id INTEGER PRIMARY KEY,
      public_id TEXT NOT NULL,
      owner_id INTEGER NOT NULL
    );
    CREATE TABLE documents (
      id INTEGER PRIMARY KEY,
      public_id TEXT NOT NULL UNIQUE,
      owner_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      content_text TEXT NOT NULL,
      folder_id INTEGER,
      parent_document_id INTEGER,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      sort_order REAL NOT NULL DEFAULT 0,
      last_viewed_at TEXT,
      share_id TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT '2026-12-14T00:00:00.000Z',
      updated_at TEXT NOT NULL DEFAULT '2026-12-14T00:00:00.000Z',
      deleted_at TEXT
    );
  `);
  return database;
}

function insertDocument(
  database: Database,
  id: number,
  options: { pinned?: boolean; favorite?: boolean; sortOrder?: number } = {},
): void {
  database
    .query(
      `INSERT INTO documents (
         id, public_id, owner_id, title, content_text, folder_id, parent_document_id,
         is_favorite, is_pinned, sort_order, last_viewed_at, share_id, version,
         created_at, updated_at, deleted_at
       ) VALUES (?, ?, 1, ?, '', NULL, NULL, ?, ?, ?, NULL, NULL, 1, ?, ?, NULL)`,
    )
    .run(
      id,
      `Document${String(id).padStart(16, '0')}`,
      `文档 ${id}`,
      options.favorite ? 1 : 0,
      options.pinned ? 1 : 0,
      options.sortOrder ?? id * 1024,
      '2026-12-14T00:00:00.000Z',
      '2026-12-14T00:00:00.000Z',
    );
}

describe('manual document list pagination', () => {
  test('跨置顶和收藏边界时不会漏掉文档', async () => {
    const database = createSchema();
    insertDocument(database, 1, { pinned: true, favorite: true, sortOrder: 1024 });
    insertDocument(database, 2, { pinned: true, favorite: false, sortOrder: 2048 });
    insertDocument(database, 3, { pinned: false, favorite: true, sortOrder: 3072 });
    insertDocument(database, 4, { pinned: false, favorite: false, sortOrder: 4096 });
    insertDocument(database, 5, { pinned: false, favorite: false, sortOrder: 5120 });
    const d1 = sqliteD1(database);

    const seen: PublicId[] = [];
    let cursor: ReturnType<typeof decodeDocumentListCursor> = null;
    do {
      const page = await listDocuments(d1, 1, {
        limit: 2,
        sort: 'manual',
        cursor,
      });
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor ? decodeDocumentListCursor(page.nextCursor) : null;
    } while (cursor);

    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    expect(seen[0]).toBe('Document0000000000000001');
    expect(seen[4]).toBe('Document0000000000000005');
  });
});

describe('新建文档排序（与前端 prepend 一致）', () => {
  test('createDocument uses MIN(sort_order)-1024 so newly created root doc is first in manual order', async () => {
    const database = createSchema();
    insertDocument(database, 1, { sortOrder: 1024 });
    insertDocument(database, 2, { sortOrder: 2048 });
    const d1 = sqliteD1(database);
    database.exec('ALTER TABLE folders ADD COLUMN name TEXT;');
    database.exec("ALTER TABLE documents ADD COLUMN content_json TEXT NOT NULL DEFAULT '{}';");
    database.exec("ALTER TABLE documents ADD COLUMN content_html TEXT NOT NULL DEFAULT '';");
    const created = await createDocument(d1, 1, '新根文档');
    const page = await listDocuments(d1, 1, { sort: 'manual' });
    expect(page.items[0]?.id).toBe(created.id);
    expect(page.items.map((item) => item.title)).toContain('新根文档');
    const row = database
      .query('SELECT sort_order FROM documents WHERE public_id = ?')
      .get(created.id) as { sort_order: number };
    expect(row.sort_order).toBe(0);
  });
});

describe('手动排序精度', () => {
  test('相邻位置无法再取中点时先重排作用域再插入', async () => {
    const database = createSchema();
    database.exec("ALTER TABLE documents ADD COLUMN content_json TEXT NOT NULL DEFAULT '{}';");
    database.exec("ALTER TABLE documents ADD COLUMN content_html TEXT NOT NULL DEFAULT '';");
    insertDocument(database, 1, { sortOrder: 1 });
    insertDocument(database, 2, { sortOrder: 1 + Number.EPSILON });
    insertDocument(database, 3, { sortOrder: 3 });
    insertDocument(database, 4, { sortOrder: 1024 });
    database
      .query('UPDATE documents SET deleted_at = ? WHERE id = 4')
      .run('2026-12-15T00:00:00.000Z');

    const result = await reorderDocument(
      sqliteD1(database),
      1,
      'Document0000000000000003' as PublicId,
      'Document0000000000000002' as PublicId,
      'before',
    );

    expect(result?.document.sortOrder).toBe(1536);
    expect(
      database
        .query(
          `SELECT COUNT(*) AS count, COUNT(DISTINCT sort_order) AS distinct_count
           FROM documents
           WHERE owner_id = 1 AND parent_document_id IS NULL
             AND is_pinned = 0 AND is_favorite = 0`,
        )
        .get(),
    ).toEqual({ count: 4, distinct_count: 4 });
  });
});

describe('文档额度写入约束', () => {
  test('并发请求绕过路由预检后，数据库也不会写入超额文档', async () => {
    const database = createSchema();
    database.exec("ALTER TABLE documents ADD COLUMN content_json TEXT NOT NULL DEFAULT '{}';");
    database.exec("ALTER TABLE documents ADD COLUMN content_html TEXT NOT NULL DEFAULT '';");
    for (let index = 1; index <= USER_DOCUMENT_LIMIT; index += 1) {
      insertDocument(database, index);
    }

    await expect(createDocument(sqliteD1(database), 1, '超出额度的文档')).rejects.toBeInstanceOf(
      DocumentQuotaExceededError,
    );
    expect(
      database.query('SELECT COUNT(*) AS count FROM documents WHERE owner_id = 1').get(),
    ).toEqual({ count: USER_DOCUMENT_LIMIT });
  });
});
