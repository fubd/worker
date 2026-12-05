-- B2：站内通知偏好。邀请始终送达，不提供关闭开关。
CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id                INTEGER PRIMARY KEY,
  comments_enabled       INTEGER NOT NULL DEFAULT 1 CHECK (comments_enabled IN (0, 1)),
  mentions_enabled       INTEGER NOT NULL DEFAULT 1 CHECK (mentions_enabled IN (0, 1)),
  member_changes_enabled INTEGER NOT NULL DEFAULT 1 CHECK (member_changes_enabled IN (0, 1)),
  updated_at             TEXT NOT NULL DEFAULT (datetime('now'))
);
