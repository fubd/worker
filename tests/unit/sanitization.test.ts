import { describe, expect, test } from 'bun:test';

import { safeFileName } from '../../src/worker/routes/attachments';

describe('sanitization helpers', () => {
  test('removes ASCII control characters but preserves Unicode attachment names', () => {
    expect(safeFileName(' 雨燕\n\t✨.txt')).toBe('雨燕✨.txt');
    expect(safeFileName('a\x00b\x7fc\x7ed')).toBe('abc\u007ed');
    expect(safeFileName(' \n\t\x7f ')).toBe('附件');
  });
});
