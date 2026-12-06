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
  let sessionRequests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/auth/me') sessionRequests += 1;
  });
  await page.route('**/api/account', async (route) => {
    await delay(1_000);
    await route.continue();
  });

  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: '账号设置' })).toBeVisible();
  await expectNoSkeleton(page);
  await expect(page.getByRole('heading', { name: username })).toBeVisible();
  expect(sessionRequests).toBe(0);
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

test('docs reader does not load the editor runtime @smoke', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const title = `快速加载 ${Date.now()}`;
  const contentText = '静态阅读模式不应等待编辑器。';
  const created = await page.context().request.post('/api/documents', {
    data: { title, folderId: null },
  });
  expect(created.ok()).toBe(true);
  const document = (await created.json()) as { id: string; version: number };
  const updated = await page.context().request.patch(`/api/documents/${document.id}`, {
    data: {
      version: document.version,
      title,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: contentText }] }],
      },
      contentHtml: `<p>${contentText}</p>`,
      contentText,
    },
  });
  expect(updated.ok()).toBe(true);

  const editorChunkRequests: string[] = [];
  page.on('request', (request) => {
    if (/\/document-editor(?:-vendor)?\.[a-z0-9]+\.mjs/.test(request.url())) {
      editorChunkRequests.push(request.url());
    }
  });

  await page.goto(`/docs/${document.id}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.getByRole('document', { name: '文档正文' })).toContainText(contentText);
  await expect(page.getByRole('textbox', { name: '文档正文' })).toHaveCount(0);
  expect(editorChunkRequests).toHaveLength(0);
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
