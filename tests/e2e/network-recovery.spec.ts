import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

test('failed autosave keeps edits and a retry persists them', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const created = await page.context().request.post('/api/documents', {
    data: { title: '保存恢复文档', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string };

  let failSave = true;
  await page.route(/\/api\/documents\/[A-Za-z0-9]{24}$/, async (route) => {
    if (route.request().method() === 'PATCH' && failSave) {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: '模拟网络保存失败' }),
      });
      return;
    }
    await route.continue();
  });

  await page.goto(`/docs/${document.id}`);
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await page.getByRole('textbox', { name: '无标题文档' }).fill('保存失败后仍保留');
  await page.getByRole('textbox', { name: '文档正文' }).fill('这段内容不能在失败时丢失。');

  await expect(page.locator('.swan-save-state.is-error')).toContainText('保存失败');
  await expect(page.getByRole('textbox', { name: '无标题文档' })).toHaveValue('保存失败后仍保留');
  await expect(page.getByRole('textbox', { name: '文档正文' })).toContainText(
    '这段内容不能在失败时丢失。',
  );

  failSave = false;
  await page.getByRole('button', { name: '重试' }).click();
  await expect(page.locator('.swan-save-state.is-saved')).toContainText('已保存');

  await page.reload();
  await expect(page.getByRole('textbox', { name: '无标题文档' })).toHaveValue('保存失败后仍保留');
  await expect(page.getByRole('textbox', { name: '文档正文' })).toContainText(
    '这段内容不能在失败时丢失。',
  );
});
