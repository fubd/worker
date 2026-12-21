import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import type { DocumentSummary, FolderSummary } from '../../src/shared/types';
import { documentMoveTargets } from '../../src/client/sidebar/document-move-targets';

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
    accessRole: 'owner',
    ...overrides,
  } satisfies FolderSummary;
}

describe('文档移动目标', () => {
  test('全部未展开文档都进入候选，按完整路径区分同名目标，并排除自身和后代', () => {
    const product = folder('f', '产品');
    const plan = folder('g', '规划', { parentId: product.id });
    const source = document('a', '源文档', { folderId: product.id });
    const descendant = document('b', '源子文档', {
      folderId: product.id,
      parentId: source.id,
    });
    const rootTarget = document('c', '根目录目标');
    const folderTarget = document('d', '同名目标', {
      folderId: plan.id,
      ancestorTitles: ['父文档'],
    });
    const unfiledNested = document('e', '深层目标', {
      parentId: id('p'),
      ancestorTitles: ['根文档', '父文档'],
    });
    const targets = documentMoveTargets([product, plan], [source], [descendant], source, [
      source,
      descendant,
      rootTarget,
      folderTarget,
      unfiledNested,
    ]);
    const byKey = new Map(targets.map((target) => [target.key, target.label]));
    expect(byKey.get('move:none')).toBe('根目录');
    expect(byKey.get('move:folder:' + product.id)).toBe('产品');
    expect(byKey.get('move:folder:' + plan.id)).toBe('产品 / 规划');
    expect(byKey.get('move:document:' + rootTarget.id)).toBe('根目录 / 根目录目标');
    expect(byKey.get('move:document:' + folderTarget.id)).toBe('产品 / 规划 / 父文档 / 同名目标');
    expect(byKey.get('move:document:' + unfiledNested.id)).toBe(
      '根目录 / 根文档 / 父文档 / 深层目标',
    );
    expect(byKey.has('move:document:' + source.id)).toBe(false);
    expect(byKey.has('move:document:' + descendant.id)).toBe(false);
  });
});
