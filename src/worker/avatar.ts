import {
  AVATAR_VARIANT_SIZES,
  DEFAULT_AVATAR_VARIANT_SIZE,
  type AvatarVariantSize,
} from '../shared/avatar';

export const MAX_AVATAR_FILE_SIZE = 512 * 1024;

export type AvatarContentType = 'image/jpeg' | 'image/png' | 'image/webp';

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((value, index) => bytes[offset + index] === value);
}

export function detectAvatarContentType(bytes: Uint8Array): AvatarContentType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'image/webp';
  }
  return null;
}

export function avatarObjectKey(avatarId: string, size: AvatarVariantSize): string {
  const canonicalKey = `avatars/${avatarId}`;
  return size === DEFAULT_AVATAR_VARIANT_SIZE ? canonicalKey : `${canonicalKey}.${size}`;
}

export function avatarObjectKeys(avatarId: string): string[] {
  return AVATAR_VARIANT_SIZES.map((size) => avatarObjectKey(avatarId, size));
}

export function avatarObjectKeysFromCanonicalKey(objectKey: string): string[] {
  const match = /^avatars\/([A-Za-z0-9]{24})$/.exec(objectKey);
  return match?.[1] ? avatarObjectKeys(match[1]) : [objectKey];
}
