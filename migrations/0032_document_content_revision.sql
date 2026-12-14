-- 正文独立修订号：标题保存不推进它，正文写入、版本恢复和协作投影都会推进。
-- Durable Object 快照用该值判断自己是否仍与 D1 正文一致，避免陈旧快照覆盖外部写入。
ALTER TABLE documents
  ADD COLUMN content_revision INTEGER NOT NULL DEFAULT 1 CHECK (content_revision > 0);

UPDATE documents
SET content_revision = version;
