-- 测试阶段确认旧数据无需兼容：直接移除文件夹模型，文档统一通过 parent_document_id 组成一棵树。
-- 清空旧通知（含文件夹邀请/角色变更通知），避免迁移 folder_id 目标。
DROP INDEX IF EXISTS idx_documents_owner_folder_active_updated;
ALTER TABLE documents DROP COLUMN folder_id;

DROP TABLE IF EXISTS folder_members;
DROP TABLE IF EXISTS folders;

DROP INDEX IF EXISTS idx_notifications_folder;
DROP TABLE IF EXISTS notifications;
CREATE TABLE notifications (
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
CREATE INDEX idx_notifications_document
  ON notifications (document_id, created_at DESC, id DESC);
CREATE INDEX idx_notifications_recipient_created
  ON notifications (recipient_user_id, read_at, created_at DESC, id DESC);
