import { expect, test } from '@playwright/test';

import type { DocumentComment } from '../../src/shared/types';
import { createIsolatedPage, isolateClient, registerByApi } from './workspace-helpers';

test('document comments are plain text and can be posted, edited, and deleted in one flat thread', async ({
  browser,
  baseURL,
  page,
}) => {
  await isolateClient(page);
  const { username } = await registerByApi(page);
  const created = await page.context().request.post('/api/documents', {
    data: { title: '评论测试文档', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string };

  await page.goto(`/docs/${document.id}`);
  await page.getByRole('button', { name: '页面评论' }).click();
  const panel = page.locator('.swan-comments-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { name: '评论' })).toHaveText('评论');
  await expect(page.locator('.ant-drawer')).toHaveCount(0);
  await expect(page.locator('.swan-workspace-main')).toHaveClass(/has-comments-panel/);
  await expect(page.getByRole('heading', { name: '评论测试文档' })).toBeVisible();
  await expect(page.getByText('还没有评论')).toBeVisible();
  await expect(panel.getByRole('button', { name: '提及' })).toHaveCount(0);

  const composer = page.getByPlaceholder('写下评论…');
  await composer.fill('@');
  const mentionList = page.getByRole('listbox', { name: '选择要提及的成员' });
  await expect(mentionList).toBeVisible();
  await expect(mentionList.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(composer).toHaveValue(`@${username} `);
  await composer.fill(`@${username} 第一版评论`);
  await panel.getByRole('button', { name: '评论', exact: true }).click();
  const comment = page.locator('.swan-comment').first();
  await expect(comment).toBeVisible();
  await expect(comment).toContainText(`@${username} 第一版评论`);
  const afterFirst = await page.context().request.get(`/api/documents/${document.id}/comments`);
  const savedFirst = ((await afterFirst.json()) as { items: DocumentComment[] }).items.find(
    (item) => item.bodyText.includes('第一版评论'),
  );
  expect(savedFirst?.mentionUsernames).toEqual([username]);

  await composer.fill('第二条普通评论');
  await panel.getByRole('button', { name: '评论', exact: true }).click();
  const secondComment = page.locator('.swan-comment').last();
  await expect(secondComment).toContainText('第二条普通评论');

  const originalComment = page.locator('.swan-comment').first();
  await expect(originalComment).toContainText(`@${username} 第一版评论`);
  await originalComment.getByRole('button', { name: '编辑评论' }).click();
  const editor = originalComment.locator('textarea');
  await editor.fill('修改后的评论');
  await originalComment.getByRole('button', { name: '保存' }).click();
  await expect(originalComment).toContainText('修改后的评论');

  await expect(panel.getByRole('tab')).toHaveCount(0);
  await expect(panel.getByText('修改建议', { exact: true })).toHaveCount(0);
  await expect(panel.getByPlaceholder('引用原文片段（可选）')).toHaveCount(0);
  await expect(panel.locator('.swan-comment-kind, .swan-comment-quote')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: /已解决|重新打开/ })).toHaveCount(0);
  await expect(panel.locator('.swan-comment')).toHaveCount(2);

  await originalComment.getByRole('button', { name: '删除评论' }).click();
  await page
    .locator('.ant-modal-confirm')
    .getByRole('button', { name: /删\s*除/ })
    .click();
  await expect(originalComment).toContainText('这条评论已删除');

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
  const rejectedLegacy = await page
    .context()
    .request.post(`/api/documents/${document.id}/comments`, {
      data: { bodyText: '旧字段评论', kind: 'suggestion', quoteText: '原句片段' },
    });
  expect(rejectedLegacy.status()).toBe(400);
  expect(await rejectedLegacy.json()).toEqual({ error: '评论包含不支持的字段，请刷新页面后重试' });

  await panel.getByRole('button', { name: '关闭评论' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.swan-workspace-main')).not.toHaveClass(/has-comments-panel/);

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
