-- 一次性账号恢复码，仅保存哈希，使用后标记 used_at。
CREATE TABLE IF NOT EXISTS recovery_codes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  code_hash  TEXT    NOT NULL,
  used_at    TEXT,
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (user_id, code_hash)
);

CREATE INDEX IF NOT EXISTS idx_recovery_codes_user_used
  ON recovery_codes (user_id, used_at);
