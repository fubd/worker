CREATE TABLE IF NOT EXISTS collaboration_tickets (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash   TEXT NOT NULL UNIQUE,
  document_id  INTEGER NOT NULL,
  user_id      INTEGER NOT NULL,
  role         TEXT NOT NULL CHECK (role IN ('owner', 'editor')),
  expires_at   TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_collaboration_tickets_expires
  ON collaboration_tickets (expires_at);

CREATE INDEX IF NOT EXISTS idx_collaboration_tickets_document_user
  ON collaboration_tickets (document_id, user_id, expires_at);
