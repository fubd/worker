import { expect, test, type Browser } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

const INVALID_ID = 'not-a-public-id';

async function createIsolatedPage(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await isolateClient(page);
  return { context, page };
}

test('document APIs require authentication before parsing input @smoke', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await createIsolatedPage(browser, baseURL);
  try {
    const [workspace, create, share, attachment] = await Promise.all([
      page.context().request.get('/api/workspace'),
      page.context().request.post('/api/documents', { data: { title: '未登录文档' } }),
      page.context().request.patch(`/api/documents/${'a'.repeat(24)}/share`, {
        data: { shared: true },
      }),
      page.context().request.get(`/api/documents/${'a'.repeat(24)}/attachments`),
    ]);

    expect(workspace.status()).toBe(401);
    expect(create.status()).toBe(401);
    expect(share.status()).toBe(401);
    expect(attachment.status()).toBe(401);
  } finally {
    await context.close();
  }
});

test('document and share IDs reject malformed values', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const [document, share, versions, restore] = await Promise.all([
    page.context().request.get(`/api/documents/${INVALID_ID}`),
    page.context().request.get(`/api/shares/${INVALID_ID}`),
    page.context().request.get(`/api/documents/${INVALID_ID}/versions`),
    page.context().request.post(`/api/documents/${INVALID_ID}/versions/1/restore`, {
      data: { expectedVersion: 1 },
    }),
  ]);

  expect(document.status()).toBe(400);
  expect(share.status()).toBe(400);
  expect(versions.status()).toBe(400);
  expect(restore.status()).toBe(400);
});

test('another user cannot read, update, delete or inspect a document', async ({
  browser,
  baseURL,
}) => {
  const owner = await createIsolatedPage(browser, baseURL);
  const stranger = await createIsolatedPage(browser, baseURL);
  try {
    await registerByApi(owner.page);
    await registerByApi(stranger.page);

    const created = await owner.page.context().request.post('/api/documents', {
      data: { title: '隔离验证文档', folderId: null },
    });
    expect(created.status()).toBe(201);
    const document = (await created.json()) as { id: string; version: number };

    const [read, update, remove, share, versions] = await Promise.all([
      stranger.page.context().request.get(`/api/documents/${document.id}`),
      stranger.page.context().request.patch(`/api/documents/${document.id}`, {
        data: { version: document.version, title: '越权修改' },
      }),
      stranger.page.context().request.delete(`/api/documents/${document.id}`),
      stranger.page.context().request.patch(`/api/documents/${document.id}/share`, {
        data: { shared: true },
      }),
      stranger.page.context().request.get(`/api/documents/${document.id}/versions`),
    ]);

    for (const response of [read, update, remove, share, versions]) {
      expect(response.status()).toBe(404);
    }

    const ownerRead = await owner.page.context().request.get(`/api/documents/${document.id}`);
    expect(ownerRead.status()).toBe(200);
    expect((await ownerRead.json()) as { title: string }).toMatchObject({
      title: '隔离验证文档',
    });
  } finally {
    await owner.context.close();
    await stranger.context.close();
  }
});

test('write APIs reject invalid mutation payloads', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const created = await page.context().request.post('/api/documents', {
    data: { title: '参数验证文档', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string; version: number };

  const [share, update, restore] = await Promise.all([
    page.context().request.patch(`/api/documents/${document.id}/share`, {
      data: { shared: 'yes' },
    }),
    page.context().request.patch(`/api/documents/${document.id}`, {
      data: { version: 0, title: '非法版本' },
    }),
    page.context().request.post(`/api/documents/${document.id}/versions/1/restore`, {
      data: { expectedVersion: 0 },
    }),
  ]);

  expect(share.status()).toBe(400);
  expect(update.status()).toBe(400);
  expect(restore.status()).toBe(400);
});
