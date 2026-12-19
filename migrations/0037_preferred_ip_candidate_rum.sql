-- RUM 2.0：真实用户浏览器按候选子域测速并上报。
ALTER TABLE preferred_ip_client_reports ADD COLUMN ip TEXT;
ALTER TABLE preferred_ip_client_reports ADD COLUMN ttfb_ms REAL;

CREATE INDEX IF NOT EXISTS idx_preferred_ip_client_reports_ip_time
  ON preferred_ip_client_reports (ip, created_at DESC);
