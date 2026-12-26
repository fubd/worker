import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

async function createDocument(
  page: import('@playwright/test').Page,
  title: string,
  parentId: string | null = null,
) {
  const response = await page
    .context()
    .request.post('/api/documents', { data: { title, parentId } });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string; title: string };
}

test('文档行悬停显示更多与新建子文档按钮，并保持整行悬停背景', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await createDocument(page, '行操作文档');
  await page.goto('/docs');
  const item = page
    .locator('.swan-sidebar-root-documents .swan-sidebar-doc-item')
    .filter({ hasText: '行操作文档' })
    .first();
  await item.hover();
  const more = item.locator('.swan-sidebar-doc-more');
  const add = item.locator('.swan-sidebar-doc-add');
  await expect(more).toBeVisible();
  await expect(add).toBeVisible();
  const [moreBox, addBox] = await Promise.all([more.boundingBox(), add.boundingBox()]);
  expect(moreBox && addBox).toBeTruthy();
  expect(moreBox!.width).toBe(24);
  expect(moreBox!.height).toBe(24);
  expect(addBox!.width).toBe(24);
  expect(addBox!.height).toBe(24);
  expect(addBox!.x).toBeGreaterThan(moreBox!.x);
  await expect(more).toHaveCSS('color', 'rgb(38, 38, 38)');
});

test('文档行折叠箭头与图标/标题列对齐，悬停箭头保持整行底色并高亮箭头', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const parent = await createDocument(page, '对齐有子项');
  await createDocument(page, '对齐子项', parent.id);
  await createDocument(page, '对齐无子项');
  await page.goto('/docs');
  const itemByTitle = (title: string) =>
    page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item').filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: new RegExp(`^${title}$`),
      }),
    });
  const parentItem = itemByTitle('对齐有子项');
  const leafItem = itemByTitle('对齐无子项');
  const [parentIcon, parentTitle, leafIcon, leafTitle] = await Promise.all([
    parentItem.locator('.swan-sidebar-doc-icon').boundingBox(),
    parentItem.locator('.swan-sidebar-doc-title').boundingBox(),
    leafItem.locator('.swan-sidebar-doc-icon').boundingBox(),
    leafItem.locator('.swan-sidebar-doc-title').boundingBox(),
  ]);
  expect(parentIcon && parentTitle && leafIcon && leafTitle).toBeTruthy();
  expect(leafIcon!.x).toBe(parentIcon!.x);
  expect(leafTitle!.x).toBe(parentTitle!.x);
  const toggle = parentItem.locator('.swan-document-toggle');
  await expect(toggle).toHaveCSS('width', '24px');
  await expect(toggle).toHaveCSS('height', '24px');
  await toggle.hover();
  await expect
    .poll(() =>
      parentItem
        .locator(':scope > .swan-sidebar-doc')
        .evaluate((element) => getComputedStyle(element).backgroundColor),
    )
    .toBe('rgb(238, 240, 241)');
  await expect
    .poll(() => toggle.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe('rgb(223, 228, 232)');
  await expect
    .poll(() => toggle.evaluate((element) => getComputedStyle(element.querySelector('svg')!).color))
    .toBe('rgb(24, 32, 42)');
});

