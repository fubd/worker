import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import type { DocumentSummary } from '../../src/shared/types';
import {
  addSummaryToTree,
  mergeWorkspaceTree,
  moveSummaryInTree,
  removeSummariesFromTree,
  reorderSummaryInTree,
} from '../../src/client/workspace/store/tree';

const id = (char: string) => char.repeat(24) as PublicId;
const NOW = '2026-11-30T08:00:00.000Z';

function summary(
  char: string,
  title: string,
  overrides: Partial<DocumentSummary> = {},
): DocumentSummary {
  return {
    id: id(char),
    title,
    excerpt: '',
    parentId: null,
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

describe('文档树缓存纯函数', () => {
  test('新增子文档同时更新根列表和所有缓存中的父节点 childCount', () => {
    const parent = summary('a', '父文档', { childCount: 1 });
    const sibling = summary('b', '兄弟父文档', { childCount: 1 });
    const existing = summary('c', '已有子项', { parentId: parent.id });
    const nested = summary('d', '嵌套父文档', { parentId: parent.id, childCount: 1 });
    const newChild = summary('e', '新子项', { parentId: parent.id });
    const state = {
      documents: [parent, sibling],
      documentChildren: {
        [parent.id]: [existing, nested],
        [nested.id]: [summary('f', '孙文档', { parentId: nested.id })],
      },
    };
    const next = addSummaryToTree(state, newChild, parent.id);
    expect(next.documents.find((item) => item.id === parent.id)?.childCount).toBe(2);
    expect(next.documents.find((item) => item.id === sibling.id)?.childCount).toBe(1);
    expect(next.documentChildren[parent.id].map((item) => item.id)).toContain(newChild.id);
    expect(next.documentChildren[parent.id].find((item) => item.id === parent.id)).toBeUndefined();
  });

  test('移动到目标父级时同步新旧父级计数并保留被移动节点自己的子树缓存', () => {
    const source = summary('a', '待移动', { childCount: 1 });
    const sourceChild = summary('b', '待移动子项', { parentId: source.id });
    const target = summary('c', '目标父级', { childCount: 2 });
    const targetChild = summary('d', '目标已有子项', { parentId: target.id });
    const state = {
      documents: [source, target],
      documentChildren: { [source.id]: [sourceChild], [target.id]: [targetChild] },
    };
    const moved = moveSummaryInTree(state, { ...source, parentId: target.id }, target.id);
    expect(moved.documents.some((item) => item.id === source.id)).toBe(false);
    expect(moved.documents.find((item) => item.id === target.id)?.childCount).toBe(3);
    expect(moved.documentChildren[target.id].map((item) => item.id).sort()).toEqual([
      id('a'),
      id('d'),
    ]);
    expect(moved.documentChildren[source.id]).toEqual([sourceChild]);
  });

  test('跨父级排序保留目标顺序并调整两父级计数', () => {
    const parentA = summary('a', '父 A', { childCount: 1 });
    const parentB = summary('b', '父 B', { childCount: 2 });
    const moving = summary('c', '移动项', { parentId: parentA.id, sortOrder: 2 });
    const first = summary('d', '目标第一', { parentId: parentB.id, sortOrder: 1 });
    const second = summary('e', '目标第二', { parentId: parentB.id, sortOrder: 3 });
    const state = {
      documents: [parentA, parentB],
      documentChildren: { [parentA.id]: [moving], [parentB.id]: [first, second] },
    };
    const next = reorderSummaryInTree(
      state,
      { ...moving, parentId: parentB.id },
      first.id,
      'after',
      parentB.id,
    );
    expect(next.documents.find((item) => item.id === parentA.id)?.childCount).toBe(0);
    expect(next.documents.find((item) => item.id === parentB.id)?.childCount).toBe(3);
    expect(next.documentChildren[parentB.id].map((item) => item.id)).toEqual([
      first.id,
      moving.id,
      second.id,
    ]);
    expect(next.documentChildren[parentA.id]).toEqual([]);
  });

  test('删除子文档只递减直属父级计数并清理被删节点缓存', () => {
    const parent = summary('a', '父文档', { childCount: 2 });
    const deleted = summary('b', '被删子文档', { parentId: parent.id, childCount: 1 });
    const deletedChild = summary('c', '被级联删除的孙文档', { parentId: deleted.id });
    const sibling = summary('d', '保留子文档', { parentId: parent.id });
    const state = {
      documents: [parent],
      documentChildren: { [parent.id]: [deleted, sibling], [deleted.id]: [deletedChild] },
    };
    const next = removeSummariesFromTree(state, new Set([deleted.id, deletedChild.id]));
    expect(next.documents[0].childCount).toBe(1);
    expect(next.documentChildren[parent.id].map((item) => item.id)).toEqual([sibling.id]);
    expect(next.documentChildren[deleted.id]).toBeUndefined();
  });

  test('刷新合并保留未返回的其他展开分支，同时覆盖返回空数组并清理已消失根分支', () => {
    const active = summary('a', '当前分支', { childCount: 1 });
    const other = summary('b', '其他分支', { childCount: 1 });
    const otherChild = summary('c', '其他分支子项', { parentId: other.id });
    const deletedRoot = summary('d', '已删除根', { childCount: 1 });
    const staleChild = summary('e', '已删除根子项', { parentId: deletedRoot.id });
    const state = {
      documents: [active, other, deletedRoot],
      documentChildren: {
        [active.id]: [summary('f', '旧子项', { parentId: active.id })],
        [other.id]: [otherChild],
        [deletedRoot.id]: [staleChild],
      },
    };
    const next = mergeWorkspaceTree(state, [active, other], { [active.id]: [] });
    expect(next.documentChildren[active.id]).toEqual([]);
    expect(next.documentChildren[other.id]).toEqual([otherChild]);
    expect(next.documentChildren[deletedRoot.id]).toBeUndefined();
  });
});
