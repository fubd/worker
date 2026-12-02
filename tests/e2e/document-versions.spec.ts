import { expect, test } from '@playwright/test';

import { createIsolatedPage, isolateClient, registerByApi } from './workspace-helpers';

function documentContent(text: string) {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

test('version checkpoints restore content and reject stale restores', async ({
  browser,
  baseURL,
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);

  const created = await page.context().request.post('/api/documents', {
    data: { title: '版本初始标题', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string; version: number };

  const checkpointText = '这是需要保留的检查点内容。';
  const firstUpdate = await page.context().request.patch(`/api/documents/${document.id}`, {
    data: {
      version: document.version,
      title: '版本检查点',
      content: documentContent(checkpointText),
      contentHtml: `<p>${checkpointText}</p>`,
      contentText: checkpointText,
    },
  });
  expect(firstUpdate.status()).toBe(200);
  const checkpointDocument = (await firstUpdate.json()) as { version: number };

  const checkpoint = await page.context().request.post(`/api/documents/${document.id}/versions`);
  expect(checkpoint.status()).toBe(201);
  expect((await checkpoint.json()) as { version: number }).toEqual({
    version: checkpointDocument.version,
  });

  const newerText = '这是检查点之后的较新内容。';
  const secondUpdate = await page.context().request.patch(`/api/documents/${document.id}`, {
    data: {
      version: checkpointDocument.version,
      title: '较新版本',
      content: documentContent(newerText),
      contentHtml: `<p>${newerText}</p>`,
      contentText: newerText,
    },
  });
  expect(secondUpdate.status()).toBe(200);
  const latest = (await secondUpdate.json()) as { version: number };

  const versions = await page.context().request.get(`/api/documents/${document.id}/versions`);
  expect(versions.status()).toBe(200);
  expect(
    ((await versions.json()) as { items: Array<{ version: number }> }).items.map(
      (item) => item.version,
    ),
  ).toContain(checkpointDocument.version);

  const restored = await page
    .context()
    .request.post(`/api/documents/${document.id}/versions/${checkpointDocument.version}/restore`, {
      data: { expectedVersion: latest.version },
    });
  expect(restored.status()).toBe(200);
  const restoredDocument = (await restored.json()) as {
    version: number;
    title: string;
    contentText: string;
  };
  expect(restoredDocument).toMatchObject({
    title: '版本检查点',
    contentText: checkpointText,
  });
  expect(restoredDocument.version).toBeGreaterThan(latest.version);

  const staleRestore = await page
    .context()
    .request.post(`/api/documents/${document.id}/versions/${checkpointDocument.version}/restore`, {
      data: { expectedVersion: latest.version },
    });
  expect(staleRestore.status()).toBe(409);
  expect((await staleRestore.json()) as { currentVersion: number }).toMatchObject({
    currentVersion: restoredDocument.version,
  });

  const stranger = await createIsolatedPage(browser, baseURL);
  try {
    await registerByApi(stranger.page);
    const forbidden = await stranger.page
      .context()
      .request.get(`/api/documents/${document.id}/versions`);
    expect(forbidden.status()).toBe(404);
  } finally {
    await stranger.context.close();
  }
});
