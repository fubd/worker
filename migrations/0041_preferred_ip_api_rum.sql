-- 真实用户 API RUM：记录实际同源 /api 请求的网络 TTFB、总耗时、响应字节与状态，供优选评分使用。
ALTER TABLE preferred_ip_client_reports ADD COLUMN api_method TEXT;
ALTER TABLE preferred_ip_client_reports ADD COLUMN api_path TEXT;
ALTER TABLE preferred_ip_client_reports ADD COLUMN api_status INTEGER;
ALTER TABLE preferred_ip_client_reports ADD COLUMN duration_ms REAL;
ALTER TABLE preferred_ip_client_reports ADD COLUMN bytes INTEGER;
