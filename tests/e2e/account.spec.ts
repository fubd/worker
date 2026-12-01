import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi, uniqueUsername } from './workspace-helpers';

test('opens the account center, updates the display name, and persists it', async ({ page }) => {
  await isolateClient(page);
  const { username } = await registerByApi(page);
  const displayName = `雨燕作者${Date.now().toString().slice(-6)}`;

  await page.goto('/docs');
  await expect(page.locator('.swan-sidebar-user')).toBeVisible();
  await expect(page.locator('.swan-sidebar-nav').getByText('回收站')).toHaveCount(0);
  await expect(page.locator('.swan-sidebar-footer-tools').getByText('回收站')).toBeVisible();

  await page.locator('.swan-sidebar-user').click();
  await expect(page.getByRole('link', { name: '账号设置' })).toBeVisible();
  const accountPanel = page.locator('.swan-account-panel');
  await expect(accountPanel.getByText('登录与安全')).toBeVisible();
  await expect(accountPanel.locator('.swan-account-panel-method')).toHaveCount(1);
  await expect(accountPanel.getByText('1 种方式')).toHaveCount(0);
  await page.getByRole('link', { name: '账号设置' }).click();

  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole('heading', { name: username })).toBeVisible();
  await expect(page.getByRole('heading', { name: '登录与安全' })).toBeVisible();
  await expect(page.getByText('账号恢复边界')).toBeVisible();

  await page.getByLabel('显示名称').fill(displayName);
  await page.getByRole('button', { name: '保存资料' }).click();
  await expect(page.getByText('显示名称已更新')).toBeVisible();
  await expect(page.getByRole('heading', { name: displayName })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: displayName })).toBeVisible();
  await expect(page.locator('.swan-account-usage-card').first()).toContainText('0 / 1000');
});

test('account center remains usable on mobile', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('/account');
  await expect(page.getByRole('heading', { name: '个人资料' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '登录与安全' })).toBeVisible();
  await expect(page.getByRole('button', { name: '保存资料' })).toBeVisible();

  const saveButton = await page.getByRole('button', { name: '保存资料' }).boundingBox();
  expect(saveButton?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
