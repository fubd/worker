import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import { moveDocumentsToFolder } from '../../src/worker/db/documents/batch';
import type { D1Queryable } from '../../src/worker/types';

const FOLDER_A = 'FolderAAAAAAAAAAAAAAAAAA';
const FOLDER_B = 'FolderBBBBBBBBBBBBBBBBBB';
const ROOT = 'DocumentAAAAAAAAAAAAAAAA';
const CHILD = 'DocumentBBBBBBBBBBBBBBBB';
const GRANDCHILD = 'DocumentCCCCCCCCCCCCCCCC';

type SqliteResult = { success: true; results: unknown[]; meta: { changes: number } };

type SqliteStatement = {
  bind: (...params: unknown[]) => SqliteStatement;
  execute: () => SqliteResult;
};

function sqliteD1(database: Database): D1Queryable {
  const statement = (sql: string, params: unknown[] = []): SqliteStatement => ({
    bind: (...nextParams) => statement(sql, nextParams),
    execute: () => {
      const prepared = database.query(sql);
      if (/\bRETURNING\b/i.test(sql) || /^\s*SELECT\b/i.test(sql)) {
        const rows = prepared.all(...params) as unknown[];
        return { success: true, results: rows, meta: { changes: rows.length } };
      }
      const result = prepared.run(...params);
      return {
        success: true,
        results: [],
        meta: { changes: result.changes },
      };
    },
  });

  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: SqliteStatement[]) => statements.map((item) => item.execute()),
  } as unknown as D1Queryable;
}

function createDatabase(): Database {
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
      folder_id INTEGER,
      parent_document_id INTEGER,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      sort_order REAL NOT NULL DEFAULT 0,
      deleted_at TEXT
    );
    INSERT INTO folders (id, public_id, owner_id) VALUES
      (1, '${FOLDER_A}', 1),
      (2, '${FOLDER_B}', 1);
    INSERT INTO documents (
      id, public_id, owner_id, title, folder_id, parent_document_id
    ) VALUES
      (1, '${ROOT}', 1, '根文档', 1, NULL),
      (2, '${CHILD}', 1, '子文档', 1, 1),
      (3, '${GRANDCHILD}', 1, '孙文档', 1, 2);
  `);
  return database;
}

function snapshot(database: Database) {
  return database
    .query('SELECT public_id, folder_id, parent_document_id FROM documents ORDER BY id')
    .all() as Array<{
    public_id: PublicId;
    folder_id: number | null;
    parent_document_id: number | null;
  }>;
}

describe('batch move documents', () => {
  test('移动父文档时子树一起进入目标分组并保留父子关系', async () => {
    const database = createDatabase();
    const moved = await moveDocumentsToFolder(
      sqliteD1(database),
      1,
      [ROOT as PublicId],
      FOLDER_B as PublicId,
    );

    expect(moved).toEqual([ROOT]);
    expect(snapshot(database)).toEqual([
      { public_id: ROOT, folder_id: 2, parent_document_id: null },
      { public_id: CHILD, folder_id: 2, parent_document_id: 1 },
      { public_id: GRANDCHILD, folder_id: 2, parent_document_id: 2 },
    ]);
  });

  test('同时移动父文档和子文档时选中文档都成为目标分组顶层', async () => {
    const database = createDatabase();
    const moved = await moveDocumentsToFolder(
      sqliteD1(database),
      1,
      [ROOT as PublicId, CHILD as PublicId],
      FOLDER_B as PublicId,
    );

    expect(moved).toEqual([ROOT, CHILD]);
    expect(snapshot(database)).toEqual([
      { public_id: ROOT, folder_id: 2, parent_document_id: null },
      { public_id: CHILD, folder_id: 2, parent_document_id: null },
      { public_id: GRANDCHILD, folder_id: 2, parent_document_id: 2 },
    ]);
  });

  test('单独移动子文档时解除与原父文档的关系', async () => {
    const database = createDatabase();
    const moved = await moveDocumentsToFolder(
      sqliteD1(database),
      1,
      [CHILD as PublicId],
      FOLDER_B as PublicId,
    );

    expect(moved).toEqual([CHILD]);
    expect(snapshot(database)).toEqual([
      { public_id: ROOT, folder_id: 1, parent_document_id: null },
      { public_id: CHILD, folder_id: 2, parent_document_id: null },
      { public_id: GRANDCHILD, folder_id: 2, parent_document_id: 2 },
    ]);
  });
});
