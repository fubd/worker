import { expect, test } from '@playwright/test';

import { createIsolatedPage, isolateClient, registerByApi } from './workspace-helpers';

test('document comments can be posted, edited, resolved, and deleted', async ({
  browser,
  baseURL,
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const created = await page.context().request.post('/api/documents', {
    data: { title: '评论测试文档', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string };

  await page.goto(`/docs/${document.id}`);
  await page.getByRole('button', { name: '页面评论' }).click();
  await expect(page.getByText('页面评论', { exact: true })).toBeVisible();
  await expect(page.getByText('还没有评论')).toBeVisible();

  const composer = page.getByPlaceholder('写下评论…');
  await composer.fill('第一版评论');
  await page.getByRole('button', { name: '发布评论' }).click();
  const comment = page.locator('.swan-comment').first();
  await expect(comment).toBeVisible();
  await expect(comment).toContainText('第一版评论');

  await comment.getByRole('button', { name: '编辑评论' }).click();
  const editor = comment.locator('textarea');
  await editor.fill('修改后的评论');
  await comment.getByRole('button', { name: '保存' }).click();
  await expect(comment).toContainText('修改后的评论');

  await comment.getByRole('button', { name: '标记为已解决' }).click();
  await expect(comment).toContainText('已解决');
  // 阶段四：评论筛选（全部/未解决/已解决）与计数
  await expect(page.getByRole('tab', { name: /已解决/ })).toContainText('1');
  await page.getByRole('tab', { name: /未解决/ }).click();
  await expect(page.getByText('没有待解决的评论')).toBeVisible();
  await page.getByRole('tab', { name: /已解决/ }).click();
  await expect(page.locator('.swan-comment')).toContainText('修改后的评论');

  await comment.getByRole('button', { name: '删除评论' }).click();
  await page
    .locator('.ant-modal-confirm')
    .getByRole('button', { name: /删\s*除/ })
    .click();
  await expect(comment).toContainText('这条评论已删除');

  const stranger = await createIsolatedPage(browser, baseURL);
  try {
    await registerByApi(stranger.page);
    const forbidden = await stranger.page
      .context()
      .request.get(`/api/documents/${document.id}/comments`);
    expect(forbidden.status()).toBe(404);
  } finally {
    await stranger.context.close();
  }
});
