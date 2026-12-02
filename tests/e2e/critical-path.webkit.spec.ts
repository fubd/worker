import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

test('WebKit covers the public entry, editor save and reload @webkit @smoke', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /让文字/ })).toBeVisible();
  await expect(page.locator('.swan-home-actions').getByRole('link')).toBeVisible();

  await page.goto('/login');
  await expect(page.getByRole('heading', { name: '回到你的文字' })).toBeVisible();

  await isolateClient(page);
  await registerByApi(page);
  const created = await page.context().request.post('/api/documents', {
    data: { title: 'WebKit 验收文档', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string };

  await page.goto(`/docs/${document.id}`);
  await expect(page.getByRole('heading', { name: 'WebKit 验收文档' })).toBeVisible();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await page.getByRole('textbox', { name: '无标题文档' }).fill('WebKit 编辑已保存');
  await page.getByRole('textbox', { name: '文档正文' }).fill('Safari 内核也能正常自动保存。');
  await expect(page.locator('.swan-save-state.is-saved')).toContainText('已保存');

  await page.reload();
  await expect(page.getByRole('textbox', { name: '无标题文档' })).toHaveValue('WebKit 编辑已保存');
  await expect(page.getByRole('textbox', { name: '文档正文' })).toContainText(
    'Safari 内核也能正常自动保存。',
  );
});
