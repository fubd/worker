CREATE TABLE IF NOT EXISTS document_collaboration_projections (
  document_id      INTEGER PRIMARY KEY,
  content_hash     TEXT    NOT NULL,
  projected_version INTEGER NOT NULL,
  projected_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
