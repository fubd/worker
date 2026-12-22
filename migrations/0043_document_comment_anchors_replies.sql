-- 评论支持选中文字锚点与根评论下的回复串。
ALTER TABLE document_comments ADD COLUMN anchor_json TEXT;
ALTER TABLE document_comments ADD COLUMN parent_comment_id INTEGER;

CREATE INDEX idx_document_comments_parent
  ON document_comments (parent_comment_id);
