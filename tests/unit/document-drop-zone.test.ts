import { describe, expect, test } from 'bun:test';

import { documentDropPlacement } from '../../src/client/document-drop-zone';

describe('文档拖拽命中区域', () => {
  test('按当前行高度划分上下与内部区域，展开子文档不影响父行判定', () => {
    const top = 100;
    const height = 36;
    expect(documentDropPlacement(top + 10, top, height, true, true)).toBe('before');
    expect(documentDropPlacement(top + 18, top, height, true, true)).toBe('inside');
    expect(documentDropPlacement(top + 26, top, height, true, true)).toBe('after');
  });

  test('已有落点时扩大保持区域，避免在分界线附近抖动', () => {
    const top = 100;
    const height = 36;
    expect(documentDropPlacement(top + 12, top, height, true, true, 'before')).toBe('before');
    expect(documentDropPlacement(top + 14, top, height, true, true, 'before')).toBe('inside');
    expect(documentDropPlacement(top + 9, top, height, true, true, 'inside')).toBe('inside');
    expect(documentDropPlacement(top + 8, top, height, true, true, 'inside')).toBe('before');
    expect(documentDropPlacement(top + 27, top, height, true, true, 'inside')).toBe('inside');
    expect(documentDropPlacement(top + 28, top, height, true, true, 'inside')).toBe('after');
    expect(documentDropPlacement(top + 24, top, height, true, true, 'after')).toBe('after');
    expect(documentDropPlacement(top + 23, top, height, true, true, 'after')).toBe('inside');
    expect(documentDropPlacement(top + 19, top, height, true, false, 'before')).toBe('before');
    expect(documentDropPlacement(top + 21, top, height, true, false, 'before')).toBe('after');
    expect(documentDropPlacement(top + 16, top, height, true, false, 'after')).toBe('after');
    expect(documentDropPlacement(top + 15, top, height, true, false, 'after')).toBe('before');
  });

  test('短行仍保留最小 12px 上下区；不可嵌套时只分前后', () => {
    const top = 100;
    expect(documentDropPlacement(top + 11, top, 24, true, false)).toBe('before');
    expect(documentDropPlacement(top + 12, top, 24, true, true)).toBe('inside');
    expect(documentDropPlacement(top + 20, top, 24, true, false)).toBe('after');
    expect(documentDropPlacement(top + 12, top, 24, true, false)).toBe('before');
    expect(documentDropPlacement(top + 13, top, 24, true, false)).toBe('after');
  });

  test('没有子节点时使用当前行高度，而不是父节点的容器高度', () => {
    expect(documentDropPlacement(120, 100, 36, true, true)).toBe('inside');
    expect(documentDropPlacement(133, 100, 36, true, true)).toBe('after');
  });

  test('不能重排时不能触发上下放置，只允许合法的嵌套', () => {
    expect(documentDropPlacement(100, 100, 36, false, true)).toBe('inside');
    expect(documentDropPlacement(100, 100, 36, false, false)).toBeNull();
    expect(documentDropPlacement(100, 100, 0, true, true)).toBeNull();
  });
});
