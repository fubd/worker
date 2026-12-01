import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi, createDocumentFromSidebar } from './workspace-helpers';

test('permanently deletes a trashed document and its attachment metadata', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await page.goto('/docs');
  await expect(page.getByRole('link', { name: '回收站' })).toBeVisible();
  const created = await page.context().request.post('/api/documents', {
    data: { title: '永久删除验收', folderId: null },
  });
  expect(created.status()).toBe(201);
  const documentId = ((await created.json()) as { id: string }).id;

  const uploaded = await page.context().request.post(`/api/documents/${documentId}/attachments`, {
    multipart: {
      file: {
        name: 'm5.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('M5 attachment cleanup'),
      },
    },
  });
  expect(uploaded.status()).toBe(201);

  const deleted = await page.context().request.delete(`/api/documents/${documentId}`);
  expect(deleted.status()).toBe(200);

  await page.goto('/docs?view=trash');
  await expect(page.getByRole('link', { name: '回收站' })).toBeVisible();
  await page.getByRole('link', { name: '回收站' }).click();
  const row = page.locator('.swan-sidebar-doc.is-trash').filter({ hasText: '永久删除验收' });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: '永久删除 永久删除验收' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '永久删除', exact: true }).click();
  await expect(row).toHaveCount(0);

  const trash = await page.context().request.get('/api/documents/trash');
  expect(trash.status()).toBe(200);
  expect(
    ((await trash.json()) as { items: Array<{ id: string }> }).items.some(
      (item) => item.id === documentId,
    ),
  ).toBe(false);
  expect(
    (await page.context().request.get(`/api/documents/${documentId}/attachments`)).status(),
  ).toBe(404);
});

test('typing right after creating a document keeps the typed title', async ({ page }) => {
  // 降速放大「新建 → 路由加载 → 补设当前文档」之间的窗口，标题在这一拍曾被服务端标题覆盖
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  await isolateClient(page);
  await registerByApi(page);
  // 竞态需要一次「已打开文档 → 新文档」的切换，空账号不会触发
  const existing = await page.context().request.post('/api/documents', {
    data: { title: '根目录文档', folderId: null },
  });
  expect(existing.status()).toBe(201);

  await page.goto('/docs');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  await createDocumentFromSidebar(page);
  const title = page.getByRole('textbox', { name: '无标题文档' });
  await title.fill('新建后立刻输入的标题');
  await expect(page.getByText('已保存')).toBeVisible();
  // 等网络彻底静默，覆盖「晚到的路由加载把标题覆盖」的窗口，替代固定等待
  await page.waitForLoadState('networkidle');
  await expect(title).toHaveValue('新建后立刻输入的标题');
});

test('typing right after importing a document edits the imported one and keeps the title', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  // 导入前先打开一篇文档：导入后必须切到新文档，输入不能落到旧文档上
  const existing = await page.context().request.post('/api/documents', {
    data: { title: '导入前的文档', folderId: null },
  });
  expect(existing.status()).toBe(201);
  await page.goto('/docs');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  const beforeImportUrl = page.url();
  await page.getByRole('button', { name: '新建或导入' }).click();
  await page.getByRole('menuitem', { name: '导入文档' }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: '导入笔记.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('导入的正文段落'),
  });
  await page.getByRole('button', { name: '导入并打开' }).click();

  const title = page.getByRole('textbox', { name: '无标题文档' });
  await expect(title).toHaveValue('导入笔记');
  await title.fill('导入后立刻输入的标题');
  await expect(page.getByText('已保存')).toBeVisible();
  // 等网络彻底静默，覆盖「晚到的路由加载把标题覆盖」的窗口，替代固定等待
  await page.waitForLoadState('networkidle');
  await expect(title).toHaveValue('导入后立刻输入的标题');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  expect(page.url()).not.toBe(beforeImportUrl);
  await expect(page.locator('.swan-prosemirror')).toContainText('导入的正文段落');
  await page.reload();
  await expect(page.getByRole('textbox', { name: '无标题文档' })).toHaveValue(
    '导入后立刻输入的标题',
  );
  await expect(page.locator('.swan-prosemirror')).toContainText('导入的正文段落');
});
