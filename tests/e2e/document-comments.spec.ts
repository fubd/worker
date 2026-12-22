import { expect, test } from '@playwright/test';

import { createIsolatedPage, isolateClient, registerByApi } from './workspace-helpers';

test('document comments are plain text and can be posted, edited, and deleted in one flat thread', async ({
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
  await expect(page.locator('.swan-comments-drawer .ant-drawer-title')).toHaveText('评论');
  await expect(page.getByText('还没有评论')).toBeVisible();

  const composer = page.getByPlaceholder('写下评论…');
  await composer.fill('第一版评论');
  await page.getByRole('button', { name: '发布评论' }).click();
  const comment = page.locator('.swan-comment').first();
  await expect(comment).toBeVisible();
  await expect(comment).toContainText('第一版评论');

  await composer.fill('第二条普通评论');
  await page.getByRole('button', { name: '发布评论' }).click();
  const secondComment = page.locator('.swan-comment').first();
  await expect(secondComment).toContainText('第二条普通评论');

  const originalComment = page.locator('.swan-comment').last();
  await expect(originalComment).toContainText('第一版评论');
  await originalComment.getByRole('button', { name: '编辑评论' }).click();
  const editor = originalComment.locator('textarea');
  await editor.fill('修改后的评论');
  await originalComment.getByRole('button', { name: '保存' }).click();
  await expect(originalComment).toContainText('修改后的评论');

  const drawer = page.locator('.swan-comments-drawer');
  await expect(drawer.getByRole('tab')).toHaveCount(0);
  await expect(drawer.getByText('修改建议', { exact: true })).toHaveCount(0);
  await expect(drawer.getByPlaceholder('引用原文片段（可选）')).toHaveCount(0);
  await expect(drawer.locator('.swan-comment-kind, .swan-comment-quote')).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: /已解决|重新打开/ })).toHaveCount(0);
  await expect(drawer.locator('.swan-comment')).toHaveCount(2);

  await originalComment.getByRole('button', { name: '删除评论' }).click();
  await page
    .locator('.ant-modal-confirm')
    .getByRole('button', { name: /删\s*除/ })
    .click();
  await expect(originalComment).toContainText('这条评论已删除');

  // 旧客户端即使还传建议字段，服务端也只保存普通评论，响应不再暴露建议或解决状态。
  const legacy = await page.context().request.post(`/api/documents/${document.id}/comments`, {
    data: { bodyText: '旧字段评论', kind: 'suggestion', quoteText: '原句片段' },
  });
  expect(legacy.status()).toBe(201);
  const legacyComment = (await legacy.json()) as Record<string, unknown>;
  expect(legacyComment.bodyText).toBe('旧字段评论');
  expect(legacyComment).not.toHaveProperty('kind');
  expect(legacyComment).not.toHaveProperty('quoteText');
  expect(legacyComment).not.toHaveProperty('status');
  const listed = await page.context().request.get(`/api/documents/${document.id}/comments`);
  expect(listed.status()).toBe(200);
  const listedComments = (await listed.json()) as {
    items: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
  expect(listedComments).not.toHaveProperty('canResolve');
  for (const item of listedComments.items) {
    expect(item).not.toHaveProperty('kind');
    expect(item).not.toHaveProperty('quoteText');
    expect(item).not.toHaveProperty('status');
  }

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
