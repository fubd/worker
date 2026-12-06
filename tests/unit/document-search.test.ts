import { describe, expect, test } from 'bun:test';

import { buildDocumentSearchClause, ftsPhrase } from '../../src/worker/db/documents/search';

describe('文档搜索条件', () => {
  test('空查询不增加条件', () => {
    expect(buildDocumentSearchClause('d', '   ')).toBeNull();
  });

  test('两字以内中文查询保留子串匹配', () => {
    expect(buildDocumentSearchClause('d', ' 项目 ')).toEqual({
      sql: '(instr(lower(d.title), lower(?)) > 0 OR instr(lower(d.content_text), lower(?)) > 0)',
      params: ['项目', '项目'],
    });
  });

  test('三字以上查询使用 FTS5 短语', () => {
    expect(buildDocumentSearchClause('d', '数据库 搜索')).toEqual({
      sql: `d.id IN (
      SELECT rowid
      FROM document_search_fts
      WHERE document_search_fts MATCH ?
    )`,
      params: ['"数据库 搜索"'],
    });
  });

  test('FTS5 短语会转义双引号', () => {
    expect(ftsPhrase('数据库 "搜索"')).toBe('"数据库 ""搜索"""');
  });
});
