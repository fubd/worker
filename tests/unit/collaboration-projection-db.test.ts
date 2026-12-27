import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';
import * as Y from 'yjs';

import type { PublicId } from '../../src/shared/ids';
import {
  projectCollaborationContent,
  recordCollaborationProjectionBaseline,
} from '../../src/worker/db/collaboration-projections';
import { projectCollaborationDocument } from '../../src/worker/collaboration/projection';
import { collaborationSeedFromContent } from '../../src/worker/collaboration/seed';
import type { D1Queryable } from '../../src/worker/types';

const DOCUMENT_ID = 'Abcdefghijklmnopqrstuvwx' as PublicId;

type SqliteStatement = {
  bind: (...params: unknown[]) => SqliteStatement;
  first: <T>() => Promise<T | null>;
  run: () => Promise<{ success: true; meta: { changes: number } }>;
  execute: () => { success: true; meta: { changes: number } };
};

function sqliteD1(database: Database): D1Queryable {
  const statement = (sql: string, params: unknown[] = []): SqliteStatement => ({
    bind: (...nextParams) => statement(sql, nextParams),
    first: async <T>() => database.query(sql).get(...params) as T | null,
    run: async () => ({
      success: true,
      meta: { changes: database.query(sql).run(...params).changes },
    }),
    execute: () => ({
      success: true,
      meta: { changes: database.query(sql).run(...params).changes },
    }),
  });

  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: SqliteStatement[]) => statements.map((item) => item.execute()),
  } as unknown as D1Queryable;
}

function createDocument(content: Record<string, unknown>): Y.Doc {
  const document = new Y.Doc();
  Y.applyUpdate(document, collaborationSeedFromContent(content));
  return document;
}

