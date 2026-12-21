import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import type { DocumentSummary } from '../../src/shared/types';
import { groupTrashBatches } from '../../src/client/trash-batches';

const id = (char: string) => char.repeat(24) as PublicId;
const now = '2026-12-21T00:00:00.000Z';

function trashed(char: string, title: string, deletedAt: string, parentId: PublicId | null = null) {
  return {
    id: id(char),
    title,
    excerpt: '',
    folderId: null,
    parentId,
    childCount: 0,
    favorite: false,
    pinned: false,
    lastViewedAt: null,
    shareId: null,
    version: 2,
    createdAt: now,
    updatedAt: deletedAt,
    deletedAt,
  } satisfies DocumentSummary;
}

describe('回收站删除批次分组', () => {
  test('同一批级联删除的父子文档归为一组，并保持批次和组内顺序', () => {
    const parent = trashed('a', '父文档', '2026-12-21T08:00:00.001Z');
    const child = trashed('b', '子文档', '2026-12-21T08:00:00.001Z', parent.id);
    const unrelated = trashed('c', '单独删除', '2026-12-21T07:00:00.000Z');
    const batches = groupTrashBatches([parent, child, unrelated]);
    expect(batches.map((batch) => batch.documents.map((item) => item.id))).toEqual([
      [parent.id, child.id],
      [unrelated.id],
    ]);
  });
});
