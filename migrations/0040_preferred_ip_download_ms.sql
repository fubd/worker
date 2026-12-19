-- 大文件下载吞吐指标：固定 128KB 编辑器 vendor 静态资源的下载耗时，用于优选 IP 评分。
ALTER TABLE preferred_ip_samples ADD COLUMN download_ms REAL;
