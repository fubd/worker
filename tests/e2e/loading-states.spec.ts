import { expect, test, type Page } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

const delay = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function expectNoSkeleton(page: Page) {
  await expect(page.locator('.swan-skeleton-bar')).toHaveCount(0);
  await expect(page.locator('.swan-loading-surface')).toHaveCount(0);
}

test('account entry keeps a stable shell while auth resolves', async ({ page }) => {
  await isolateClient(page);
  const { username } = await registerByApi(page);
  await page.route('**/api/auth/me', async (route) => {
    await delay(1_000);
    await route.continue();
  });

  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: '账号设置' })).toBeVisible();
  await expectNoSkeleton(page);
  await expect(page.getByRole('heading', { name: username })).toBeVisible();
});

test('docs entry shows stable navigation while workspace data resolves', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await page.route('**/api/workspace*', async (route) => {
    await delay(1_000);
    await route.continue();
  });

  await page.goto('/docs', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('正在打开工作区')).toBeVisible();
  await expect(page.getByRole('navigation', { name: '文档视图' })).toBeVisible();
  await expectNoSkeleton(page);
  await expect(page.locator('.swan-sidebar-user')).toBeVisible();
});

test('share entry uses a quiet status instead of a document skeleton', async ({ page }) => {
  await page.route('**/api/shares/*', async (route) => {
    await delay(1_000);
    await route.continue();
  });

  await page.goto('/share/AAAAAAAAAAAAAAAAAAAAAAAA', {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByText('正在打开分享文档')).toBeVisible();
  await expectNoSkeleton(page);
  await expect(page.getByText('这篇分享已经结束')).toBeVisible();
});
