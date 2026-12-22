-- 评论系统收敛为单一普通评论：清空旧评论与评论通知，移除修改建议、引用原文、解决状态和选区锚点字段。
-- 旧数据不再兼容，直接重建为最终结构。
DELETE FROM notifications WHERE type IN ('comment', 'mention');
DROP TABLE document_comments;

CREATE TABLE document_comments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id   TEXT    NOT NULL UNIQUE,
  document_id INTEGER NOT NULL,
  author_id   INTEGER NOT NULL,
  body_json   TEXT    NOT NULL,
  body_text   TEXT    NOT NULL,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  deleted_at  TEXT
);

CREATE INDEX idx_document_comments_document_created
  ON document_comments (document_id, deleted_at, created_at DESC, id DESC);

CREATE INDEX idx_document_comments_author_created
  ON document_comments (author_id, created_at DESC, id DESC);
