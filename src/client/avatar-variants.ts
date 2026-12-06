import {
  AVATAR_VARIANT_SIZES,
  DEFAULT_AVATAR_VARIANT_SIZE,
  type AvatarVariantSize,
} from '@/shared/avatar';

function isCustomAvatarUrl(avatarUrl: string): boolean {
  return /^\/api\/avatars\/[A-Za-z0-9]{24}$/.test(avatarUrl);
}

export function avatarVariantUrl(
  avatarUrl: string,
  size: AvatarVariantSize = DEFAULT_AVATAR_VARIANT_SIZE,
): string {
  if (!isCustomAvatarUrl(avatarUrl)) return avatarUrl;
  return `${avatarUrl}?size=${size}`;
}

export function avatarVariantSrcSet(avatarUrl: string): string | undefined {
  if (!isCustomAvatarUrl(avatarUrl)) return undefined;
  return AVATAR_VARIANT_SIZES.map((size) => `${avatarVariantUrl(avatarUrl, size)} ${size}w`).join(
    ', ',
  );
}
