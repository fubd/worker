-- 真实用户 RUM：记录协作会话在各 host 上的 WS 握手与首次同步耗时。
CREATE TABLE IF NOT EXISTS preferred_ip_client_reports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  host        TEXT NOT NULL,
  country     TEXT,
  colo        TEXT,
  ok          INTEGER NOT NULL,
  ws_open_ms  REAL,
  sync_ms     REAL,
  error       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_preferred_ip_client_reports_host_time
  ON preferred_ip_client_reports (host, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_preferred_ip_client_reports_time
  ON preferred_ip_client_reports (created_at DESC);
