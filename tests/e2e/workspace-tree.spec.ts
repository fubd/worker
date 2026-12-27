import { expect, test, type Page } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

async function createDocument(page: Page, title: string, parentId: string | null = null) {
  const response = await page.context().request.post('/api/documents', {
    data: { title, parentId },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string; title: string; parentId: string | null };
}

async function openWorkspace(page: Page) {
  await page.goto('/docs');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  await expect(page.locator('.swan-sidebar-root-documents')).toBeVisible();
}

test('文件夹接口已移除，文档本身可以创建子文档并折叠展开 @smoke', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  expect((await page.context().request.get('/api/folders')).status()).toBe(404);

  const parent = await createDocument(page, '项目文档');
  const child = await createDocument(page, '子文档', parent.id);
  expect(child.parentId).toBe(parent.id);

  await openWorkspace(page);
  const parentItem = page.locator('.swan-sidebar-doc-item').filter({ hasText: '项目文档' }).first();
  await expect(parentItem).toBeVisible();
  const toggle = parentItem.getByRole('button', { name: /(?:展开|收起)子文档/ }).first();
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.locator('.swan-sidebar-root-documents').getByText('子文档')).toBeVisible();
  await toggle.click();
  await expect(page.locator('.swan-sidebar-root-documents').getByText('子文档')).toHaveCount(0);
});

test('根文档可以拖到另一篇根文档前后并持久化手动顺序', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await createDocument(page, '文档 A');
  await createDocument(page, '文档 B');
  await createDocument(page, '文档 C');
  await openWorkspace(page);

  const rootItems = page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item');
  await expect(rootItems).toHaveCount(3);
  const source = rootItems.filter({ hasText: '文档 C' }).locator(':scope > .swan-sidebar-doc');
  const target = rootItems.filter({ hasText: '文档 A' }).locator(':scope > .swan-sidebar-doc');
  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();
  expect(sourceBox && targetBox).toBeTruthy();
  await page.mouse.move(sourceBox!.x + 80, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox!.x + 80, targetBox!.y + 4, { steps: 16 });
  await page.mouse.up();

  await expect
    .poll(async () =>
      rootItems.locator(':scope > .swan-sidebar-doc .swan-overflow-text').allTextContents(),
    )
    .toEqual(['文档 B', '文档 C', '文档 A']);

  await page.reload();
  await expect
    .poll(async () =>
      rootItems.locator(':scope > .swan-sidebar-doc .swan-overflow-text').allTextContents(),
    )
    .toEqual(['文档 B', '文档 C', '文档 A']);
});

test('嵌套文档可以拖到根目录标题区域并脱离父级', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const parent = await createDocument(page, '父文档');
  const child = await createDocument(page, '待移回根目录', parent.id);
  await openWorkspace(page);

  const rootItems = page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item');
  const parentItem = rootItems.filter({ hasText: '父文档' }).first();
  await parentItem.getByRole('button', { name: '展开子文档' }).click();
  const childItem = parentItem
    .locator('.swan-document-children > .swan-sidebar-doc-item')
    .filter({ hasText: '待移回根目录' });
  const source = childItem.locator(':scope > .swan-sidebar-doc');
  const header = page.locator('.swan-sidebar-section-head');
  const sourceBox = await source.boundingBox();
  const headerBox = await header.boundingBox();
  expect(sourceBox && headerBox).toBeTruthy();

  const moved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/documents/${child.id}/move`,
  );
  await page.mouse.move(sourceBox!.x + 80, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(headerBox!.x + 80, headerBox!.y + headerBox!.height / 2, {
    steps: 16,
  });
  await page.mouse.up();
  expect((await moved).status()).toBe(200);

  await expect(rootItems.filter({ hasText: '待移回根目录' })).toHaveCount(1);
  await expect(childItem).toHaveCount(0);
});

test('文档可以拖入另一篇文档成为子文档，并可以再拖回根层', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const parent = await createDocument(page, '父文档');
  const moving = await createDocument(page, '待移动文档');
  await openWorkspace(page);

  const rootItems = page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item');
  const source = rootItems.filter({ hasText: '待移动文档' }).locator(':scope > .swan-sidebar-doc');
  const target = rootItems.filter({ hasText: '父文档' }).locator(':scope > .swan-sidebar-doc');
  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();
  expect(sourceBox && targetBox).toBeTruthy();
  await page.mouse.move(sourceBox!.x + 80, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox!.x + 80, targetBox!.y + targetBox!.height / 2, { steps: 16 });
  await page.mouse.up();

  const childItem = page
    .locator('.swan-document-children .swan-sidebar-doc-item')
    .filter({ hasText: '待移动文档' });
  await expect(childItem).toBeVisible();
  await expect(
    rootItems
      .locator(':scope > .swan-sidebar-doc .swan-overflow-text')
      .filter({ hasText: '待移动文档' }),
  ).toHaveCount(0);

  const movedBack = await page.context().request.patch(`/api/documents/${moving.id}/move`, {
    data: { parentId: null },
  });
  expect(movedBack.status()).toBe(200);
  expect((await movedBack.json()).parentId).toBeNull();
  expect(parent.id).toHaveLength(24);
});

test('悬停折叠父文档会自动展开并保持拖入目标', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const parent = await createDocument(page, '自动展开父文档');
  await createDocument(page, '已有子文档', parent.id);
  const moving = await createDocument(page, '悬停拖入文档');
  await openWorkspace(page);

  const rootItems = page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item');
  const source = rootItems
    .filter({ hasText: '悬停拖入文档' })
    .locator(':scope > .swan-sidebar-doc');
  const parentItem = rootItems.filter({ hasText: '自动展开父文档' }).first();
  const target = parentItem.locator(':scope > .swan-sidebar-doc');
  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();
  expect(sourceBox && targetBox).toBeTruthy();

  const moved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/documents/${moving.id}/move`,
  );
  await page.mouse.move(sourceBox!.x + 80, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox!.x + 80, targetBox!.y + targetBox!.height / 2, {
    steps: 16,
  });
  await expect(parentItem).toHaveClass(/is-expanded/);
  await page.mouse.up();
  expect((await moved).status()).toBe(200);

  await expect(
    parentItem
      .locator('.swan-document-children > .swan-sidebar-doc-item')
      .filter({ hasText: '悬停拖入文档' }),
  ).toBeVisible();
});

