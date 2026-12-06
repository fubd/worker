-- 文档全文搜索索引。trigram 对中文连续文本支持子串匹配，短查询仍由应用层回退。
CREATE VIRTUAL TABLE document_search_fts USING fts5(
  title,
  content_text,
  content='documents',
  content_rowid='id',
  tokenize='trigram'
);

-- 为现有文档建立索引。
INSERT INTO document_search_fts(document_search_fts) VALUES('rebuild');

CREATE TRIGGER documents_search_after_insert
AFTER INSERT ON documents
BEGIN
  INSERT INTO document_search_fts(rowid, title, content_text)
  VALUES (new.id, new.title, new.content_text);
END;

CREATE TRIGGER documents_search_after_delete
AFTER DELETE ON documents
BEGIN
  INSERT INTO document_search_fts(document_search_fts, rowid, title, content_text)
  VALUES ('delete', old.id, old.title, old.content_text);
END;

CREATE TRIGGER documents_search_after_content_update
AFTER UPDATE OF title, content_text ON documents
BEGIN
  INSERT INTO document_search_fts(document_search_fts, rowid, title, content_text)
  VALUES ('delete', old.id, old.title, old.content_text);
  INSERT INTO document_search_fts(rowid, title, content_text)
  VALUES (new.id, new.title, new.content_text);
END;

