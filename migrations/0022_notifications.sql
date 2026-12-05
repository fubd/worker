-- C3：站内通知与评论 @提醒。通知只保存轻量摘要，点击时重新校验目标资源权限。
CREATE TABLE IF NOT EXISTS notifications (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id         TEXT    NOT NULL UNIQUE,
  recipient_user_id INTEGER NOT NULL,
  actor_user_id     INTEGER NOT NULL,
  type              TEXT    NOT NULL,
  document_id       INTEGER NOT NULL,
  comment_id        INTEGER,
  payload_json      TEXT    NOT NULL DEFAULT '{}',
  dedupe_key        TEXT    NOT NULL,
  read_at           TEXT,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (recipient_user_id, dedupe_key),
  CHECK (type IN ('invite', 'role_changed', 'comment', 'mention'))
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON notifications (recipient_user_id, read_at, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_document
  ON notifications (document_id, created_at DESC, id DESC);
