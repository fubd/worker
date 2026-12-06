import { Database } from 'bun:sqlite';

import { buildDocumentSearchClause } from '../src/worker/db/documents/search';

const documentCount = Math.min(
  Math.max(Number(process.env.SEARCH_BENCHMARK_DOCS ?? 20_000), 1_000),
  100_000,
);
const runs = Math.min(Math.max(Number(process.env.SEARCH_BENCHMARK_RUNS ?? 7), 3), 20);
const db = new Database(':memory:');

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE documents (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    content_text TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE VIRTUAL TABLE document_search_fts USING fts5(
    title,
    content_text,
    content='documents',
    content_rowid='id',
    tokenize='trigram'
  );
  CREATE TRIGGER documents_search_after_insert
  AFTER INSERT ON documents
  BEGIN
    INSERT INTO document_search_fts(rowid, title, content_text)
    VALUES (new.id, new.title, new.content_text);
  END;
`);

const phrases = ['数据库搜索', '协同编辑', '项目计划', '产品设计', '知识管理'];
const insert = db.prepare('INSERT INTO documents (id, title, content_text) VALUES (?, ?, ?)');
db.transaction(() => {
  for (let index = 1; index <= documentCount; index += 1) {
    const phrase = phrases[index % phrases.length];
    const body =
      index % 100 === 0
        ? `第 ${index} 篇文档讨论${phrase}，并记录检索性能、中文分词和发布计划。`
        : `第 ${index} 篇文档记录普通工作内容，包含 ${'项目进展'.repeat(12)}。`;
    insert.run(index, `文档 ${index} ${index % 97 === 0 ? phrase : ''}`.trim(), body);
  }
})();

interface QueryCase {
  label: string;
  query: string;
}

const cases: QueryCase[] = [
  { label: '中文三字查询', query: '数据库' },
  { label: '中文四字查询', query: '协同编辑' },
  { label: '中文两字回退', query: '项目' },
  { label: '低命中查询', query: '量子纠缠' },
];

function percentile(values: number[], ratio: number): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)] ?? 0;
}

function measure(sql: string, params: string[]): { p50: number; rows: number } {
  const statement = db.prepare(sql);
  const samples: number[] = [];
  let rows = 0;
  for (let index = 0; index < runs; index += 1) {
    const startedAt = performance.now();
    rows = statement.all(...params).length;
    samples.push(performance.now() - startedAt);
  }
  return { p50: Number(percentile(samples, 0.5).toFixed(3)), rows };
}

const results = cases.map(({ label, query }) => {
  const search = buildDocumentSearchClause('d', query);
  if (!search) throw new Error('基准查询不能为空');
  const selected = measure(
    `SELECT d.id
     FROM documents d
     WHERE d.deleted_at IS NULL AND ${search.sql}
     ORDER BY d.id
     LIMIT 100`,
    search.params,
  );
  const scan = measure(
    `SELECT d.id
     FROM documents d
     WHERE d.deleted_at IS NULL
       AND (
         instr(lower(d.title), lower(?)) > 0
         OR instr(lower(d.content_text), lower(?)) > 0
       )
     ORDER BY d.id
     LIMIT 100`,
    [query, query],
  );
  return {
    label,
    query,
    strategy: search.params.length === 2 ? 'substring' : 'fts5-trigram',
    selected,
    fullScan: scan,
    speedup: Number((scan.p50 / Math.max(selected.p50, 0.001)).toFixed(1)),
  };
});

const pageSize = Number((db.query('PRAGMA page_size').get() as { page_size: number }).page_size);
const pageCount = Number(
  (db.query('PRAGMA page_count').get() as { page_count: number }).page_count,
);

console.log(
  JSON.stringify(
    {
      documents: documentCount,
      runs,
      databaseBytes: pageSize * pageCount,
      queryPlan: db
        .query(
          `EXPLAIN QUERY PLAN
           SELECT d.id
           FROM documents d
           WHERE d.id IN (
             SELECT rowid
             FROM document_search_fts
             WHERE document_search_fts MATCH '"数据库"'
           )`,
        )
        .all(),
      results,
    },
    null,
    2,
  ),
);
