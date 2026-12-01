import { describe, expect, test } from 'bun:test';

import { detectAvatarContentType } from '../../src/worker/avatar';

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
