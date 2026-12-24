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
