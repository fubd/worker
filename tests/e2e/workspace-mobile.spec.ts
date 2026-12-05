import { expect, test } from '@playwright/test';

import {
  isolateClient,
  registerByApi,
  createDocumentFromSidebar,
  expectVisibleTouchTargets,
} from './workspace-helpers';

test('mobile workspace keeps the topbar readable and primary targets at least 44px', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  await page.goto('/docs');
  await createDocumentFromSidebar(page);
  await page.getByPlaceholder('无标题文档').fill('移动端走查');
  await page.getByRole('textbox', { name: '文档正文' }).fill('移动端正文');
  await expect(page.getByText('已保存')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: /打开位置菜单/ })).toBeVisible();
  await expect(page.getByRole('button', { name: '收起文档列表' })).toBeHidden();
  await expect(page.getByRole('separator', { name: '调整侧栏宽度' })).toBeHidden();
  const topbarActions = page.locator('.swan-workspace-actions');
  await expect(topbarActions.getByRole('button', { name: '附件' })).toHaveCount(0);
  await expect(topbarActions.getByRole('button', { name: '分享与权限' })).toBeHidden();
  await expect(topbarActions.getByRole('button', { name: '演示' })).toBeHidden();

  const dimensions = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);

  for (const name of [/打开菜单/, /打开位置菜单/, /文档操作/, /完成|编辑/]) {
    const locator = page.getByRole('button', { name });
    const box = await locator.boundingBox();
    expect(box, String(name)).not.toBeNull();
    expect(box?.width ?? 0, `${name} width`).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0, `${name} height`).toBeGreaterThanOrEqual(44);
  }

  await expect(page.locator('.swan-format-more')).toBeVisible();
  await expect(page.locator('.swan-format-secondary').first()).toBeHidden();

  await page.getByRole('button', { name: '文档操作' }).click();
  const documentActions = page.getByRole('menu');
  await expect(documentActions.getByRole('menuitem', { name: '分享与权限' })).toBeVisible();
  await expect(documentActions.getByRole('menuitem', { name: '附件' })).toBeVisible();
  await expect(documentActions.getByRole('menuitem', { name: '演示' })).toBeVisible();
  await documentActions.getByRole('menuitem', { name: '演示' }).click();
  await expect(page.locator('.swan-workspace')).toHaveClass(/is-presenting/);
  await expect(page.getByRole('button', { name: '退出演示' })).toBeVisible();
  await page.getByRole('button', { name: '退出演示' }).click();
  await expect(page.locator('.swan-workspace')).not.toHaveClass(/is-presenting/);

  await page.getByRole('button', { name: '打开菜单' }).click();
  const addButton = page
    .locator('.swan-sidebar')
    .getByRole('button', { name: '新建', exact: true });
  await expect(addButton).toHaveCount(1);
  const addButtonBox = await addButton.boundingBox();
  expect(addButtonBox).not.toBeNull();
  expect(Math.round(addButtonBox?.width ?? 0)).toBeGreaterThanOrEqual(44);
  expect(Math.round(addButtonBox?.height ?? 0)).toBeGreaterThanOrEqual(44);
});

test('mobile public entry controls keep 44px touch targets', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '让文字 飞起来。' })).toBeVisible();
  await expectVisibleTouchTargets(page, [
    '.swan-public-brand',
    '.swan-public-nav a',
    '.swan-home-actions .swan-public-button',
    '.swan-public-footer a',
  ]);

  await page.goto('/login');
  await expect(page.getByRole('heading', { name: '回到你的文字' })).toBeVisible();
  await expectVisibleTouchTargets(page, [
    '.swan-public-brand',
    '.swan-login-back',
    '.swan-login-form .ant-input-suffix',
    '.swan-login-switch button',
  ]);
});
