-- 旧创建逻辑只在未删除文档中取 MAX(sort_order)，删除后新建会复用回收站文档的 sort_order，
-- 恢复时出现并列导致刷新后顺序变化。按现有可见顺序重新编号全部文档（含回收站），
-- 保证同 owner 内顺序稳定且唯一。
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY owner_id, folder_id, parent_document_id, is_pinned, is_favorite
      ORDER BY sort_order ASC, updated_at DESC, id DESC
    ) * 1024.0 AS position
  FROM documents
)
UPDATE documents
SET sort_order = (
  SELECT ranked.position
  FROM ranked
  WHERE ranked.id = documents.id
);
