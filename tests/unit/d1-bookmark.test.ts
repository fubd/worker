import { describe, expect, test } from 'bun:test';

import { newerD1Bookmark } from '../../src/shared/d1-bookmark';

describe('D1 bookmark', () => {
  test('advances when a newer bookmark arrives', () => {
    expect(newerD1Bookmark('bookmark-1', 'bookmark-2')).toBe('bookmark-2');
  });

  test('does not regress when an older response arrives late', () => {
    expect(newerD1Bookmark('bookmark-2', 'bookmark-1')).toBe('bookmark-2');
  });

  test('keeps the current bookmark when the response has none', () => {
    expect(newerD1Bookmark('bookmark-2', null)).toBe('bookmark-2');
  });
});