test('悬停子文档只显示当前行操作，不连带显示父文档或兄弟行按钮', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const parent = await createDocument(page, '操作父文档');
  await createDocument(page, '子文档甲', parent.id);
  await createDocument(page, '子文档乙', parent.id);
  await page.goto('/docs');
  const parentItem = page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '操作父文档' })
    .first();
  await parentItem.getByRole('button', { name: '展开子文档' }).click();
  const childItems = parentItem.locator('.swan-document-children > .swan-sidebar-doc-item');
  await expect(childItems).toHaveCount(2);
  const parentActions = parentItem.locator(':scope > .swan-sidebar-doc-actions');
  const parentRow = parentItem.locator(':scope > .swan-sidebar-doc');
  const childA = childItems.filter({ hasText: '子文档甲' });
  const childB = childItems.filter({ hasText: '子文档乙' });
  const childAActions = childA.locator(':scope > .swan-sidebar-doc-actions');
  const childBActions = childB.locator(':scope > .swan-sidebar-doc-actions');

  await childA.locator(':scope > .swan-sidebar-doc').click();
  await expect(childA.locator(':scope > .swan-sidebar-doc')).toHaveClass(/is-selected/);
  await childA.locator(':scope > .swan-sidebar-doc').hover();
  await expect(childAActions).toHaveCSS('opacity', '1');
  await expect(childBActions).toHaveCSS('opacity', '0');
  await expect(parentActions).toHaveCSS('opacity', '0');
  await expect(parentRow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

  await parentRow.hover();
  await expect(parentActions).toHaveCSS('opacity', '1');
  await expect(childAActions).toHaveCSS('opacity', '0');
  await expect(childBActions).toHaveCSS('opacity', '0');
  await expect(parentRow).toHaveCSS('background-color', 'rgb(238, 240, 241)');
});

test('悬停更多与新建子文档按钮时显示独立圆角底色，整行背景保持', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await createDocument(page, '图标悬停文档');
  await createDocument(page, '另一篇文档');
  await page.goto('/docs');
  const item = page
    .locator('.swan-sidebar-root-documents .swan-sidebar-doc-item')
    .filter({ hasText: '图标悬停文档' })
    .first();
  const row = item.locator(':scope > .swan-sidebar-doc');
  const more = item.locator('.swan-sidebar-doc-more');
  const add = item.locator('.swan-sidebar-doc-add');
  await row.hover();
  await expect(more).toBeVisible();
  await expect(add).toBeVisible();
  await expect(more).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(add).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

  await more.hover();
  await expect(more).toHaveCSS('background-color', 'rgb(223, 228, 232)');
  await expect(more).toHaveCSS('color', 'rgb(24, 32, 42)');
  await expect(more).toHaveCSS('border-radius', '6px');
  await expect(add).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(row).toHaveCSS('background-color', 'rgb(238, 240, 241)');

  await add.hover();
  await expect(add).toHaveCSS('background-color', 'rgb(223, 228, 232)');
  await expect(add).toHaveCSS('color', 'rgb(24, 32, 42)');
  await expect(add).toHaveCSS('border-radius', '6px');
  await expect(more).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(row).toHaveCSS('background-color', 'rgb(238, 240, 241)');
});

test('点击加号打开创建菜单，选择新建子文档后在当前文档下创建并聚焦标题', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const parent = await createDocument(page, '加号父文档');
  await createDocument(page, '其他根文档');
  await page.goto('/docs');
  const parentItem = page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '加号父文档' })
    .first();
  await parentItem.locator(':scope > .swan-sidebar-doc').hover();
  await parentItem.getByRole('button', { name: '新建子文档 加号父文档' }).click();
  await expect(page.locator('.swan-document-create-menu')).toBeVisible();
  for (const name of ['新建子文档', '从模板新建', '导入文档']) {
    await expect(page.getByRole('menuitem', { name })).toBeVisible();
  }
  const created = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/documents' &&
      response.status() === 201,
  );
  await page.getByRole('menuitem', { name: '新建子文档' }).click();
  const createdDoc = (await (await created).json()) as { id: string; parentId: string | null };
  expect(createdDoc.parentId).toBe(parent.id);
  const childItem = parentItem.locator('.swan-document-children > .swan-sidebar-doc-item');
  await expect(childItem).toHaveCount(1);
  await expect(childItem).toContainText('无标题文档');
  const titleInput = page.locator('.swan-doc-title-input');
  await expect(titleInput).toHaveValue('无标题文档');
  await expect
    .poll(() =>
      page.evaluate(() => document.activeElement?.classList.contains('swan-doc-title-input')),
    )
    .toBe(true);
});

