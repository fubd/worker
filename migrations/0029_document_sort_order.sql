-- 文档在同一分组、父文档、置顶和收藏范围内使用独立的手动顺序。
ALTER TABLE documents ADD COLUMN sort_order REAL NOT NULL DEFAULT 0;

-- 首次迁移沿用用户当前看到的顺序，避免部署后列表突然跳动。
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY owner_id, folder_id, parent_document_id, is_pinned, is_favorite
      ORDER BY updated_at DESC, id DESC
    ) * 1024.0 AS position
  FROM documents
  WHERE deleted_at IS NULL
)
UPDATE documents
SET sort_order = (
  SELECT ranked.position
  FROM ranked
  WHERE ranked.id = documents.id
)
WHERE deleted_at IS NULL;

CREATE INDEX idx_documents_owner_manual_order
  ON documents (
    owner_id,
    is_pinned DESC,
    is_favorite DESC,
    sort_order ASC,
    updated_at DESC,
    id DESC
  )
  WHERE deleted_at IS NULL;