test('多层嵌套文档可以逐级展开并跨父级拖拽，刷新后层级保持', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const rootA = await createDocument(page, '多层根文档');
  const child = await createDocument(page, '二级文档', rootA.id);
  const grandchild = await createDocument(page, '三级文档', child.id);
  await createDocument(page, '目标根文档');
  await openWorkspace(page);

  const rootItems = page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item');
  const rootAItem = rootItems.filter({ hasText: '多层根文档' }).first();
  await rootAItem.getByRole('button', { name: '展开子文档' }).click();
  const childItem = rootAItem
    .locator('.swan-document-children > .swan-sidebar-doc-item')
    .filter({ hasText: '二级文档' });
  await childItem.getByRole('button', { name: '展开子文档' }).click();
  const grandchildItem = childItem
    .locator('.swan-document-children > .swan-sidebar-doc-item')
    .filter({ hasText: '三级文档' });
  await expect(grandchildItem).toBeVisible();

  const targetItem = rootItems.filter({ hasText: '目标根文档' }).first();
  const source = grandchildItem.locator(':scope > .swan-sidebar-doc');
  const target = targetItem.locator(':scope > .swan-sidebar-doc');
  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();
  expect(sourceBox && targetBox).toBeTruthy();
  const moved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/documents/${grandchild.id}/move`,
  );
  await page.mouse.move(sourceBox!.x + 80, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox!.x + 80, targetBox!.y + targetBox!.height / 2, {
    steps: 16,
  });
  await page.mouse.up();
  expect((await moved).status()).toBe(200);

  await expect(
    targetItem
      .locator('.swan-document-children > .swan-sidebar-doc-item')
      .filter({ hasText: '三级文档' }),
  ).toBeVisible();
  await expect(grandchildItem).toHaveCount(0);

  await page.reload();
  const reloadedTarget = page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '目标根文档' })
    .first();
  await reloadedTarget.getByRole('button', { name: '展开子文档' }).click();
  await expect(
    reloadedTarget
      .locator('.swan-document-children > .swan-sidebar-doc-item')
      .filter({ hasText: '三级文档' }),
  ).toBeVisible();
});

test('文档菜单移动目标只列出文档树中的文档并可移动', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const root = await createDocument(page, '根文档');
  const nested = await createDocument(page, '嵌套文档', root.id);
  const moving = await createDocument(page, '移动文档');
  await openWorkspace(page);

  const item = page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '移动文档' });
  await item.hover();
  await item.getByRole('button', { name: '更多操作 移动文档' }).click();
  for (const name of ['重命名', '创建副本', '移动...', '导出...', '置顶文档', '收藏', '删除']) {
    await expect(page.getByRole('menuitem', { name })).toBeVisible();
  }
  await expect(page.getByRole('menuitem', { name: '新建子文档' })).toHaveCount(0);
  await expect(page.getByText('新建分组')).toHaveCount(0);
  await page.keyboard.press('Escape');
  const targets = await (await page.context().request.get('/api/documents/move-targets')).json();
  expect(targets.items.map((entry: { id: string }) => entry.id)).toContain(nested.id);
  const moved = await page.context().request.patch(`/api/documents/${moving.id}/move`, {
    data: { parentId: nested.id },
  });
  expect(moved.status()).toBe(200);
  expect((await moved.json()).parentId).toBe(nested.id);
  const oldFolderMove = await page.context().request.patch(`/api/documents/${moving.id}/folder`, {
    data: { parentId: null },
  });
  expect(oldFolderMove.status()).toBe(404);
});

test('删除父文档级联提示并保留统一树数据', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const parent = await createDocument(page, '父文档');
  await createDocument(page, '子文档', parent.id);
  await openWorkspace(page);
  const item = page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '父文档' });
  await item.hover();
  await item.getByRole('button', { name: '更多操作 父文档' }).click();
  await page.getByRole('menuitem', { name: '删除' }).click();
  await expect(page.getByText(/同时移入回收站|子文档/).last()).toBeVisible();
});

test('删除嵌套子文档时兄弟节点保持可见，刷新后不会消失或复活', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const parent = await createDocument(page, '删除回归父文档');
  const childA = await createDocument(page, '子文档甲', parent.id);
  const childB = await createDocument(page, '子文档乙', parent.id);
  const childC = await createDocument(page, '子文档丙', parent.id);
  await createDocument(page, '其他根文档');
  await page.goto('/docs');
  const parentItem = page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '删除回归父文档' })
    .first();
  await parentItem.getByRole('button', { name: '展开子文档' }).click();
  const children = parentItem.locator('.swan-document-children > .swan-sidebar-doc-item');
  await expect(children).toHaveCount(3);

  const deleteChild = async (title: string, id: string, remaining: number) => {
    const child = children.filter({ hasText: title });
    await child.locator(':scope > .swan-sidebar-doc').hover();
    await child.getByRole('button', { name: `更多操作 ${title}` }).click();
    await page.getByRole('menuitem', { name: '删除' }).click();
    const confirm = page.locator('.ant-modal-confirm');
    await expect(confirm).toContainText('移入回收站');
    const deleted = page.waitForResponse(
      (response) =>
        response.request().method() === 'DELETE' &&
        new URL(response.url()).pathname === `/api/documents/${id}`,
    );
    await confirm.locator('.ant-modal-confirm-btns .ant-btn-primary').click();
    const deleteResponse = await deleted;
    expect(deleteResponse.status()).toBe(200);
    expect(((await deleteResponse.json()) as { deletedIds: string[] }).deletedIds).toEqual([id]);
    await expect(children).toHaveCount(remaining);
    await expect(parentItem).toHaveClass(/is-expanded/);
  };

  // 当前活动文档在其他分支时删除子文档，刷新响应不含父文档的 children，兄弟节点也必须保留。
  await deleteChild('子文档乙', childB.id, 2);
  await expect(children.filter({ hasText: '子文档甲' })).toBeVisible();
  await expect(children.filter({ hasText: '子文档丙' })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(children).toHaveCount(2);

  // 删除当前活动的子文档后会自动切到根文档，同样不能丢掉兄弟分支缓存。
  await children.filter({ hasText: '子文档甲' }).locator(':scope > .swan-sidebar-doc').click();
  await expect(
    children.filter({ hasText: '子文档甲' }).locator(':scope > .swan-sidebar-doc'),
  ).toHaveClass(/is-selected/);
  await deleteChild('子文档甲', childA.id, 1);
  await expect(children.filter({ hasText: '子文档丙' })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(children).toHaveCount(1);

  // 删除最后一个子文档后缓存应保持为空，不能复活已删除的节点。
  await deleteChild('子文档丙', childC.id, 0);
  await page.waitForTimeout(300);
  await expect(children).toHaveCount(0);
});

test('keeps order while editing and switching @smoke', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await createDocument(page, '第一篇');
  await createDocument(page, '第二篇');
  await openWorkspace(page);
  await page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '第一篇' })
    .locator(':scope > .swan-sidebar-doc')
    .click();
  await expect(page.locator('.swan-doc-title-display')).toHaveText('第一篇');
  await page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '第二篇' })
    .locator(':scope > .swan-sidebar-doc')
    .click();
  await expect(page.locator('.swan-doc-title-display')).toHaveText('第二篇');
  await page.reload();
  await expect(page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')).toHaveCount(
    2,
  );
});

test('keeps topbar actions mounted while switching @smoke', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await createDocument(page, '顶部栏甲');
  await createDocument(page, '顶部栏乙');
  await openWorkspace(page);
  await page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '顶部栏甲' })
    .locator(':scope > .swan-sidebar-doc')
    .click();
  await expect(page.locator('.swan-editor-topbar, .swan-workspace-topbar').first()).toBeVisible();
  await page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '顶部栏乙' })
    .locator(':scope > .swan-sidebar-doc')
    .click();
  await expect(page.locator('.swan-editor-topbar, .swan-workspace-topbar').first()).toBeVisible();
});
