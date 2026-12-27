import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import { DOCUMENT_ATTACHMENT_LIMIT } from '../../src/shared/limits';
import { createAttachment } from '../../src/worker/db/attachments';
import { AttachmentQuotaExceededError } from '../../src/worker/quota';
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
  return {
    prepare: (sql: string) => statement(sql),
  } as unknown as D1Queryable;
}

function createSchema(): Database {
  const database = new Database(':memory:');
  database.exec(`
    CREATE TABLE documents (
      id INTEGER PRIMARY KEY,
      public_id TEXT NOT NULL UNIQUE,
      owner_id INTEGER NOT NULL,
      deleted_at TEXT
    );
    CREATE TABLE document_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      owner_id INTEGER NOT NULL,
      document_id INTEGER NOT NULL,
      object_key TEXT NOT NULL,
      file_name TEXT NOT NULL,
      content_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    INSERT INTO documents (id, public_id, owner_id, deleted_at)
    VALUES (1, 'Document0000000000000001', 1, NULL);
  `);
  return database;
}

describe('附件额度写入约束', () => {
  test('同一文档达到数量上限后，数据库拒绝新的附件记录', async () => {
    const database = createSchema();
    const db = sqliteD1(database);
    const documentId = 'Document0000000000000001' as PublicId;
    for (let index = 0; index < DOCUMENT_ATTACHMENT_LIMIT; index += 1) {
      await createAttachment(db, 1, documentId, {
        publicId: `Attachment${String(index).padStart(14, '0')}` as PublicId,
        objectKey: `object-${index}`,
        fileName: `${index}.txt`,
        contentType: 'text/plain',
        size: 1,
      });
    }
    const anotherDocumentId = 'Document0000000000000002' as PublicId;
    database
      .query(
        `INSERT INTO documents (id, public_id, owner_id, deleted_at)
         VALUES (2, ?, 1, NULL)`,
      )
      .run(anotherDocumentId);
    expect(
      await createAttachment(db, 1, anotherDocumentId, {
        publicId: 'Attachment0000000000009998' as PublicId,
        objectKey: 'object-other-document',
        fileName: 'other.txt',
        contentType: 'text/plain',
        size: 1,
      }),
    ).not.toBeNull();

    await expect(
      createAttachment(db, 1, documentId, {
        publicId: 'Attachment0000000000009999' as PublicId,
        objectKey: 'object-over-limit',
        fileName: 'overflow.txt',
        contentType: 'text/plain',
        size: 1,
      }),
    ).rejects.toBeInstanceOf(AttachmentQuotaExceededError);
    expect(database.query('SELECT COUNT(*) AS count FROM document_attachments').get()).toEqual({
      count: DOCUMENT_ATTACHMENT_LIMIT + 1,
    });
  });
});
