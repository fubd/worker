-- 自定义头像独立于 OAuth 提供方头像，避免用户登录时被第三方资料覆盖。
ALTER TABLE users ADD COLUMN provider_avatar_url TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN avatar_object_key TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN avatar_source TEXT NOT NULL DEFAULT 'none'
  CHECK (avatar_source IN ('none', 'provider', 'custom'));
ALTER TABLE users ADD COLUMN avatar_updated_at TEXT NOT NULL DEFAULT '';

UPDATE users
SET provider_avatar_url = avatar_url,
    avatar_source = CASE WHEN avatar_url = '' THEN 'none' ELSE 'provider' END,
    avatar_updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
