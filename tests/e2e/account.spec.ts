import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi, uniqueUsername } from './workspace-helpers';

test('opens the account center, updates the display name, and persists it', async ({ page }) => {
  await isolateClient(page);
  const { username } = await registerByApi(page);
  const displayName = `雨燕作者${Date.now().toString().slice(-6)}`;

  await page.goto('/docs');
  await expect(page.locator('.swan-sidebar-user')).toBeVisible();
  await expect(page.locator('.swan-sidebar-nav').getByText('回收站')).toHaveCount(0);
  await expect(page.locator('.swan-sidebar-footer-tools')).toHaveCount(0);

  await page.locator('.swan-sidebar-user').click();
  await expect(page.getByRole('link', { name: '账号设置' })).toBeVisible();
  const accountPanel = page.locator('.swan-account-panel');
  await expect(accountPanel.getByRole('link', { name: '回收站' })).toBeVisible();
  await expect(accountPanel.getByRole('link', { name: '账号设置' })).toBeVisible();
  await expect(accountPanel.getByRole('button', { name: '通知设置' })).toHaveCount(0);
  await expect(accountPanel.getByRole('button', { name: '设置登录密码' })).toHaveCount(0);
  await expect(accountPanel.getByRole('button', { name: '绑定 Google' })).toHaveCount(0);
  await expect(accountPanel.getByText('登录与安全')).toHaveCount(0);
  await expect(accountPanel.getByText('当前使用情况')).toHaveCount(0);
  await expect
    .poll(async () => {
      const settingsText = await page
        .getByRole('link', { name: '账号设置' })
        .locator('span')
        .first()
        .boundingBox();
      const signOutText = await page
        .getByRole('button', { name: '退出登录' })
        .locator('span')
        .boundingBox();
      return Math.abs((settingsText?.x ?? 0) - (signOutText?.x ?? 0));
    })
    .toBeLessThanOrEqual(1);
  await page.getByRole('link', { name: '账号设置' }).click();

  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole('heading', { name: username })).toBeVisible();
  await expect(page.getByRole('heading', { name: '登录与安全' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '通知设置' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '账号恢复' })).toBeVisible();

  await page.getByLabel('显示名称').fill(displayName);
  await page.getByRole('button', { name: '保存资料' }).click();
  await expect(page.getByText('显示名称已更新')).toBeVisible();
  await expect(page.getByRole('heading', { name: displayName })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: displayName })).toBeVisible();
  await expect(page.locator('.swan-account-usage-card').first()).toContainText('0 / 1000');
});

test('account center remains usable on mobile', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('/account');
  await expect(page.getByRole('heading', { name: '个人资料' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '登录与安全' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '通知设置' })).toBeVisible();
  await expect(page.getByRole('button', { name: '保存资料' })).toBeVisible();

  const saveButton = await page.getByRole('button', { name: '保存资料' }).boundingBox();
  expect(saveButton?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('returning from account reuses the workspace snapshot without refetching', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);

  const workspaceRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/workspace') workspaceRequests.push(url.href);
  });

  const response = await page.context().request.post('/api/documents', {
    data: { title: '账号返回缓存验证', folderId: null },
  });
  expect(response.status()).toBe(201);

  await page.goto('/docs');
  await expect(page.getByRole('heading', { name: '账号返回缓存验证' })).toBeVisible();
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  const requestsBeforeAccount = workspaceRequests.length;

  await page.locator('.swan-sidebar-user').click();
  await page.getByRole('link', { name: '账号设置' }).click();
  await expect(page.getByRole('heading', { name: '个人资料' })).toBeVisible();

  await page.goBack();
  await expect(page.getByRole('heading', { name: '账号返回缓存验证' })).toBeVisible();
  expect(workspaceRequests).toHaveLength(requestsBeforeAccount);
});

test('uploads, persists, and resets a custom avatar', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await page.goto('/account');
  await expect(page.getByRole('heading', { name: '个人资料' })).toBeVisible();

  const avatarFile = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2h2kAAAAASUVORK5CYII=',
    'base64',
  );
  await page.getByLabel('选择头像图片').setInputFiles({
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: avatarFile,
  });

  const avatarDialog = page.getByRole('dialog');
  await expect(avatarDialog.getByText('设置头像', { exact: true })).toBeVisible();
  const saveAvatar = avatarDialog.getByRole('button', { name: '保存头像' });
  await expect(saveAvatar).toBeEnabled();
  await saveAvatar.click();
  await expect(page.getByText('头像已更新')).toBeVisible();

  const avatarImage = page.locator('.swan-account-avatar img');
  await expect(avatarImage).toHaveAttribute('src', /\/api\/avatars\/[A-Za-z0-9]{24}$/);
  await expect(avatarImage).toHaveAttribute(
    'srcset',
    /size=32 32w[\s\S]*size=64 64w[\s\S]*size=128 128w[\s\S]*size=256 256w/,
  );
  await expect
    .poll(() => avatarImage.evaluate((image) => (image as HTMLImageElement).currentSrc))
    .toContain('?size=');
  const avatarUrl = await avatarImage.getAttribute('src');
  await page.reload();
  await expect(page.locator('.swan-account-avatar img')).toHaveAttribute('src', avatarUrl ?? '');

  await page.getByRole('button', { name: '恢复默认头像' }).click();
  await expect(page.getByText('已恢复默认头像')).toBeVisible();
  await expect(page.locator('.swan-account-avatar img')).toHaveCount(0);
});

test('shows the avatar initial until the image finishes loading', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const avatarFile = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2h2kAAAAASUVORK5CYII=',
    'base64',
  );
  const uploaded = await page.context().request.post('/api/account/avatar', {
    multipart: {
      file: {
        name: 'avatar.png',
        mimeType: 'image/png',
        buffer: avatarFile,
      },
    },
  });
  expect(uploaded.status()).toBe(200);
  const avatarUrl = ((await uploaded.json()) as { user: { avatarUrl: string } }).user.avatarUrl;
  const legacyVariantResponse = await page.context().request.get(`${avatarUrl}?size=32`);
  expect(legacyVariantResponse.status()).toBe(200);
  expect(legacyVariantResponse.headers()['content-type']).toBe('image/png');

  let releaseAvatar = () => {};
  const avatarGate = new Promise<void>((resolve) => {
    releaseAvatar = resolve;
  });
  await page.route(
    (url) => url.pathname === avatarUrl,
    async (route) => {
      await avatarGate;
      await route.continue();
    },
  );

  await page.goto('/docs', { waitUntil: 'domcontentloaded' });
  const avatar = page.locator('.swan-sidebar-user .ant-avatar').first();
  await expect(page.locator('.swan-sidebar-user')).toBeVisible();
  await expect(avatar.locator('.swan-user-avatar-initial')).toBeVisible();
  await expect(avatar.locator('img')).not.toHaveClass(/is-loaded/);

  releaseAvatar();
  await expect(avatar.locator('img')).toHaveClass(/is-loaded/);
  await expect(avatar.locator('img')).toHaveCSS('opacity', '1');
});
