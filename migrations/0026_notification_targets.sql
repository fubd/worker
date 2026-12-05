-- 通知可以指向文档或分组。SQLite 无法直接放宽 document_id 的非空约束，
-- 因此重建表并保留已有通知。
ALTER TABLE notifications RENAME TO notifications_before_targets;

CREATE TABLE notifications (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id         TEXT    NOT NULL UNIQUE,
  recipient_user_id INTEGER NOT NULL,
  actor_user_id     INTEGER NOT NULL,
  type              TEXT    NOT NULL,
  document_id       INTEGER,
  folder_id         INTEGER,
  comment_id        INTEGER,
  payload_json      TEXT    NOT NULL DEFAULT '{}',
  dedupe_key        TEXT    NOT NULL,
  read_at           TEXT,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (recipient_user_id, dedupe_key),
  CHECK (type IN ('invite', 'role_changed', 'comment', 'mention')),
  CHECK (
    (document_id IS NOT NULL AND folder_id IS NULL)
    OR (document_id IS NULL AND folder_id IS NOT NULL)
  )
);

INSERT INTO notifications (
  id, public_id, recipient_user_id, actor_user_id, type, document_id,
  folder_id, comment_id, payload_json, dedupe_key, read_at, created_at
)
SELECT
  id, public_id, recipient_user_id, actor_user_id, type, document_id,
  NULL, comment_id, payload_json, dedupe_key, read_at, created_at
FROM notifications_before_targets;

DROP TABLE notifications_before_targets;

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON notifications (recipient_user_id, read_at, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_document
  ON notifications (document_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_folder
  ON notifications (folder_id, created_at DESC, id DESC);
