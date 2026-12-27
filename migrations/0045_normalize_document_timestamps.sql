-- 统一文档时间格式，避免 datetime('now') 的空格格式与 ISO 格式直接按字符串比较时顺序错乱。
UPDATE documents
SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at)
WHERE created_at NOT LIKE '%Z';

UPDATE documents
SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at)
WHERE updated_at NOT LIKE '%Z';

UPDATE documents
SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', deleted_at)
WHERE deleted_at IS NOT NULL AND deleted_at NOT LIKE '%Z';

UPDATE documents
SET last_viewed_at = strftime('%Y-%m-%dT%H:%M:%fZ', last_viewed_at)
WHERE last_viewed_at IS NOT NULL AND last_viewed_at NOT LIKE '%Z';

UPDATE document_versions
SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at)
WHERE created_at NOT LIKE '%Z';
