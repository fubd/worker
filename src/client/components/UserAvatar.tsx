import { useState } from 'react';
import { Avatar } from 'antd';

import type { AuthUser } from '@/shared/types';
import { avatarVariantSrcSet } from '../avatar-variants';

const AVATAR_COLORS = ['#4f7fe8', '#2f9b94', '#8b6ed6', '#d27a45', '#4b8dbb', '#a45f8d'];

type AvatarUser = Pick<AuthUser, 'name' | 'avatarUrl'> & Partial<Pick<AuthUser, 'id'>>;

function avatarColor(seed: number | string): string {
  const value =
    typeof seed === 'number'
      ? Math.abs(seed)
      : Array.from(seed).reduce((hash, character) => hash + character.charCodeAt(0), 0);
  return AVATAR_COLORS[value % AVATAR_COLORS.length];
}

export function UserAvatar({
  user,
  size,
  className,
}: {
  user: AvatarUser;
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
        srcSet={avatarVariantSrcSet(user.avatarUrl)}
        sizes={`${size}px`}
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
      style={{ backgroundColor: avatarColor(user.id ?? user.name), color: '#fff' }}
      onError={() => {
        setFailedUrl(user.avatarUrl);
        return false;
      }}
    >
      {initial}
    </Avatar>
  );
}
