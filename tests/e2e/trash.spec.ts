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
  await expect(page.locator('.swan-trash-eyebrow')).toHaveCount(0);
  await expect(page.locator('.swan-trash-search')).toHaveCount(0);
  await expect(
    page.locator('.swan-trash-header').getByRole('link', { name: '返回文档' }),
  ).toHaveCount(0);

  const back = page.locator('.swan-trash-title-back');
  const heading = page.getByRole('heading', { name: '回收站', exact: true });
  const description = page.locator('.swan-trash-title-row p');
  const backBox = await back.boundingBox();
  const headingBox = await heading.boundingBox();
  const descriptionBox = await description.boundingBox();
  expect(backBox).not.toBeNull();
  expect(headingBox).not.toBeNull();
  expect(descriptionBox).not.toBeNull();
  expect((backBox?.x ?? 0) + (backBox?.width ?? 0)).toBeLessThan(headingBox?.x ?? 0);
  expect(
    Math.abs(
      (backBox?.y ?? 0) +
        (backBox?.height ?? 0) / 2 -
        ((headingBox?.y ?? 0) + (headingBox?.height ?? 0) / 2),
    ),
  ).toBeLessThanOrEqual(2);
  expect(Math.abs((descriptionBox?.x ?? 0) - (headingBox?.x ?? 0))).toBeLessThanOrEqual(1);

  const row = page.locator('.swan-trash-document').filter({
    hasText: '独立回收站恢复验收',
  });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: '恢复', exact: true }).click();
  await expect(page.getByText('文档已恢复')).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(page.getByText('回收站是空的')).toBeVisible();
});

test('groups cascading deletions by batch and restores the whole batch', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const parentResponse = await page.context().request.post('/api/documents', {
    data: { title: '批次父文档', folderId: null },
  });
  expect(parentResponse.status()).toBe(201);
  const parent = (await parentResponse.json()) as { id: string };
  const childResponse = await page.context().request.post('/api/documents', {
    data: { title: '批次子文档', folderId: null, parentId: parent.id },
  });
  expect(childResponse.status()).toBe(201);
  const deleted = await page.context().request.delete(`/api/documents/${parent.id}`);
  expect(deleted.status()).toBe(200);
  expect(((await deleted.json()) as { deletedIds: string[] }).deletedIds).toHaveLength(2);

  await page.goto('/trash');
  const batch = page.locator('.swan-trash-batch');
  await expect(batch).toHaveCount(1);
  await expect(batch).toContainText('同一批删除 · 2 篇文档');
  await expect(batch.locator('.swan-trash-document')).toHaveCount(2);
  await batch.getByRole('button', { name: '恢复整批' }).click();
  await expect(page.getByText('已恢复 2 篇文档')).toBeVisible();
  await expect(page.getByText('回收站是空的')).toBeVisible();

  const roots = await page.context().request.get('/api/documents?sort=edited');
  expect(roots.status()).toBe(200);
  expect(
    ((await roots.json()) as { items: Array<{ title: string }> }).items.map((item) => item.title),
  ).toContain('批次父文档');
  const children = await page.context().request.get(`/api/documents/${parent.id}/children`);
  expect(children.status()).toBe(200);
  expect(
    ((await children.json()) as { items: Array<{ title: string }> }).items.map(
      (item) => item.title,
    ),
  ).toEqual(['批次子文档']);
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
  const back = await page.getByRole('link', { name: '返回文档' }).boundingBox();
  expect(restore?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(more?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(back?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(back?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
