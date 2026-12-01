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
  const showImage = Boolean(user.avatarUrl) && failedUrl !== user.avatarUrl;

  return (
    <Avatar
      size={size}
      src={showImage ? user.avatarUrl : undefined}
      alt={user.name}
      className={className}
      style={showImage ? undefined : { backgroundColor: avatarColor(user.id), color: '#fff' }}
      onError={() => {
        setFailedUrl(user.avatarUrl);
        return false;
      }}
    >
      {user.name.slice(0, 1).toUpperCase()}
    </Avatar>
  );
}
