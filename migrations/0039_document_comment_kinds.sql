-- C2：评论支持“建议/修订”类型，作为权限模型与通知复用同一张表，不新增并行评论系统。
-- kind: comment（普通评论，默认）| suggestion（修改建议，带引用片段与修改意见）
ALTER TABLE document_comments ADD COLUMN kind TEXT NOT NULL DEFAULT 'comment';
-- 引用原文片段（可选，仅 suggestion 使用），用于在评论中展示“针对哪段文字提出建议”。
ALTER TABLE document_comments ADD COLUMN quote_text TEXT;
