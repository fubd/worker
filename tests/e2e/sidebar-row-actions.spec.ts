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
