-- C2：文档直接成员权限。owner 继续保存在 documents.owner_id，不重复写入成员表。
CREATE TABLE IF NOT EXISTS document_members (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL,
  user_id     INTEGER NOT NULL,
  role        TEXT    NOT NULL,
  created_by  INTEGER NOT NULL,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (document_id, user_id),
  CHECK (role IN ('editor', 'commenter', 'viewer'))
);

CREATE INDEX IF NOT EXISTS idx_document_members_document_role
  ON document_members (document_id, role);

CREATE INDEX IF NOT EXISTS idx_document_members_user_updated
  ON document_members (user_id, updated_at DESC, document_id);