test('更多菜单支持内联重命名、创建副本、弹窗移动和导出 Markdown', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await createDocument(page, '菜单操作文档');
  await createDocument(page, '目标父文档');
  await page.goto('/docs');
  const rowByTitle = (title: string) =>
    page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item').filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: new RegExp(`^${title}$`),
      }),
    });
  const openMenu = async (title: string) => {
    const item = rowByTitle(title);
    await item.locator(':scope > .swan-sidebar-doc').hover();
    await item.getByRole('button', { name: `更多操作 ${title}` }).click();
    await expect(page.locator('.swan-document-menu')).toBeVisible();
  };

  await openMenu('菜单操作文档');
  await page.getByRole('menuitem', { name: '重命名' }).click();
  const renameInput = page.locator('.swan-sidebar-doc-rename');
  await expect(renameInput).toBeVisible();
  await expect(renameInput).toHaveValue('菜单操作文档');
  await renameInput.fill('重命名文档');
  const renamed = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      /\/api\/documents\/[A-Za-z0-9]{24}$/.test(new URL(response.url()).pathname) &&
      response.status() === 200,
  );
  await renameInput.press('Enter');
  await renamed;
  await expect(rowByTitle('重命名文档')).toHaveCount(1);

  await openMenu('重命名文档');
  const duplicated = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/duplicate') &&
      response.status() === 201,
  );
  await page.getByRole('menuitem', { name: '创建副本' }).click();
  expect((await duplicated).status()).toBe(201);
  await expect(rowByTitle('重命名文档 副本')).toHaveCount(1);

  await openMenu('重命名文档');
  await page.getByRole('menuitem', { name: '移动...' }).click();
  const dialog = page.getByRole('dialog', { name: '移动文档' });
  await expect(dialog).toBeVisible();
  await dialog.locator('.ant-select').click();
  await page
    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
    .filter({ hasText: '目标父文档' })
    .click();
  await dialog.locator('.ant-modal-footer .ant-btn-primary').click();
  const targetItem = rowByTitle('目标父文档');
  await expect(
    targetItem
      .locator('.swan-document-children > .swan-sidebar-doc-item')
      .filter({ hasText: '重命名文档' }),
  ).toBeVisible();
  await expect(rowByTitle('重命名文档')).toHaveCount(0);

  await openMenu('目标父文档');
  await page.getByRole('menuitem', { name: '导出...' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: '导出 Markdown' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('目标父文档.md');
});

test('加号菜单支持从模板在当前文档下创建子文档', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const parent = await createDocument(page, '模板父文档');
  await createDocument(page, '其他根文档');
  await page.goto('/docs');
  const parentItem = page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '模板父文档' })
    .first();
  await parentItem.locator(':scope > .swan-sidebar-doc').hover();
  await parentItem.getByRole('button', { name: '新建子文档 模板父文档' }).click();
  await page.getByRole('menuitem', { name: '从模板新建' }).click();
  const imported = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/documents/import' &&
      response.status() === 201,
  );
  await page.getByRole('menuitem', { name: '会议纪要' }).click();
  const record = (await (await imported).json()) as { id: string; parentId: string | null };
  expect(record.parentId).toBe(parent.id);
  const child = parentItem.locator('.swan-document-children > .swan-sidebar-doc-item');
  await expect(child).toHaveCount(1);
  await expect(child).toContainText('会议纪要');
});

