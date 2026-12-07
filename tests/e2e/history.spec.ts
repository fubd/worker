import { expect, test, type Page } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

async function historyIndex(page: Page): Promise<number> {
  return page.evaluate(() => {
    const index = (window.history.state as { idx?: unknown } | null)?.idx;
    return typeof index === 'number' ? index : window.history.length;
  });
}

test('repeated home section clicks add at most one history entry', async ({ page }) => {
  await page.goto('/');
  const link = page.locator('.swan-public-nav a[href="#about-yuyan"]');
  await expect(link).toBeVisible();
  const initialIndex = await historyIndex(page);

  await link.click();
  await expect(page).toHaveURL(/#about-yuyan$/);
  const firstClickIndex = await historyIndex(page);
  expect(firstClickIndex).toBeLessThanOrEqual(initialIndex + 1);

  await link.click();
  expect(await historyIndex(page)).toBe(firstClickIndex);
});

test('account sections replace hash entries and direct links still scroll', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  await page.goto('/account');
  await expect(page.getByRole('heading', { name: '个人资料' })).toBeVisible();
  const initialIndex = await historyIndex(page);
  const nav = page.getByRole('navigation', { name: '账号设置' });

  for (const [label, hash] of [
    ['登录与安全', 'security'],
    ['通知设置', 'notifications'],
    ['存储与使用情况', 'usage'],
    ['账号恢复', 'recovery'],
    ['个人资料', 'profile'],
  ] as const) {
    await nav.getByRole('link', { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`#${hash}$`));
    expect(await historyIndex(page)).toBe(initialIndex);
  }

  await page.goto('/account#recovery');
  await expect(page.getByRole('heading', { name: '账号恢复' })).toBeInViewport();
});

test('switching documents stays in one history entry', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const documents: Array<{ id: string; title: string }> = [];
  for (let index = 1; index <= 6; index += 1) {
    const title = `返回历史文档 ${index}`;
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
    documents.push({ id: ((await response.json()) as { id: string }).id, title });
  }

  await page.goto('/');
  await page.locator('.swan-home-actions').getByRole('link', { name: '进入文档' }).click();
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  const docsIndex = await historyIndex(page);
  const activeId = new URL(page.url()).pathname.split('/').at(-1);

  for (const document of documents.filter((item) => item.id !== activeId).slice(0, 5)) {
    await page
      .locator('.swan-sidebar-root-documents .swan-sidebar-doc')
      .filter({ hasText: document.title })
      .click();
    await expect(page).toHaveURL(new RegExp(`/docs/${document.id}$`));
    expect(await historyIndex(page)).toBe(docsIndex);
  }

  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
});
