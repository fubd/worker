import { expect, test } from '@playwright/test';

import {
  DOCS_URL,
  uniqueUsername,
  isolateClient,
  registerByApi,
  clearSession,
  createDocumentFromSidebar,
  expectWorkspaceHydratedInPlace,
} from './workspace-helpers';

test('registers, edits, saves, and reloads @smoke', async ({ page }) => {
  const username = uniqueUsername('ui');
  const password = 'Playwright-pass-2026';

  await isolateClient(page);
  await clearSession(page);
  await page.goto('/login');
  await expect(
    page.getByText('未绑定 Google 或 GitHub 且忘记密码时，可能无法恢复登录。'),
  ).toBeVisible();
  await page.getByRole('button', { name: '创建账号' }).click();
  await page.getByLabel('账号名').fill(username);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByLabel('确认密码').fill(password);
  await page.getByRole('button', { name: '创建并进入' }).click();

  await expect(page).toHaveURL(DOCS_URL);
  await createDocumentFromSidebar(page);
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}/);

  await expect(page.getByRole('button', { name: '完成', exact: true })).toBeVisible();
  const titleInput = page.getByRole('textbox', { name: '无标题文档' });
  await expect(titleInput).toBeFocused();
  await expect
    .poll(() => titleInput.evaluate((element) => getComputedStyle(element).outlineStyle))
    .toBe('none');
  await titleInput.fill('M5 自动化验收');
  await page.getByRole('textbox', { name: '文档正文' }).fill('自动保存与刷新恢复正常。');
  await expect(page.getByText('已保存')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: '完成', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '无标题文档' })).toHaveValue('M5 自动化验收');
  await expect(page.getByRole('textbox', { name: '文档正文' })).toContainText(
    '自动保存与刷新恢复正常。',
  );
  const bookmarkedUrl = page.url();
  await page.goto('/docs');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  await page.goto(bookmarkedUrl);
  await expect(page.getByRole('textbox', { name: '无标题文档' })).toHaveValue('M5 自动化验收');
  await expect(
    page.locator('.swan-sidebar-root-documents').getByText('M5 自动化验收'),
  ).toBeVisible();
  await expect(page.getByText('未归档')).toHaveCount(0);
});

test('home and direct document links keep the active login', async ({ page }) => {
  await isolateClient(page);
  await clearSession(page);
  await page.goto('/login');
  await page.getByRole('button', { name: '创建账号', exact: true }).click();
  const username = uniqueUsername('session');
  await page.getByLabel('账号名').fill(username);
  await page.getByLabel('密码', { exact: true }).fill('Playwright-pass-2026');
  await page.getByLabel('确认密码').fill('Playwright-pass-2026');
  await page.getByRole('button', { name: '创建并进入' }).click();
  await expect(page).toHaveURL(DOCS_URL);
  // 这条用例验证的是登录态；从侧栏新建会以编辑态打开并记进 sessionStorage，刷新后就没有标题元素
  const created = await page.context().request.post('/api/documents', {
    data: { title: '无标题文档', folderId: null },
  });
  expect(created.status()).toBe(201);
  const documentUrl = `/docs/${((await created.json()) as { id: string }).id}`;

  await page.goto('/');
  await expect(page.locator('.swan-public-login')).toHaveText('进入文档');
  await page.locator('.swan-home-actions').getByRole('link', { name: '进入文档' }).click();
  await expect(page).toHaveURL(DOCS_URL);
  await expect(page.getByRole('button', { name: '新建', exact: true })).toBeVisible();
  await expectWorkspaceHydratedInPlace(page);

  await page.goto(documentUrl);
  await expect(page.getByRole('heading', { name: '无标题文档' })).toBeVisible();
  await expectWorkspaceHydratedInPlace(page);
});

test('static docs shell hydrates as the only top-level workspace', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const created = await page.context().request.post('/api/documents', {
    data: { title: '水合验证文档', folderId: null },
  });
  expect(created.status()).toBe(201);

  let workspaceRequests = 0;
  let sessionRequests = 0;
  let activeDocumentRequests = 0;
  let unreadCountRequests = 0;
  page.on('request', (request) => {
    if (request.method() !== 'GET') return;
    const pathname = new URL(request.url()).pathname;
    if (pathname === '/api/workspace') workspaceRequests += 1;
    if (pathname === '/api/auth/me') sessionRequests += 1;
    if (pathname === '/api/notifications/unread-count') unreadCountRequests += 1;
    if (/^\/api\/documents\/[A-Za-z0-9]{24}$/.test(pathname)) activeDocumentRequests += 1;
  });

  await page.goto('/docs');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  await expect(page.getByRole('button', { name: '新建', exact: true })).toBeVisible();
  await expectWorkspaceHydratedInPlace(page);
  expect(workspaceRequests).toBe(1);
  expect(sessionRequests).toBe(0);
  expect(activeDocumentRequests).toBe(0);
  await expect.poll(() => unreadCountRequests).toBe(1);

  workspaceRequests = 0;
  sessionRequests = 0;
  activeDocumentRequests = 0;
  unreadCountRequests = 0;
  await page.reload();
  await expect(page.getByRole('button', { name: '新建', exact: true })).toBeVisible();
  await expectWorkspaceHydratedInPlace(page);
  expect(workspaceRequests).toBe(1);
  expect(sessionRequests).toBe(0);
  expect(activeDocumentRequests).toBe(0);
  await expect.poll(() => unreadCountRequests).toBe(1);
});

test('unauthenticated home resolves to its final login action', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/');
  const primary = page.locator('.swan-home-actions').getByRole('link', { name: '开始写作' });
  const nav = page.locator('.swan-public-login');
  await expect(primary).toHaveAttribute('href', '/login');
  await expect(primary).toHaveText('开始写作');
  await expect(nav).toHaveAttribute('href', '/login');
  await expect(nav).toHaveText('登录');
  await context.close();
});

test('unauthenticated docs redirects from the workspace bootstrap', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await isolateClient(page);
  await clearSession(page);

  let sessionRequests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/auth/me') sessionRequests += 1;
  });

  await page.goto('/docs');
  await expect(page).toHaveURL(/\/login$/);
  expect(sessionRequests).toBe(0);
  await context.close();
});