test('打开更多或加号菜单后鼠标移入弹层仍保持当前行按钮与背景高亮', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await createDocument(page, '菜单保持文档');
  await createDocument(page, '其他文档');
  await page.goto('/docs');
  const item = page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '菜单保持文档' })
    .first();
  const row = item.locator(':scope > .swan-sidebar-doc');
  const more = item.locator('.swan-sidebar-doc-more');
  const add = item.locator('.swan-sidebar-doc-add');
  await row.hover();
  await more.click();
  await expect(page.locator('.swan-document-menu')).toBeVisible();
  await page.getByRole('menuitem', { name: '重命名' }).hover();
  await expect(item).toHaveClass(/is-menu-open/);
  await expect(more).toHaveCSS('opacity', '1');
  await expect(add).toHaveCSS('opacity', '1');
  await expect(row).toHaveCSS('background-color', 'rgb(238, 240, 241)');
  await page.mouse.click(700, 300);
  await expect(page.locator('.swan-document-menu')).not.toBeVisible();
  await expect(item).not.toHaveClass(/is-menu-open/);
  await expect(row).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

  await row.hover();
  await add.click();
  await expect(page.locator('.swan-document-create-menu')).toBeVisible();
  await page.getByRole('menuitem', { name: '新建子文档' }).hover();
  await expect(item).toHaveClass(/is-menu-open/);
  await expect(more).toHaveCSS('opacity', '1');
  await expect(add).toHaveCSS('opacity', '1');
  await expect(row).toHaveCSS('background-color', 'rgb(238, 240, 241)');
  await page.mouse.click(700, 300);
  await expect(page.locator('.swan-document-create-menu')).not.toBeVisible();
  await expect(row).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('移动到未展开且缓存未加载的父文档时保留目标原有子文档', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const target = await createDocument(page, '目标父文档');
  await createDocument(page, '目标已有子文档', target.id);
  const source = await createDocument(page, '待移动文档');
  await createDocument(page, '其他根文档');
  await page.goto('/docs');
  const sourceItem = page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '待移动文档' })
    .first();
  await sourceItem.locator(':scope > .swan-sidebar-doc').hover();
  await sourceItem.getByRole('button', { name: '更多操作 待移动文档' }).click();
  await page.getByRole('menuitem', { name: '移动...' }).click();
  const dialog = page.getByRole('dialog', { name: '移动文档' });
  await dialog.locator('.ant-select').click();
  await page
    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
    .filter({ hasText: '目标父文档' })
    .click();
  const moved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/documents/${source.id}/move`,
  );
  await dialog.locator('.ant-modal-footer .ant-btn-primary').click();
  expect((await moved).status()).toBe(200);
  const targetItem = page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '目标父文档' })
    .first();
  const children = targetItem.locator('.swan-document-children > .swan-sidebar-doc-item');
  await expect(children).toHaveCount(2);
  await expect(children.filter({ hasText: '目标已有子文档' })).toBeVisible();
  await expect(children.filter({ hasText: '待移动文档' })).toBeVisible();
  await page.reload();
  const reloadedTarget = page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '目标父文档' })
    .first();
  await reloadedTarget.getByRole('button', { name: '展开子文档' }).click();
  await expect(
    reloadedTarget.locator('.swan-document-children > .swan-sidebar-doc-item'),
  ).toHaveCount(2);
});

test('子文档拖到根标题显示顶部落点并移到根文档顶部', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const parent = await createDocument(page, '根父文档');
  await createDocument(page, '顶部甲');
  await createDocument(page, '待提升子文档', parent.id);
  await page.goto('/docs');
  const parentItem = page
    .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item')
    .filter({ hasText: '根父文档' })
    .first();
  await parentItem.getByRole('button', { name: '展开子文档' }).click();
  const child = page
    .locator('.swan-document-children .swan-sidebar-doc-item')
    .filter({ hasText: '待提升子文档' })
    .first()
    .locator(':scope > .swan-sidebar-doc');
  const head = page.locator('.swan-sidebar-section-head');
  const sourceBox = await child.boundingBox();
  const headBox = await head.boundingBox();
  expect(sourceBox && headBox).toBeTruthy();
  await page.mouse.move(sourceBox!.x + 80, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(headBox!.x + 100, headBox!.y + headBox!.height / 2, { steps: 12 });
  await expect(page.locator('.swan-root-drop-indicator.is-top')).toBeVisible();
  await page.mouse.up();
  const rootItems = page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item');
  await expect
    .poll(async () =>
      rootItems.locator(':scope > .swan-sidebar-doc .swan-overflow-text').allTextContents(),
    )
    .toEqual(['待提升子文档', '顶部甲', '根父文档']);
});
