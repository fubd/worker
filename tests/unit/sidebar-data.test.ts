import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import type { DocumentSummary, FolderSummary } from '../../src/shared/types';
import {
  buildFlatDocumentLocations,
  buildSidebarData,
} from '../../src/client/sidebar/sidebar-data';

const id = (char: string) => char.repeat(24) as PublicId;
const now = '2026-12-21T00:00:00.000Z';

function document(char: string, title: string, overrides: Partial<DocumentSummary> = {}) {
  return {
    id: id(char),
    title,
    excerpt: '',
    folderId: null,
    parentId: null,
    childCount: 0,
    favorite: false,
    pinned: false,
    lastViewedAt: null,
    shareId: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  } satisfies DocumentSummary;
}

function folder(char: string, name: string, overrides: Partial<FolderSummary> = {}) {
  return {
    id: id(char),
    name,
    parentId: null,
    documentCount: 0,
    accessRole: 'editor',
    ...overrides,
  } satisfies FolderSummary;
}

describe('侧栏共享视图整理', () => {
  test('直接共享的文档位于未共享私有分组时仍显示，共享分组中的嵌套文档不会被父节点过滤掉', () => {
    const privateFolder = id('p');
    const sharedFolder = folder('f', '共享分组', { documentCount: 2 });
    const direct = document('a', '直接共享的私有分组文档', { folderId: privateFolder });
    const parent = document('b', '共享分组根文档', { folderId: sharedFolder.id });
    const child = document('c', '共享分组子文档', {
      folderId: sharedFolder.id,
      parentId: parent.id,
    });

    const data = buildSidebarData({
      documentChildren: {},
      documents: [direct, parent, child],
      folderScope: 'all',
      folders: [sharedFolder],
      hasSearch: false,
      view: 'shared',
    });

    expect(data.showDocumentTree).toBe(true);
    expect(data.rootDocuments.map((item) => item.id)).toEqual([direct.id]);
    expect(data.documentsByFolder.get(sharedFolder.id)?.map((item) => item.id)).toEqual([
      parent.id,
      child.id,
    ]);
  });

  test('普通文档视图仍只从顶层 documents 生成文档树', () => {
    const root = document('a', '根文档');
    const child = document('b', '子文档', { parentId: root.id });
    const data = buildSidebarData({
      documentChildren: { [root.id]: [child] },
      documents: [root, child],
      folderScope: 'all',
      folders: [],
      hasSearch: false,
      view: 'documents',
    });
    expect(data.rootDocuments.map((item) => item.id)).toEqual([root.id]);
  });
});

describe('扁平结果的位置提示', () => {
  test('同时显示可访问的分组路径和父文档链，顶层未归档文档不显示冗余提示', () => {
    const rootFolder = folder('f', '产品');
    const childFolder = folder('g', '规划', { parentId: rootFolder.id });
    const inFolder = document('a', '同名文档', {
      folderId: childFolder.id,
      parentId: id('p'),
      ancestorTitles: ['根文档', '父文档'],
    });
    const unfiledChild = document('b', '未归档子文档', {
      parentId: id('p'),
      ancestorTitles: ['根文档', '父文档'],
    });
    const unfiledRoot = document('c', '顶层文档');
    const privateFolderDoc = document('d', '私有分组文档', { folderId: id('x') });
    const locations = buildFlatDocumentLocations(
      [inFolder, unfiledChild, unfiledRoot, privateFolderDoc],
      [rootFolder, childFolder],
    );
    expect(locations.get(inFolder.id)).toBe('产品 / 规划 / 根文档 / 父文档');
    expect(locations.get(unfiledChild.id)).toBe('根文档 / 父文档');
    expect(locations.has(unfiledRoot.id)).toBe(false);
    expect(locations.has(privateFolderDoc.id)).toBe(false);
  });
});
