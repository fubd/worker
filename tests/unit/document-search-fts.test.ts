import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';

const migration = readFileSync(
  new URL('../../migrations/0030_document_search_fts.sql', import.meta.url),
  'utf8',
);

describe('文档 FTS5 索引迁移', () => {
  test('插入、更新和删除会同步全文索引', () => {
    const db = new Database(':memory:');
    db.exec(`
      CREATE TABLE documents (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        content_text TEXT NOT NULL
      );
    `);
    db.exec(migration);

    db.exec(`
      INSERT INTO documents (id, title, content_text)
      VALUES (1, '雨燕计划', '今天讨论数据库搜索性能');
    `);
    expect(
      db
        .query(`SELECT rowid FROM document_search_fts WHERE document_search_fts MATCH '"数据库"'`)
        .all(),
    ).toEqual([{ rowid: 1 }]);

    db.exec(`UPDATE documents SET content_text = '现在讨论全文检索优化' WHERE id = 1`);
    expect(
      db
        .query(`SELECT rowid FROM document_search_fts WHERE document_search_fts MATCH '"数据库"'`)
        .all(),
    ).toEqual([]);
    expect(
      db
        .query(`SELECT rowid FROM document_search_fts WHERE document_search_fts MATCH '"全文检索"'`)
        .all(),
    ).toEqual([{ rowid: 1 }]);

    db.exec('DELETE FROM documents WHERE id = 1');
    expect(
      db
        .query(`SELECT rowid FROM document_search_fts WHERE document_search_fts MATCH '"全文检索"'`)
        .all(),
    ).toEqual([]);
  });
});
