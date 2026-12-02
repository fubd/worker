import { expect, test, type Page } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

async function expectBasicAccessibility(page: Page) {
  await expect(page.locator('main')).toHaveCount(1);

  const unnamedInteractive = await page.locator('a[href], button').evaluateAll((elements) =>
    elements
      .filter((element) => {
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          Number(style.opacity) > 0 &&
          box.width > 0 &&
          box.height > 0
        );
      })
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        text:
          element.getAttribute('aria-label') ??
          element.getAttribute('title') ??
          element.textContent ??
          '',
        html: element.outerHTML.slice(0, 180),
      }))
      .filter((item) => item.text.trim().length === 0),
  );
  expect(unnamedInteractive).toEqual([]);

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  ).toBe(true);
}

test('public pages expose one main region and named controls @smoke', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /让文字/ })).toBeVisible();
  await expectBasicAccessibility(page);

  await page.goto('/login');
  await expect(page.getByRole('heading', { name: '回到你的文字' })).toBeVisible();
  await expectBasicAccessibility(page);

  await page.goto(`/share/${'a'.repeat(24)}`);
  await expect(page.getByRole('heading', { name: '这篇分享已经结束' })).toBeVisible();
  await expectBasicAccessibility(page);
});

test('authenticated product pages expose named controls without horizontal overflow', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);

  const created = await page.context().request.post('/api/documents', {
    data: { title: '可访问性验收文档', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string };

  await page.goto(`/docs/${document.id}`);
  await expect(page.getByRole('heading', { name: '可访问性验收文档' })).toBeVisible();
  await expectBasicAccessibility(page);

  await page.goto('/account');
  await expect(page.getByRole('heading', { name: '个人资料' })).toBeVisible();
  await expectBasicAccessibility(page);

  await page.goto('/trash');
  await expect(page.getByRole('heading', { name: '回收站' })).toBeVisible();
  await expectBasicAccessibility(page);
});
