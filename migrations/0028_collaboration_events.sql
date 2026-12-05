-- B3：实时协作的低频诊断事件。不记录 awareness 或每次编辑。
CREATE TABLE IF NOT EXISTS collaboration_events (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  document_public_id  TEXT NOT NULL,
  user_id             INTEGER,
  event_type          TEXT NOT NULL,
  details_json        TEXT NOT NULL DEFAULT '{}',
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (event_type IN (
    'ticket_issued',
    'ticket_rejected',
    'connection_open',
    'connection_close',
    'access_revoked',
    'access_check_failed',
    'projection_failed',
    'projection_recovered',
    'snapshot_incomplete',
    'seed_failed'
  ))
);

CREATE INDEX IF NOT EXISTS idx_collaboration_events_document_created
  ON collaboration_events (document_public_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_collaboration_events_type_created
  ON collaboration_events (event_type, created_at DESC);
