import { describe, expect, test } from 'bun:test';

import {
  avatarObjectKey,
  avatarObjectKeysFromCanonicalKey,
  detectAvatarContentType,
} from '../../src/worker/avatar';
import { parseAvatarVariantSize } from '../../src/shared/avatar';

describe('avatar content detection', () => {
  test('accepts JPEG, PNG and WebP signatures', () => {
    expect(detectAvatarContentType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(
      detectAvatarContentType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe('image/png');
    expect(
      detectAvatarContentType(
        Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]),
      ),
    ).toBe('image/webp');
  });

  test('rejects unrelated or spoofed file content', () => {
    expect(detectAvatarContentType(new TextEncoder().encode('<svg></svg>'))).toBeNull();
    expect(detectAvatarContentType(Uint8Array.from([0x52, 0x49, 0x46, 0x46]))).toBeNull();
  });
});

describe('avatar variants', () => {
  test('only accepts supported variant sizes', () => {
    expect(parseAvatarVariantSize(null)).toBe(256);
    expect(parseAvatarVariantSize('32')).toBe(32);
    expect(parseAvatarVariantSize('256')).toBe(256);
    expect(parseAvatarVariantSize('48')).toBeNull();
    expect(parseAvatarVariantSize('32.5')).toBeNull();
  });

  test('keeps the canonical URL compatible and derives every stored object key', () => {
    const avatarId = 'AbCdEfGhIjKlMnOpQrStUvWx';
    expect(avatarObjectKey(avatarId, 256)).toBe(`avatars/${avatarId}`);
    expect(avatarObjectKey(avatarId, 32)).toBe(`avatars/${avatarId}.32`);
    expect(avatarObjectKeysFromCanonicalKey(`avatars/${avatarId}`)).toEqual([
      `avatars/${avatarId}.32`,
      `avatars/${avatarId}.64`,
      `avatars/${avatarId}.128`,
      `avatars/${avatarId}`,
    ]);
  });
});
