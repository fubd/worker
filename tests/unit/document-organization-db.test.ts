import { Database } from 'bun:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';

import type { PublicId } from '../../src/shared/ids';
import { listSharedDocuments } from '../../src/worker/db/document-members';
import { createDocument, duplicateDocument } from '../../src/worker/db/documents/create';
import {
  deleteDocument,
  permanentlyDeleteDocument,
  restoreDocumentWithIds,
} from '../../src/worker/db/documents/lifecycle';
import { moveDocument, setDocumentFavorite } from '../../src/worker/db/documents/mutations';
import { reorderDocument } from '../../src/worker/db/documents/ordering';
import {
  getDocument,
  listDocumentMoveTargets,
  listDocuments,
  markDocumentViewed,
} from '../../src/worker/db/documents/queries';
import { updateDocument } from '../../src/worker/db/documents/update';
import { createFolder } from '../../src/worker/db/folders';
import type { D1Queryable } from '../../src/worker/types';

interface BoundStatement {
  sql: string;
  params: unknown[];
  bind: (...params: unknown[]) => BoundStatement;
  all: <T>() => Promise<{ results: T[] }>;
  first: <T>() => Promise<T | null>;
  run: () => Promise<{ success: true; meta: { changes: number } }>;
}

/** 用真实迁移建库，覆盖父子关系、FTS 触发器和永久删除涉及的全部关联表。 */
function createDatabase(): { database: Database; d1: D1Queryable } {
  const database = new Database(':memory:');
  const migrations = new URL('../../migrations/', import.meta.url);
  for (const name of readdirSync(migrations)
    .filter((file) => file.endsWith('.sql'))
    .sort()) {
    database.exec(readFileSync(new URL(name, migrations), 'utf8'));
  }
  const statement = (sql: string, params: unknown[] = []): BoundStatement => ({
    sql,
    params,
    bind: (...next) => statement(sql, next),
    all: async <T>() => ({ results: database.query(sql).all(...params) as T[] }),
    first: async <T>() => database.query(sql).get(...params) as T | null,
    run: async () => {
      const result = database.query(sql).run(...params);
      return { success: true, meta: { changes: result.changes } };
    },
  });
  const d1 = {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: BoundStatement[]) =>
      database.transaction(() =>
        statements.map((item) => {
          const result = database.query(item.sql).run(...item.params);
          return { success: true, meta: { changes: result.changes } };
        }),
      )(),
  } as unknown as D1Queryable;
  return { database, d1 };
}

const ownerId = 1;

