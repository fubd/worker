-- C4：分组成员。文档访问优先取直接成员，其次取最近的父分组成员。
CREATE TABLE IF NOT EXISTS folder_members (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  folder_id  INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,
  role       TEXT    NOT NULL,
  created_by INTEGER NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (folder_id, user_id),
  CHECK (role IN ('editor', 'commenter', 'viewer'))
);

CREATE INDEX IF NOT EXISTS idx_folder_members_folder_role
  ON folder_members (folder_id, role);

CREATE INDEX IF NOT EXISTS idx_folder_members_user_updated
  ON folder_members (user_id, updated_at DESC);
