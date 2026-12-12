import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

test('prefetches a document after hover intent and reuses the request on click', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);

  const documents: Array<{ id: string; title: string }> = [];
  for (const title of ['当前文档', '待打开文档']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
    documents.push((await response.json()) as { id: string; title: string });
  }

  await page.goto(`/docs/${documents[0].id}`);
  await expect(page.getByRole('heading', { name: documents[0].title })).toBeVisible();

  let documentRequests = 0;
  await page.route(new RegExp(`/api/documents/${documents[1].id}$`), async (route) => {
    documentRequests += 1;
    await route.continue();
  });

  const targetRow = page
    .locator('.swan-sidebar-root-documents .swan-sidebar-doc')
    .filter({ hasText: documents[1].title });

  const targetBox = await targetRow.boundingBox();
  expect(targetBox).not.toBeNull();
  await page.mouse.move(
    (targetBox?.x ?? 0) + (targetBox?.width ?? 0) / 2,
    (targetBox?.y ?? 0) + (targetBox?.height ?? 0) / 2,
  );
  await page.mouse.move(0, 0);
  await page.waitForTimeout(200);
  expect(documentRequests).toBe(0);

  const prefetchResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/documents/${documents[1].id}` &&
      response.request().method() === 'GET',
  );
  await targetRow.hover();
  await prefetchResponse;
  expect(documentRequests).toBe(1);

  await targetRow.click();
  await expect(page).toHaveURL(new RegExp(`/docs/${documents[1].id}$`));
  await expect(page.getByRole('heading', { name: documents[1].title })).toBeVisible();
  expect(documentRequests).toBe(1);
});