describe('文档整理：父子关系、搜索与生命周期', () => {
  test('创建子文档保留父级计数；副本与原文档同级，而不是变成顶层文档', async () => {
    const { d1 } = createDatabase();
    const folder = await createFolder(d1, ownerId, '资料', null);
    if (folder.kind !== 'created') throw new Error('folder not created');
    const parent = await createDocument(d1, ownerId, '父文档', folder.folder.id);
    const child = await createDocument(d1, ownerId, '子文档', folder.folder.id, parent.id);
    expect(parent.childCount).toBe(0);
    expect(child.parentId).toBe(parent.id);

    const refreshedParent = await getDocument(d1, ownerId, parent.id);
    expect(refreshedParent?.childCount).toBe(1);

    const copy = await duplicateDocument(d1, ownerId, child.id);
    expect(copy).toMatchObject({
      title: '子文档 副本',
      folderId: folder.folder.id,
      parentId: parent.id,
      childCount: 0,
    });
    expect((await getDocument(d1, ownerId, parent.id))?.childCount).toBe(2);
  });

  test('搜索、收藏和最近浏览包含嵌套文档；普通树列表仍只返回顶层节点', async () => {
    const { d1 } = createDatabase();
    const root = await createDocument(d1, ownerId, '根文档');
    const child = await createDocument(d1, ownerId, '独特子标题', null, root.id);
    const grandchild = await createDocument(d1, ownerId, '孙辈文档', null, child.id);
    const updated = await updateDocument(d1, ownerId, child.id, child.version, {
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
      contentHtml: '<p>正文独有词</p>',
      contentText: '正文独有词',
    });
    expect(updated.kind).toBe('updated');
    expect((await listDocuments(d1, ownerId)).items.map((item) => item.title)).toEqual(['根文档']);
    const byTitle = async (options: Parameters<typeof listDocuments>[2]) =>
      (await listDocuments(d1, ownerId, options)).items;
    const childMatches = await byTitle({ query: '独特子标题' });
    expect(childMatches).toHaveLength(1);
    expect(childMatches[0]).toMatchObject({ title: '独特子标题', ancestorTitles: ['根文档'] });
    const contentMatches = await byTitle({ query: '正文独有词' });
    expect(contentMatches).toHaveLength(1);
    expect(contentMatches[0]).toMatchObject({
      title: '独特子标题',
      ancestorTitles: ['根文档'],
    });
    const grandchildMatches = await byTitle({ query: '孙辈' });
    expect(grandchildMatches).toHaveLength(1);
    expect(grandchildMatches[0]).toMatchObject({
      title: '孙辈文档',
      ancestorTitles: ['根文档', '独特子标题'],
    });

    await setDocumentFavorite(d1, ownerId, grandchild.id, true);
    const favoriteMatches = await byTitle({ favoriteOnly: true });
    expect(favoriteMatches).toHaveLength(1);
    expect(favoriteMatches[0]).toMatchObject({
      title: '孙辈文档',
      ancestorTitles: ['根文档', '独特子标题'],
    });
    await markDocumentViewed(d1, ownerId, child.id);
    const recentMatches = await byTitle({ recentOnly: true, sort: 'activity' });
    expect(recentMatches).toHaveLength(1);
    expect(recentMatches[0]).toMatchObject({
      title: '独特子标题',
      ancestorTitles: ['根文档'],
    });
  });

  test('共享列表只对可访问父链返回标题路径，不泄露未共享的私有父文档', async () => {
    const { database, d1 } = createDatabase();
    database.exec(`
      INSERT INTO users (id, username, display_name) VALUES
        (1, 'owner', '所有者'),
        (2, 'viewer', '查看者');
    `);
    const sharedFolder = await createFolder(d1, ownerId, '共享分组', null);
    const privateFolder = await createFolder(d1, ownerId, '私有分组', null);
    if (sharedFolder.kind !== 'created' || privateFolder.kind !== 'created') {
      throw new Error('folder not created');
    }
    const sharedRoot = await createDocument(d1, ownerId, '共享父文档', sharedFolder.folder.id);
    await createDocument(d1, ownerId, '共享子文档', sharedFolder.folder.id, sharedRoot.id);
    const privateRoot = await createDocument(d1, ownerId, '私有父文档', privateFolder.folder.id);
    const privateChild = await createDocument(
      d1,
      ownerId,
      '仅直接共享的子文档',
      privateFolder.folder.id,
      privateRoot.id,
    );
    database
      .query(
        `INSERT INTO folder_members (folder_id, user_id, role, created_by)
         VALUES ((SELECT id FROM folders WHERE public_id = ?), 2, 'viewer', 1)`,
      )
      .run(sharedFolder.folder.id);
    database
      .query(
        `INSERT INTO document_members (document_id, user_id, role, created_by)
         VALUES ((SELECT id FROM documents WHERE public_id = ?), 2, 'viewer', 1)`,
      )
      .run(privateChild.id);

    const shared = await listSharedDocuments(d1, 2);
    expect(shared.items.map((item) => item.title).sort()).toEqual(
      ['共享父文档', '共享子文档', '仅直接共享的子文档'].sort(),
    );
    expect(shared.items.find((item) => item.title === '共享子文档')).toMatchObject({
      parentId: sharedRoot.id,
      ancestorTitles: ['共享父文档'],
    });
    const directOnly = shared.items.find((item) => item.title === '仅直接共享的子文档');
    expect(directOnly?.ancestorTitles).toBeUndefined();
    expect(
      shared.items.find((item) => item.title === '共享父文档')?.ancestorTitles,
    ).toBeUndefined();
  });

  test('父文档仍在回收站时恢复单独删除的子文档，会脱离旧父级且不会被父级永久删除误删', async () => {
    const { database, d1 } = createDatabase();
    const parent = await createDocument(d1, ownerId, '父文档');
    const child = await createDocument(d1, ownerId, '子文档', null, parent.id);
    const grandchild = await createDocument(d1, ownerId, '孙文档', null, child.id);

    expect(await deleteDocument(d1, ownerId, child.id)).toHaveLength(2);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await deleteDocument(d1, ownerId, parent.id)).toEqual([parent.id]);

    const restored = await restoreDocumentWithIds(d1, ownerId, child.id);
    expect(restored?.restoredIds.sort()).toEqual([child.id, grandchild.id].sort());
    expect(restored?.document).toMatchObject({ id: child.id, parentId: null });
    expect((await getDocument(d1, ownerId, grandchild.id))?.parentId).toBe(child.id);
    const raw = database
      .query('SELECT parent_document_id FROM documents WHERE public_id = ?')
      .get(child.id) as { parent_document_id: number | null };
    expect(raw.parent_document_id).toBeNull();

    const removed = await permanentlyDeleteDocument(d1, ownerId, parent.id);
    expect(removed?.deletedIds).toEqual([parent.id]);
    expect(await getDocument(d1, ownerId, parent.id)).toBeNull();
    expect(await getDocument(d1, ownerId, child.id)).not.toBeNull();
    expect(await getDocument(d1, ownerId, grandchild.id)).not.toBeNull();
  });

  test('恢复同一批删除的子文档会恢复父级和后代，并返回实际恢复的全部 ID', async () => {
    const { d1 } = createDatabase();
    const parent = await createDocument(d1, ownerId, '父文档');
    const child = await createDocument(d1, ownerId, '子文档', null, parent.id);
    const grandchild = await createDocument(d1, ownerId, '孙文档', null, child.id);
    expect((await deleteDocument(d1, ownerId, parent.id))?.sort()).toEqual(
      [parent.id, child.id, grandchild.id].sort(),
    );

    const restored = await restoreDocumentWithIds(d1, ownerId, child.id);
    expect(restored?.restoredIds.sort()).toEqual([parent.id, child.id, grandchild.id].sort());
    expect(restored?.document).toMatchObject({ id: child.id, parentId: parent.id });
    expect((await getDocument(d1, ownerId, parent.id))?.childCount).toBe(1);
    expect((await getDocument(d1, ownerId, grandchild.id))?.parentId).toBe(child.id);
  });

  test('移动父文档到其他分组或拖到目标文档旁时，单独删除的后代也跟随分组，恢复后仍与父级同组', async () => {
    const { d1 } = createDatabase();
    const first = await createFolder(d1, ownerId, '原分组', null);
    const second = await createFolder(d1, ownerId, '目标分组', null);
    if (first.kind !== 'created' || second.kind !== 'created')
      throw new Error('folder not created');

    const parent = await createDocument(d1, ownerId, '父文档', first.folder.id);
    const child = await createDocument(d1, ownerId, '先删的子文档', first.folder.id, parent.id);
    expect(await deleteDocument(d1, ownerId, child.id)).toEqual([child.id]);
    const moved = await moveDocument(d1, ownerId, parent.id, second.folder.id, null);
    expect(moved).toMatchObject({ folderId: second.folder.id, parentId: null });
    const restoredAfterMove = await restoreDocumentWithIds(d1, ownerId, child.id);
    expect(restoredAfterMove?.document).toMatchObject({
      folderId: second.folder.id,
      parentId: parent.id,
    });

    const secondChild = await createDocument(
      d1,
      ownerId,
      '再次删除的子文档',
      second.folder.id,
      parent.id,
    );
    expect(await deleteDocument(d1, ownerId, secondChild.id)).toEqual([secondChild.id]);
    const target = await createDocument(d1, ownerId, '目标顶层文档', first.folder.id);
    const reordered = await reorderDocument(d1, ownerId, parent.id, target.id, 'after');
    expect(reordered?.document.folderId).toBe(first.folder.id);
    const restoredAfterReorder = await restoreDocumentWithIds(d1, ownerId, secondChild.id);
    expect(restoredAfterReorder?.document).toMatchObject({
      folderId: first.folder.id,
      parentId: parent.id,
    });
  });

  test('移动父文档不会把自身挂到自己的后代下，子文档仍可正常读取', async () => {
    const { d1 } = createDatabase();
    const parent = await createDocument(d1, ownerId, '父文档');
    const child = await createDocument(d1, ownerId, '子文档', null, parent.id);
    expect(await moveDocument(d1, ownerId, parent.id, null, child.id)).toBeNull();
    expect((await getDocument(d1, ownerId, parent.id))?.parentId).toBeNull();
    expect((await getDocument(d1, ownerId, child.id))?.parentId).toBe(parent.id);
  });

  test('移动目标列表包含全部活跃嵌套文档及父级路径，排除回收站和其他账号', async () => {
    const { d1 } = createDatabase();
    const root = await createDocument(d1, ownerId, '根文档');
    const child = await createDocument(d1, ownerId, '父文档', null, root.id);
    const grandchild = await createDocument(d1, ownerId, '深层目标', null, child.id);
    const trashed = await createDocument(d1, ownerId, '回收站目标', null, root.id);
    await deleteDocument(d1, ownerId, trashed.id);
    await createDocument(d1, 2, '其他账号文档');

    const { items } = await listDocumentMoveTargets(d1, ownerId);
    expect(items.map((item) => item.title).sort()).toEqual(['根文档', '父文档', '深层目标'].sort());
    expect(items.find((item) => item.id === grandchild.id)).toMatchObject({
      parentId: child.id,
      ancestorTitles: ['根文档', '父文档'],
    });
  });
});