function createSchema(): Database {
  const database = new Database(':memory:');
  database.exec(`
    CREATE TABLE documents (
      id INTEGER PRIMARY KEY,
      public_id TEXT NOT NULL UNIQUE,
      owner_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      content_json TEXT NOT NULL,
      content_html TEXT NOT NULL,
      content_text TEXT NOT NULL,
      version INTEGER NOT NULL,
      content_revision INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE TABLE document_collaboration_projections (
      document_id INTEGER PRIMARY KEY,
      content_hash TEXT NOT NULL,
      projected_version INTEGER NOT NULL,
      projected_at TEXT NOT NULL
    );
    CREATE TABLE document_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL,
      owner_id INTEGER NOT NULL,
      version INTEGER NOT NULL,
      title TEXT NOT NULL,
      content_json TEXT NOT NULL,
      content_html TEXT NOT NULL,
      content_text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  return database;
}

describe('协作正文投影栅栏', () => {
  test('拒绝陈旧快照覆盖已经变化的 D1 正文', async () => {
    const database = createSchema();
    const d1 = sqliteD1(database);
    const initial = createDocument({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '初始正文' }] }],
    });
    const initialProjection = await projectCollaborationDocument(initial);
    database
      .query(
        `INSERT INTO documents (
           id, public_id, owner_id, title, content_json, content_html, content_text,
           version, content_revision, created_at, updated_at, deleted_at
         ) VALUES (1, ?, 7, '协作文档', ?, ?, ?, 5, 5, ?, ?, NULL)`,
      )
      .run(
        DOCUMENT_ID,
        initialProjection.contentJson,
        initialProjection.contentHtml,
        initialProjection.contentText,
        '2026-12-14T00:00:00.000Z',
        '2026-12-14T00:00:00.000Z',
      );

    const first = await projectCollaborationContent(d1, DOCUMENT_ID, initialProjection, 5);
    expect(first).toEqual({ kind: 'updated', contentRevision: 6 });

    const staleDocument = createDocument({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '陈旧快照' }] }],
    });
    const staleProjection = await projectCollaborationDocument(staleDocument);
    const conflict = await projectCollaborationContent(d1, DOCUMENT_ID, staleProjection, 5);

    expect(conflict).toEqual({ kind: 'conflict', contentRevision: 6 });
    const stored = database
      .query('SELECT content_json, content_revision FROM documents WHERE id = 1')
      .get() as { content_json: string; content_revision: number };
    expect(stored.content_json).toBe(initialProjection.contentJson);
    expect(stored.content_revision).toBe(6);

    const updated = await projectCollaborationContent(d1, DOCUMENT_ID, staleProjection, 6);
    expect(updated).toEqual({ kind: 'updated', contentRevision: 7 });
  });

  test('内容未变化时不推进修订号', async () => {
    const database = createSchema();
    const d1 = sqliteD1(database);
    const document = createDocument({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '保持不变' }] }],
    });
    const projection = await projectCollaborationDocument(document);
    database
      .query(
        `INSERT INTO documents (
           id, public_id, owner_id, title, content_json, content_html, content_text,
           version, content_revision, created_at, updated_at, deleted_at
         ) VALUES (1, ?, 7, '协作文档', ?, ?, ?, 3, 3, ?, ?, NULL)`,
      )
      .run(
        DOCUMENT_ID,
        projection.contentJson,
        projection.contentHtml,
        projection.contentText,
        '2026-12-14T00:00:00.000Z',
        '2026-12-14T00:00:00.000Z',
      );
    database
      .query(
        `INSERT INTO document_collaboration_projections (
           document_id, content_hash, projected_version, projected_at
         ) VALUES (1, ?, 3, ?)`,
      )
      .run(projection.contentHash, '2026-12-14T00:00:00.000Z');

    const result = await projectCollaborationContent(d1, DOCUMENT_ID, projection, 3);
    expect(result).toEqual({ kind: 'unchanged', contentRevision: 3 });
  });

  test('从数据库重置时登记基线，不把相同正文再次写成新版本', async () => {
    const database = createSchema();
    const d1 = sqliteD1(database);
    const document = createDocument({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '保存后的正文' }] }],
    });
    const projection = await projectCollaborationDocument(document);
    database
      .query(
        `INSERT INTO documents (
           id, public_id, owner_id, title, content_json, content_html, content_text,
           version, content_revision, created_at, updated_at, deleted_at
         ) VALUES (1, ?, 7, '协作文档', ?, ?, ?, 4, 4, ?, ?, NULL)`,
      )
      .run(
        DOCUMENT_ID,
        projection.contentJson,
        projection.contentHtml,
        projection.contentText,
        '2026-12-27T00:00:00.000Z',
        '2026-12-27T00:00:00.000Z',
      );

    expect(await recordCollaborationProjectionBaseline(d1, DOCUMENT_ID, projection, 4)).toBe(true);
    const result = await projectCollaborationContent(d1, DOCUMENT_ID, projection, 4);

    expect(result).toEqual({ kind: 'unchanged', contentRevision: 4 });
    const stored = database
      .query('SELECT version, content_revision FROM documents WHERE id = 1')
      .get() as { version: number; content_revision: number };
    expect(stored).toEqual({ version: 4, content_revision: 4 });
  });

  test('并发写入推进修订号后不写入错误的投影哈希', async () => {
    const database = createSchema();
    const baseD1 = sqliteD1(database);
    const initial = createDocument({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '初始正文' }] }],
    });
    const initialProjection = await projectCollaborationDocument(initial);
    database
      .query(
        `INSERT INTO documents (
           id, public_id, owner_id, title, content_json, content_html, content_text,
           version, content_revision, created_at, updated_at, deleted_at
         ) VALUES (1, ?, 7, '协作文档', ?, ?, ?, 5, 5, ?, ?, NULL)`,
      )
      .run(
        DOCUMENT_ID,
        initialProjection.contentJson,
        initialProjection.contentHtml,
        initialProjection.contentText,
        '2026-12-14T00:00:00.000Z',
        '2026-12-14T00:00:00.000Z',
      );

    const next = createDocument({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '新的正文' }] }],
    });
    const nextProjection = await projectCollaborationDocument(next);
    let advanced = false;
    const racingD1 = {
      prepare: (sql: string) => {
        let statement = baseD1.prepare(sql);
        const wrapped = {
          bind: (...params: unknown[]) => {
            statement = statement.bind(...params);
            return wrapped;
          },
          first: () => statement.first(),
          all: () => statement.all(),
          run: async () => {
            if (!advanced && sql.includes('UPDATE documents') && sql.includes('SET content_json')) {
              advanced = true;
              database
                .query(
                  `UPDATE documents
                   SET content_json = '{"type":"doc","content":[]}',
                       content_revision = 6,
                       version = 6
                   WHERE id = 1`,
                )
                .run();
            }
            return statement.run();
          },
        };
        return wrapped;
      },
    } as unknown as D1Queryable;

    const result = await projectCollaborationContent(racingD1, DOCUMENT_ID, nextProjection, 5);
    expect(result).toEqual({ kind: 'conflict', contentRevision: 6 });
    const projection = database
      .query('SELECT content_hash FROM document_collaboration_projections WHERE document_id = 1')
      .get() as { content_hash: string } | null;
    expect(projection).toBeNull();
  });

  test('迁移为已有文档建立正文修订号基线', () => {
    const database = new Database(':memory:');
    database.exec(`
      CREATE TABLE documents (
        id INTEGER PRIMARY KEY,
        version INTEGER NOT NULL
      );
      INSERT INTO documents (id, version) VALUES (1, 4);
    `);
    const migration = readFileSync(
      new URL('../../migrations/0032_document_content_revision.sql', import.meta.url),
      'utf8',
    );
    database.exec(migration);
    const row = database.query('SELECT content_revision FROM documents WHERE id = 1').get() as {
      content_revision: number;
    };
    expect(row.content_revision).toBe(4);
  });
});
