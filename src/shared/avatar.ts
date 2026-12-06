export const AVATAR_VARIANT_SIZES = [32, 64, 128, 256] as const;

export type AvatarVariantSize = (typeof AVATAR_VARIANT_SIZES)[number];

export const DEFAULT_AVATAR_VARIANT_SIZE: AvatarVariantSize = 256;

export function isAvatarVariantSize(value: number): value is AvatarVariantSize {
  return AVATAR_VARIANT_SIZES.includes(value as AvatarVariantSize);
}

export function parseAvatarVariantSize(value: string | null): AvatarVariantSize | null {
  if (value === null || value === '') return DEFAULT_AVATAR_VARIANT_SIZE;
  const size = Number(value);
  return Number.isInteger(size) && isAvatarVariantSize(size) ? size : null;
}
