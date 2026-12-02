import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

test('paginates documents and isolates ownership', async ({ browser }) => {
  const healthContext = await browser.newContext();
  const healthResponse = await healthContext.request.get('/api/health/db');
  expect(healthResponse.status()).toBe(200);
  expect(await healthResponse.json()).toEqual({ ok: true });
  expect(healthResponse.headers()['server-timing']).toContain('db;');
  await healthContext.close();

  const firstContext = await browser.newContext();
  const firstPage = await firstContext.newPage();
  await isolateClient(firstPage);
  await registerByApi(firstPage);
  const documentCount = 30;
  const createdIds = new Array<string>(documentCount);

  // 分批并发造数：覆盖首屏 24 篇和下一页即可，不需要创建完整上限
  for (let start = 0; start < documentCount; start += 10) {
    await Promise.all(
      Array.from({ length: Math.min(10, documentCount - start) }, async (_, offset) => {
        const index = start + offset;
        const response = await firstContext.request.post('/api/documents', {
          data: { title: `分页文档 ${index + 1}`, folderId: null },
        });
        expect(response.status()).toBe(201);
        createdIds[index] = ((await response.json()) as { id: string }).id;
      }),
    );
  }

  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const suffix: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
    const response = await firstContext.request.get(`/api/documents?limit=10${suffix}`);
    expect(response.status()).toBe(200);
    const body = (await response.json()) as {
      items: Array<{ id: string }>;
      nextCursor: string | null;
    };
    seen.push(...body.items.map((item) => item.id));
    cursor = body.nextCursor;
  } while (cursor);

  expect(new Set(seen).size).toBe(createdIds.length);
  expect(seen.sort()).toEqual([...createdIds].sort());

  await firstPage.goto('/docs');
  await expect(firstPage.locator('.swan-sidebar-doc-item')).toHaveCount(24);
  await firstPage.getByRole('button', { name: '载入更多文档' }).click();
  await expect(firstPage.locator('.swan-sidebar-doc-item')).toHaveCount(documentCount);

  const secondContext = await browser.newContext();
  const secondPage = await secondContext.newPage();
  await isolateClient(secondPage);
  await registerByApi(secondPage);
  const isolated = await secondContext.request.get(`/api/documents/${createdIds[0]}`);
  expect(isolated.status()).toBe(404);

  await firstContext.close();
  await secondContext.close();
});

test('enforces document creation limits for a single account', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await isolateClient(page);
  await registerByApi(page);

  for (let index = 0; index < 60; index += 1) {
    const response = await context.request.post('/api/documents', {
      data: { title: `限流文档 ${index + 1}`, folderId: null },
    });
    expect(response.status()).toBe(201);
  }

  // Cloudflare 边缘限流计数在多个节点间是最终一致的，达到阈值后可能短暂
  // 放行少量请求。这里验证限流会在合理窗口内生效，而不是要求第 61 次必中。
  let rateLimitedStatus = 0;
  for (let index = 0; index < 10; index += 1) {
    const response = await context.request.post('/api/documents', {
      data: { title: `超过创建频率 ${index + 1}`, folderId: null },
    });
    rateLimitedStatus = response.status();
    if (rateLimitedStatus === 429) break;
    expect(rateLimitedStatus).toBe(201);
  }
  expect(rateLimitedStatus).toBe(429);
  await context.close();
});
