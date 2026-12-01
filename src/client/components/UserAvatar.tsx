import { useState } from 'react';
import { Avatar } from 'antd';

import type { AuthUser } from '@/shared/types';

const AVATAR_COLORS = ['#4f7fe8', '#2f9b94', '#8b6ed6', '#d27a45', '#4b8dbb', '#a45f8d'];

function avatarColor(userId: number): string {
  return AVATAR_COLORS[Math.abs(userId) % AVATAR_COLORS.length];
}

export function UserAvatar({
  user,
  size,
  className,
}: {
  user: AuthUser;
  size: number;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const showImage = Boolean(user.avatarUrl) && failedUrl !== user.avatarUrl;
  const imageLoaded = loadedUrl === user.avatarUrl;
  const initial = user.name.trim().slice(0, 1).toUpperCase() || '?';
  const image = showImage ? (
    <span className="swan-user-avatar-image">
      <span className="swan-user-avatar-initial" aria-hidden="true">
        {initial}
      </span>
      <img
        className={imageLoaded ? 'is-loaded' : undefined}
        src={user.avatarUrl}
        alt={user.name}
        loading="eager"
        decoding="async"
        fetchPriority="high"
        onLoad={() => setLoadedUrl(user.avatarUrl)}
        onError={() => setFailedUrl(user.avatarUrl)}
      />
    </span>
  ) : undefined;

  return (
    <Avatar
      size={size}
      src={image}
      alt={user.name}
      className={className}
      style={{ backgroundColor: avatarColor(user.id), color: '#fff' }}
      onError={() => {
        setFailedUrl(user.avatarUrl);
        return false;
      }}
    >
      {initial}
    </Avatar>
  );
}
