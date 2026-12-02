import { expect, type Browser, type Page } from '@playwright/test';

export const DOCS_URL = /\/docs(?:\/[A-Za-z0-9]{24})?(?:\?|$)/;

export function uniqueUsername(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`.slice(0, 32);
}

export async function isolateClient(page: Page): Promise<void> {
  const octet = () => Math.floor(Math.random() * 250) + 1;
  await page.context().setExtraHTTPHeaders({
    'cf-connecting-ip': `10.${octet()}.${octet()}.${octet()}`,
    'x-real-ip': `10.${octet()}.${octet()}.${octet()}`,
  });
}

export async function createIsolatedPage(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await isolateClient(page);
  return { context, page };
}

export async function registerByApi(page: Page): Promise<{ username: string; password: string }> {
  const username = uniqueUsername('e2e');
  const password = 'Playwright-pass-2026';
  const response = await page.context().request.post('/api/auth/register', {
    data: { username, password },
  });
  expect(response.status()).toBe(200);
  return { username, password };
}

export async function clearSession(page: Page): Promise<void> {
  await page.context().clearCookies();
}

export async function createDocumentFromSidebar(page: Page): Promise<void> {
  await page.locator('.swan-sidebar').getByRole('button', { name: '新建', exact: true }).click();
  await page.getByRole('menuitem', { name: '新建文档' }).click();
}

export async function expectVisibleTouchTargets(page: Page, selectors: string[]): Promise<void> {
  for (const selector of selectors) {
    const elements = page.locator(selector);
    let checked = 0;
    for (const element of await elements.all()) {
      if (!(await element.isVisible())) continue;
      const box = await element.boundingBox();
      expect(box, selector).not.toBeNull();
      expect(box?.width ?? 0, `${selector} width`).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0, `${selector} height`).toBeGreaterThanOrEqual(44);
      checked += 1;
    }
    expect(checked, `${selector} visible matches`).toBeGreaterThan(0);
  }
}

export async function expectWorkspaceHydratedInPlace(page: Page): Promise<void> {
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect
    .poll(async () => page.evaluate(() => document.getElementById('root')?.childElementCount ?? -1))
    .toBe(1);
  const rootChild = page.locator('#root > *').first();
  await expect(rootChild.locator('.swan-workspace')).toHaveCount(1);
  await expect(rootChild.locator('.swan-workspace-is-loading')).toHaveCount(0);
  const box = await rootChild.boundingBox();
  expect(box, 'workspace root bounding box').not.toBeNull();
  expect(Math.abs(box?.y ?? Number.MAX_SAFE_INTEGER)).toBeLessThanOrEqual(2);
}
