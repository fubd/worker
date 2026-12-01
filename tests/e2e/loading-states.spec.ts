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
  let workspaceRequests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/workspace') workspaceRequests += 1;
  });
  let releaseWorkspace = () => {};
  const workspaceGate = new Promise<void>((resolve) => {
    releaseWorkspace = resolve;
  });
  await page.route('**/api/workspace*', async (route) => {
    await workspaceGate;
    await route.continue();
  });

  await page.goto('/docs', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('navigation', { name: '文档视图' })).toBeVisible();
  if (!process.env.PLAYWRIGHT_PRODUCTION_PROXY) {
    await expect(page.locator('.swan-skeleton-bar').first()).toBeVisible();
  }
  releaseWorkspace();
  await expect(page.locator('.swan-sidebar-user')).toBeVisible();
  await expectNoSkeleton(page);
  expect(workspaceRequests).toBe(1);
});

test('docs entry skips loading status when workspace resolves quickly', async ({ page }) => {
  test.skip(
    !process.env.PLAYWRIGHT_PRODUCTION_PROXY,
    'Requires the production HTML prefetch path served by dev:preview',
  );
  await isolateClient(page);
  await registerByApi(page);
  const title = `快速加载 ${Date.now()}`;
  const created = await page.context().request.post('/api/documents', {
    data: { title, folderId: null },
  });
  expect(created.ok()).toBe(true);

  await page.addInitScript(() => {
    const state = { loadingTextSeen: false };
    Object.assign(window, { __docsLoadingState: state });
    const record = () => {
      const text = document.documentElement?.textContent ?? '';
      if (text.includes('正在打开工作区') || text.includes('正在打开文档')) {
        state.loadingTextSeen = true;
      }
    };
    const observe = () => {
      record();
      new MutationObserver(record).observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    };
    if (document.documentElement) observe();
    else document.addEventListener('readystatechange', observe, { once: true });
  });

  await page.goto('/docs', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(title).first()).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as { __docsLoadingState?: { loadingTextSeen: boolean } }).__docsLoadingState,
    ),
  ).toEqual({ loadingTextSeen: false });
  await expectNoSkeleton(page);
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
