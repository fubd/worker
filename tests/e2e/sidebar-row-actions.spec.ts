import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

test('document and folder rows expose Yuque-style more and add actions on hover', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const documentResponse = await page.context().request.post('/api/documents', {
    data: { title: '行操作文档', folderId: null },
  });
  expect(documentResponse.status()).toBe(201);
  const document = (await documentResponse.json()) as { id: string };
  const folderResponse = await page.context().request.post('/api/folders', {
    data: { name: '行操作分组', parentId: null },
  });
  expect(folderResponse.status()).toBe(201);

  await page.goto('/docs');
  const documentItem = page
    .locator('.swan-sidebar-root-documents .swan-sidebar-doc-item')
    .filter({ hasText: '行操作文档' })
    .first();
  await documentItem.hover();
  const more = documentItem.locator('.swan-sidebar-doc-more');
  const add = documentItem.locator('.swan-sidebar-doc-add');
  await expect(more).toBeVisible();
  await expect(add).toBeVisible();
  const [moreBox, addBox] = await Promise.all([more.boundingBox(), add.boundingBox()]);
  expect(moreBox).not.toBeNull();
  expect(addBox).not.toBeNull();
  expect(moreBox!.x).toBeLessThan(addBox!.x);
  expect(addBox!.x - (moreBox!.x + moreBox!.width)).toBeGreaterThanOrEqual(7);
  expect(moreBox!.width).toBe(24);
  expect(moreBox!.height).toBe(24);
  expect(addBox!.width).toBe(24);
  expect(addBox!.height).toBe(24);
  expect(await more.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(38, 38, 38)');
  await more.hover();
  await expect
    .poll(() => more.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe('rgb(236, 238, 240)');

  const createChildRequest = page.waitForRequest(
    (request) =>
      request.method() === 'POST' && new URL(request.url()).pathname === '/api/documents',
  );
  await add.click();
  expect((await createChildRequest).postDataJSON()).toMatchObject({ parentId: document.id });

  const folderItem = page
    .locator('.swan-folder-item')
    .filter({
      has: page.locator('.swan-folder-row .swan-overflow-text', { hasText: /^行操作分组$/ }),
    })
    .first();
  await expect(folderItem.locator('.swan-folder-row')).toHaveText('行操作分组');
  await expect(folderItem.locator('.swan-folder-meta')).toHaveCount(0);
  await folderItem.hover();
  const folderMore = folderItem.locator('.swan-folder-edit');
  const folderAdd = folderItem.locator('.swan-folder-add');
  await expect(folderMore).toBeVisible();
  await expect(folderAdd).toBeVisible();
  const [folderMoreBox, folderAddBox] = await Promise.all([
    folderMore.boundingBox(),
    folderAdd.boundingBox(),
  ]);
  expect(folderMoreBox).not.toBeNull();
  expect(folderAddBox).not.toBeNull();
  expect(folderMoreBox!.x).toBeLessThan(folderAddBox!.x);
  expect(folderAddBox!.x - (folderMoreBox!.x + folderMoreBox!.width)).toBeGreaterThanOrEqual(7);
  expect(folderMoreBox!.width).toBe(24);
  expect(folderMoreBox!.height).toBe(24);
  expect(folderAddBox!.width).toBe(24);
  expect(folderAddBox!.height).toBe(24);
  expect(await folderMore.evaluate((element) => getComputedStyle(element).color)).toBe(
    'rgb(38, 38, 38)',
  );
  await folderMore.hover();
  await expect
    .poll(() => folderMore.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe('rgb(236, 238, 240)');

  await folderAdd.click();
  await expect(page.getByRole('menuitem', { name: '新建文档' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: '新建分组' })).toBeVisible();
  await page.keyboard.press('Escape');
  await folderMore.click();
  await expect(page.getByRole('menuitem', { name: '重命名' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: '查看分组文档' })).toHaveCount(0);
});
