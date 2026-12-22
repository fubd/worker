import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

test('switches document views while the workspace skeleton is visible', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  let releaseWorkspace: (() => void) | undefined;
  const workspaceHeld = new Promise<void>((resolve) => {
    releaseWorkspace = resolve;
  });
  await page.route('**/api/workspace**', async (route) => {
    await workspaceHeld;
    await route.continue();
  });

  await page.goto('/docs');
  await expect(page.locator('.swan-workspace-is-loading')).toBeVisible();
  const loadingTopbar = page.locator('.swan-workspace-topbar');
  const loadingCrumb = loadingTopbar.locator('.swan-editor-breadcrumb-link');
  await expect(loadingCrumb).toHaveText('全部文档');
  const [topbarBox, crumbBox] = await Promise.all([
    loadingTopbar.boundingBox(),
    loadingCrumb.boundingBox(),
  ]);
  expect(topbarBox?.width ?? 0).toBeGreaterThan(600);
  expect(crumbBox?.width ?? 0).toBeGreaterThan(40);
  expect(crumbBox?.height ?? 0).toBeLessThan(30);

  for (const [name, url] of [
    ['最近浏览', /view=recent/],
    ['收藏', /view=favorites/],
    ['共享给我', /view=shared/],
    ['全部文档', /\/docs$/],
  ] as const) {
    const link = page.getByRole('link', { name });
    await link.click({ noWaitAfter: true });
    await expect(page).toHaveURL(url, { timeout: 5_000 });
    await expect(link).toHaveClass(/is-selected/, { timeout: 5_000 });
  }

  releaseWorkspace?.();
});

test('selects a document view immediately when its list request is slow', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const created = await page.context().request.post('/api/documents', {
    data: { title: '慢速视图切换', folderId: null },
  });
  expect(created.status()).toBe(201);

  await page.goto('/docs');
  await expect(page.getByRole('heading', { name: '慢速视图切换' })).toBeVisible();

  let releaseWorkspace: (() => void) | undefined;
  const workspaceHeld = new Promise<void>((resolve) => {
    releaseWorkspace = resolve;
  });
  await page.route('**/api/workspace**', async (route) => {
    await workspaceHeld;
    await route.continue();
  });

  const recentLink = page.getByRole('link', { name: '最近浏览' });
  await recentLink.click({ noWaitAfter: true });
  await expect(page).toHaveURL(/view=recent/, { timeout: 5_000 });
  await expect(recentLink).toHaveClass(/is-selected/, { timeout: 5_000 });
  await expect(page.getByRole('status', { name: '正在载入文档' })).toBeVisible();

  releaseWorkspace?.();
  await expect(page.getByRole('status', { name: '正在载入文档' })).toHaveCount(0);
});
