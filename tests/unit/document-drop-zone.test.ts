import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import type { DocumentSummary } from '../../src/shared/types';
import {
  documentDropPlacement,
  documentDropRowAt,
  resolveDocumentDropAtRoot,
  resolveDocumentDropOnRow,
} from '../../src/client/document-drop-zone';

const id = (char: string) => char.repeat(24) as PublicId;
const NOW = '2026-11-30T08:00:00.000Z';

function summary(
  char: string,
  parentId: PublicId | null = null,
  overrides: Partial<DocumentSummary> = {},
): DocumentSummary {
  return {
    id: id(char),
    title: `文档 ${char}`,
    excerpt: '',
    parentId,
    childCount: 0,
    favorite: false,
    pinned: false,
    sortOrder: 0,
    lastViewedAt: null,
    shareId: null,
    version: 1,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ...overrides,
  };
}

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

describe('侧栏拖拽目标与动作', () => {
  const rules = {
    allowReorder: true,
    allowNest: true,
    allowRoot: true,
    sameParentOnly: false,
  };

  test('行间空隙保留上一个落点，远离行时才清空', () => {
    const rows = [
      { id: id('a'), top: 0, height: 36 },
      { id: id('b'), top: 37, height: 36 },
    ];
    expect(documentDropRowAt(rows, 36.5, id('a'))?.id).toBe(id('a'));
    expect(documentDropRowAt(rows, 50, id('a'))?.id).toBe(id('b'));
    expect(documentDropRowAt(rows, 100, id('a'))).toBeNull();
  });

  test('同一手势只产出一个可执行动作', () => {
    const parent = summary('a');
    const target = summary('b');
    const moving = summary('c');
    const all = [parent, target, moving];

    expect(
      resolveDocumentDropOnRow({
        source: moving,
        target,
        allDocuments: all,
        pointerY: 108,
        targetTop: 100,
        targetHeight: 36,
        previousPlacement: null,
        rules,
      }),
    ).toEqual({
      target: { kind: 'document', documentId: target.id, placement: 'before' },
      action: {
        kind: 'reorder',
        documentId: moving.id,
        targetId: target.id,
        placement: 'before',
      },
    });

    expect(
      resolveDocumentDropOnRow({
        source: moving,
        target,
        allDocuments: all,
        pointerY: 118,
        targetTop: 100,
        targetHeight: 36,
        previousPlacement: null,
        rules,
      })?.action,
    ).toEqual({
      kind: 'move',
      documentId: moving.id,
      parentId: target.id,
    });
  });

  test('拖到自身、后代或不同置顶收藏组时没有有效动作', () => {
    const parent = summary('a');
    const child = summary('b', parent.id);
    const pinned = summary('c', null, { pinned: true });
    const moving = summary('d');
    const all = [parent, child, pinned, moving];
    const resolve = (target: DocumentSummary, previousPlacement = null, nextRules = rules) =>
      resolveDocumentDropOnRow({
        source: moving,
        target,
        allDocuments: all,
        pointerY: 118,
        targetTop: 100,
        targetHeight: 36,
        previousPlacement,
        rules: nextRules,
      });

    expect(resolve(moving)).toBeNull();
    expect(resolve(pinned, null, { ...rules, allowNest: false })).toBeNull();
    expect(resolve(child)).not.toBeNull();

    const movingParent = summary('e', parent.id);
    const descendant = summary('f', movingParent.id);
    expect(
      resolveDocumentDropOnRow({
        source: movingParent,
        target: descendant,
        allDocuments: [...all, movingParent, descendant],
        pointerY: 118,
        targetTop: 100,
        targetHeight: 36,
        previousPlacement: null,
        rules,
      }),
    ).toBeNull();
  });

  test('根目录只接收当前不在根层的文档', () => {
    const parent = summary('a');
    const child = summary('b', parent.id);
    expect(resolveDocumentDropAtRoot(child, 'before', true)).toEqual({
      target: { kind: 'root', edge: 'before' },
      action: { kind: 'move', documentId: child.id, parentId: null },
    });
    expect(resolveDocumentDropAtRoot(parent, 'after', true)).toBeNull();
    expect(resolveDocumentDropAtRoot(child, 'after', false)).toBeNull();
  });
});
