import { expect, test, type Page } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

const PARAGRAPHS = [
  '发布前检查：需要补充发布步骤，再通知团队。',
  '第二段用于验证编辑模式里的划词评论体验。',
];

async function createDocument(page: Page) {
  await isolateClient(page);
  await registerByApi(page);
  const created = await page.context().request.post('/api/documents', {
    data: { title: '划词评论测试文档', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string; version: number };
  const updated = await page.context().request.patch(`/api/documents/${document.id}`, {
    data: {
      version: document.version,
      title: '划词评论测试文档',
      content: {
        type: 'doc',
        content: PARAGRAPHS.map((text) => ({
          type: 'paragraph',
          content: [{ type: 'text', text }],
        })),
      },
      contentHtml: PARAGRAPHS.map((text) => `<p>${text}</p>`).join(''),
      contentText: PARAGRAPHS.join('\n'),
    },
  });
  expect(updated.status()).toBe(200);
  return document.id;
}

async function selectTextWithMouse(page: Page, text: string) {
  const rect = await page.evaluate((target) => {
    const root = document.querySelector<HTMLElement>('.swan-editor-canvas .swan-prosemirror');
    if (!root) return null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const value = node.textContent ?? '';
      const index = value.indexOf(target);
      if (index >= 0) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + target.length);
        const box = range.getBoundingClientRect();
        return { x: box.x, y: box.y, width: box.width, height: box.height };
      }
      node = walker.nextNode();
    }
    return null;
  }, text);
  expect(rect).not.toBeNull();
  const { x, y, width, height } = rect!;
  await page.mouse.move(x + 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width - 2, y + height / 2, { steps: 8 });
  await page.mouse.up();
}

test('selecting text creates an anchored thread, supports replies, and keeps the highlight clickable', async ({
  page,
}) => {
  const documentId = await createDocument(page);
  await page.goto(`/docs/${documentId}`);
  await expect(page.getByRole('heading', { name: '划词评论测试文档' })).toBeVisible();
  await expect(page.locator('.swan-editor-canvas[data-document-mode="read"]')).toBeVisible();
  await expect(page.locator('.swan-editor-canvas[data-comment-layer="ready"]')).toHaveCount(1);

  const selectedText = '需要补充发布步骤';
  await selectTextWithMouse(page, selectedText);
  const toolbar = page.getByRole('button', { name: '评论选中文字' });
  await expect(toolbar).toBeVisible();
  await expect(page.locator('.swan-comment-popover')).toHaveCount(0);
  await toolbar.click();
  const popover = page.locator('.swan-comment-popover');
  await expect(popover).toBeVisible();
  await expect(popover.getByPlaceholder('添加评论…')).toBeVisible();
  expect(await page.evaluate(() => CSS.highlights?.has('swan-comment-draft'))).toBe(true);

  await popover.getByPlaceholder('添加评论…').fill('这里需要补充发布步骤，避免漏项。');
  await popover.getByRole('button', { name: '评论', exact: true }).click();
  await expect(popover).toHaveCount(0);
  const panel = page.locator('.swan-comments-panel');
  await expect(panel).toBeVisible();
  const thread = panel.locator('.swan-comment-thread');
  await expect(thread).toHaveCount(1);
  await expect(thread.locator('.swan-comment-quote')).toHaveText(selectedText);
  await expect(thread.locator('.swan-comment-body').first()).toContainText('这里需要补充发布步骤');
  await expect(thread.locator('.swan-comment.is-focused')).toBeVisible();
  expect(await page.evaluate(() => CSS.highlights?.has('swan-comment-anchor'))).toBe(true);
  expect(await page.evaluate(() => CSS.highlights?.has('swan-comment-anchor-active'))).toBe(true);

  await panel.getByRole('button', { name: '关闭评论' }).click();
  await expect(panel).toHaveCount(0);
  expect(await page.evaluate(() => CSS.highlights?.has('swan-comment-anchor'))).toBe(true);

  // 刷新后锚点必须能从持久化评论重新定位，不能只在刚发布的内存状态里生效。
  await page.reload();
  await expect(page.getByRole('heading', { name: '划词评论测试文档' })).toBeVisible();
  await expect(page.locator('.swan-editor-canvas[data-comment-layer="ready"]')).toHaveCount(1);
  await expect
    .poll(() => page.evaluate(() => CSS.highlights?.has('swan-comment-anchor')))
    .toBe(true);

  const highlightRect = await page.evaluate((target) => {
    const root = document.querySelector<HTMLElement>('.swan-editor-canvas .swan-prosemirror');
    if (!root) return null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const value = node.textContent ?? '';
      const index = value.indexOf(target);
      if (index >= 0) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + target.length);
        const box = range.getBoundingClientRect();
        return { x: box.x, y: box.y, width: box.width, height: box.height };
      }
      node = walker.nextNode();
    }
    return null;
  }, selectedText);
  expect(highlightRect).not.toBeNull();
  await page.mouse.click(
    highlightRect!.x + highlightRect!.width / 2,
    highlightRect!.y + highlightRect!.height / 2,
  );
  await expect(panel).toBeVisible();
  await expect(thread.locator('.swan-comment.is-focused')).toBeVisible();

  await thread.getByRole('button', { name: '回复评论' }).first().click();
  const replyEditor = thread.locator('.swan-comment-reply-editor');
  await expect(replyEditor).toBeVisible();
  await replyEditor.locator('textarea').fill('同意，我稍后补充具体步骤。');
  await replyEditor.getByRole('button', { name: '回复', exact: true }).click();
  const reply = thread.locator('.swan-comment.is-reply');
  await expect(reply).toHaveCount(1);
  await expect(reply).toContainText('同意，我稍后补充具体步骤。');
  await expect(replyEditor).toHaveCount(0);

  await reply.getByRole('button', { name: '编辑评论' }).click();
  await reply.locator('textarea').fill('同意，补充步骤已更新。');
  await reply.getByRole('button', { name: '保存' }).click();
  await expect(reply).toContainText('同意，补充步骤已更新。');

  await reply.getByRole('button', { name: '删除评论' }).click();
  await page
    .locator('.ant-modal-confirm')
    .getByRole('button', { name: /删\s*除/ })
    .click();
  await expect(reply).toContainText('这条回复已删除');
});

