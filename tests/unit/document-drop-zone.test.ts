import { describe, expect, test } from 'bun:test';

import { documentDropPlacement } from '../../src/client/document-drop-zone';

describe('文档拖拽命中区域', () => {
  test('展开节点的上下区按完整容器计算，子文档不误判为放入内部', () => {
    const top = 100;
    const height = 138;
    expect(documentDropPlacement(top + 10, top, height, true, true)).toBe('before');
    expect(documentDropPlacement(top + 60, top, height, true, true)).toBe('inside');
    expect(documentDropPlacement(top + 127, top, height, true, true)).toBe('after');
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
