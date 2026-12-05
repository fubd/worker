-- C1：文档页面级评论。v1 不启用文字选区锚点，但预留 anchor_json。
CREATE TABLE IF NOT EXISTS document_comments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id   TEXT    NOT NULL UNIQUE,
  document_id INTEGER NOT NULL,
  author_id   INTEGER NOT NULL,
  body_json   TEXT    NOT NULL,
  body_text   TEXT    NOT NULL,
  anchor_json TEXT,
  status      TEXT    NOT NULL DEFAULT 'open',
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  deleted_at  TEXT,
  CHECK (status IN ('open', 'resolved'))
);

CREATE INDEX IF NOT EXISTS idx_document_comments_document_created
  ON document_comments (document_id, deleted_at, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_document_comments_author_created
  ON document_comments (author_id, created_at DESC, id DESC);