test('anchored comments also work while editing the document', async ({ page }) => {
  const documentId = await createDocument(page);
  await page.goto(`/docs/${documentId}`);
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await expect(page.locator('.swan-editor-canvas[data-document-mode="edit"]')).toBeVisible();
  await expect(page.locator('.swan-editor-canvas[data-comment-layer="ready"]')).toHaveCount(1);
  const editor = page.locator('.swan-editor-canvas .swan-prosemirror');
  await expect(editor).toHaveAttribute('contenteditable', 'true');

  const selectedText = '验证编辑模式里的划词评论体验';
  await selectTextWithMouse(page, selectedText);
  const toolbar = page.getByRole('button', { name: '评论选中文字' });
  await expect(toolbar).toBeVisible();
  await expect(page.locator('.swan-comment-popover')).toHaveCount(0);
  await toolbar.click();
  const popover = page.locator('.swan-comment-popover');
  await expect(popover).toBeVisible();
  await popover.getByPlaceholder('添加评论…').fill('编辑时也能直接针对这句话评论。');
  await popover.getByRole('button', { name: '评论', exact: true }).click();

  const panel = page.locator('.swan-comments-panel');
  await expect(panel).toBeVisible();
  const thread = panel.locator('.swan-comment-thread');
  await expect(thread).toHaveCount(1);
  await expect(thread.locator('.swan-comment-quote')).toHaveText(selectedText);
  await expect(thread.locator('.swan-comment-body')).toContainText('编辑时也能直接针对这句话评论');
  expect(await page.evaluate(() => CSS.highlights?.has('swan-comment-anchor'))).toBe(true);

  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(page.locator('.swan-editor-canvas[data-document-mode="read"]')).toBeVisible();
  await expect(page.locator('.swan-editor-canvas .swan-reader-prosemirror')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => CSS.highlights?.has('swan-comment-anchor')))
    .toBe(true);
});

test('selecting text in the editor does not steal focus from copy and paste', async ({ page }) => {
  const documentId = await createDocument(page);
  await page.goto(`/docs/${documentId}`);
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await expect(page.locator('.swan-editor-canvas[data-document-mode="edit"]')).toBeVisible();
  await expect(page.locator('.swan-editor-canvas[data-comment-layer="ready"]')).toHaveCount(1);
  const editor = page.locator('.swan-editor-canvas .swan-prosemirror');
  await expect(editor).toHaveAttribute('contenteditable', 'true');

  const copiedText = '发布前检查';
  await selectTextWithMouse(page, copiedText);
  await expect(page.getByRole('button', { name: '评论选中文字' })).toBeVisible();
  await expect(page.locator('.swan-comment-popover')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.getAttribute('contenteditable'))).toBe(
    'true',
  );

  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  await page.keyboard.press(`${modifier}+c`);
  const target = await page.evaluate((text) => {
    const root = document.querySelector<HTMLElement>('.swan-editor-canvas .swan-prosemirror');
    if (!root) return null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const index = (node.textContent ?? '').indexOf(text);
      if (index >= 0) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + text.length);
        const box = range.getBoundingClientRect();
        return { x: box.x + box.width - 1, y: box.y + box.height / 2 };
      }
      node = walker.nextNode();
    }
    return null;
  }, PARAGRAPHS[1]);
  expect(target).not.toBeNull();
  await page.mouse.click(target!.x, target!.y);
  await page.keyboard.press(`${modifier}+v`);
  await expect(editor).toContainText(`${PARAGRAPHS[1]}${copiedText}`);
});
