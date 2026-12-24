import { describe, expect, test } from 'bun:test';

import {
  buildFlatDocumentLocations,
  buildSidebarData,
} from '../../src/client/sidebar/sidebar-data';
import type { PublicId } from '../../src/shared/ids';
import type { DocumentSummary } from '../../src/shared/types';

const id = (value: string) => value.padEnd(24, '0').slice(0, 24) as PublicId;

function document(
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
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

describe('侧栏统一文档树整理', () => {
  test('共享视图保留全部共享文档并显示文档树', () => {
    const direct = document('a', '直接共享文档');
    const child = document('b', '共享子文档', { parentId: direct.id });
    const data = buildSidebarData({
      documentChildren: { [direct.id]: [child] },
      documents: [direct, child],
      hasSearch: false,
      view: 'shared',
    });
    expect(data.showDocumentTree).toBe(false);
    expect(data.rootDocuments.map((item) => item.title)).toEqual(['直接共享文档', '共享子文档']);
  });

  test('文档树只显示顶层节点', () => {
    const root = document('c', '根文档');
    const child = document('d', '子文档', { parentId: root.id });
    const data = buildSidebarData({
      documentChildren: { [root.id]: [child] },
      documents: [root],
      hasSearch: false,
      view: 'documents',
    });
    expect(data.showDocumentTree).toBe(true);
    expect(data.rootDocuments.map((item) => item.title)).toEqual(['根文档']);
    expect(data.allChildDocuments.map((item) => item.title)).toEqual(['子文档']);
  });

  test('扁平结果位置提示只显示父文档链', () => {
    const root = document('e', '根文档');
    const child = document('f', '父文档', { parentId: root.id, ancestorTitles: ['根文档'] });
    const nested = document('g', '子文档', {
      parentId: child.id,
      ancestorTitles: ['根文档', '父文档'],
    });
    const locations = buildFlatDocumentLocations([root, child, nested]);
    expect(locations.has(root.id)).toBe(false);
    expect(locations.get(child.id)).toBe('根文档');
    expect(locations.get(nested.id)).toBe('根文档 / 父文档');
  });
});
