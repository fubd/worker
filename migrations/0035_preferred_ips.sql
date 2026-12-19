-- 优选 IP 调度：候选、探测样本与当前状态
CREATE TABLE IF NOT EXISTS preferred_ip_candidates (
  ip         TEXT PRIMARY KEY,
  enabled    INTEGER NOT NULL DEFAULT 1,
  note       TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO preferred_ip_candidates (ip, note) VALUES
  ('104.26.4.8', 'HKG'),
  ('104.20.23.154', 'HKG'),
  ('172.65.165.78', 'LAX'),
  ('103.31.4.199', 'DEN'),
  ('104.24.170.147', 'LAX'),
  ('104.21.6.19', 'official LAX'),
  ('172.67.134.44', 'official LAX');

CREATE TABLE IF NOT EXISTS preferred_ip_samples (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ip          TEXT NOT NULL,
  probe_id    TEXT NOT NULL,
  measured_at TEXT NOT NULL,
  ok          INTEGER NOT NULL,
  connect_ms  REAL,
  tls_ms      REAL,
  ttfb_ms     REAL,
  ws_open_ms  REAL,
  sync_ms     REAL,
  colo        TEXT,
  error       TEXT
);

CREATE INDEX IF NOT EXISTS idx_preferred_ip_samples_ip_time
  ON preferred_ip_samples (ip, measured_at DESC);
CREATE INDEX IF NOT EXISTS idx_preferred_ip_samples_time
  ON preferred_ip_samples (measured_at DESC);

CREATE TABLE IF NOT EXISTS preferred_ip_state (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
