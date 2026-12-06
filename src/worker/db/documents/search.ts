const FTS_MIN_QUERY_LENGTH = 3;

export interface DocumentSearchClause {
  params: string[];
  sql: string;
}

/**
 * FTS5 trigram 至少需要三个字符。中文两字词仍使用原有子串匹配，
 * 其余查询交给文档全文索引，避免每个请求扫描全部正文。
 */
export function buildDocumentSearchClause(
  alias: string,
  query: string | undefined,
): DocumentSearchClause | null {
  const normalized = query?.trim();
  if (!normalized) return null;

  if (Array.from(normalized).length < FTS_MIN_QUERY_LENGTH) {
    return {
      sql: `(instr(lower(${alias}.title), lower(?)) > 0 OR instr(lower(${alias}.content_text), lower(?)) > 0)`,
      params: [normalized, normalized],
    };
  }

  return {
    sql: `${alias}.id IN (
      SELECT rowid
      FROM document_search_fts
      WHERE document_search_fts MATCH ?
    )`,
    params: [ftsPhrase(normalized)],
  };
}

export function ftsPhrase(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}
