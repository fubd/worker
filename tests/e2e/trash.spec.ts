import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

async function createTrashedDocument(
  page: import('@playwright/test').Page,
  title: string,
): Promise<string> {
  const created = await page.context().request.post('/api/documents', {
    data: { title, folderId: null },
  });
  expect(created.status()).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  const deleted = await page.context().request.delete(`/api/documents/${id}`);
  expect(deleted.status()).toBe(200);
  return id;
}

test('opens the standalone trash page and restores a document', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await createTrashedDocument(page, '独立回收站恢复验收');

  await page.goto('/docs?view=trash');
  await expect(page).toHaveURL(/\/trash$/);
  await expect(page.getByRole('heading', { name: '回收站', exact: true })).toBeVisible();
  await expect(page.locator('.swan-sidebar')).toHaveCount(0);
  await expect(page.getByText('1 篇文档', { exact: true })).toBeVisible();

  const row = page.locator('.swan-trash-document').filter({
    hasText: '独立回收站恢复验收',
  });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: '恢复', exact: true }).click();
  await expect(page.getByText('文档已恢复')).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(page.getByText('回收站是空的')).toBeVisible();
});

test('filters trash documents and keeps the mobile layout usable', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await createTrashedDocument(page, '移动端回收站验收');
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('/trash');
  await expect(page.getByRole('heading', { name: '回收站', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /今天/ })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: /今天/ }).click();
  await expect(page.getByRole('button', { name: /今天/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.locator('.swan-trash-document').filter({ hasText: '移动端回收站验收' }),
  ).toBeVisible();

  const restore = await page.getByRole('button', { name: '恢复', exact: true }).boundingBox();
  const more = await page.getByRole('button', { name: '更多操作 移动端回收站验收' }).boundingBox();
  expect(restore?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(more?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
