import { expect, test } from '@playwright/test';

import { DOCS_URL, clearSession, isolateClient, registerByApi } from './workspace-helpers';

test('password login surfaces bad credentials and accepts the correct password @smoke', async ({
  page,
}) => {
  await isolateClient(page);
  const { username, password } = await registerByApi(page);
  await clearSession(page);

  await page.goto('/login');
  await page.getByLabel('账号名或邮箱').fill(username);
  await page.getByLabel('密码', { exact: true }).fill('definitely-wrong-password');
  await page.getByRole('button', { name: '进入雨燕' }).click();
  await expect(page.getByText('账号名、邮箱或密码错误')).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '进入雨燕' }).click();
  await expect(page).toHaveURL(DOCS_URL);
});

test('repeated password failures return a rate limit response', async ({ page }) => {
  await isolateClient(page);
  const { username } = await registerByApi(page);
  await clearSession(page);

  const statuses: number[] = [];
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await page.context().request.post('/api/auth/password/login', {
      data: { identifier: username, password: 'wrong-password' },
    });
    statuses.push(response.status());
    if (attempt < 4) {
      expect(response.status()).toBe(401);
    } else {
      expect(response.status()).toBe(429);
      expect(Number(response.headers()['retry-after'])).toBeGreaterThan(0);
    }
  }

  expect(statuses).toEqual([401, 401, 401, 401, 429]);
});

test('resets password with a single-use recovery code', async ({ page }) => {
  await isolateClient(page);
  const { username, password } = await registerByApi(page);
  const generated = await page.context().request.post('/api/account/recovery-codes');
  expect(generated.status()).toBe(201);
  const { codes } = (await generated.json()) as { codes: string[] };
  expect(codes).toHaveLength(8);

  await clearSession(page);
  await page.goto('/login');
  await page.getByRole('button', { name: '使用恢复码重置' }).click();
  await page.getByPlaceholder('例如 yuyan_writer').fill(username);
  await page.getByPlaceholder('例如 ABCDE-FGHIJ').fill(codes[0]!);
  await page.getByPlaceholder('至少 10 个字符').fill('RecoveredPass-2026!');
  await page.getByPlaceholder('再次输入新密码').fill('RecoveredPass-2026!');
  await page.getByRole('button', { name: '重置密码并进入' }).click();
  await expect(page).toHaveURL(DOCS_URL);

  await clearSession(page);
  await page.goto('/login');
  await page.getByLabel('账号名或邮箱').fill(username);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '进入雨燕' }).click();
  await expect(page.getByText('账号名、邮箱或密码错误')).toBeVisible();

  await page.getByLabel('密码', { exact: true }).fill('RecoveredPass-2026!');
  await page.getByRole('button', { name: '进入雨燕' }).click();
  await expect(page).toHaveURL(DOCS_URL);
});
