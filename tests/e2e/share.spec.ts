import { expect, test } from '@playwright/test';

import { createIsolatedPage, isolateClient, registerByApi } from './workspace-helpers';

const content = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: '匿名访客可以看到这段文字。' }] }],
};

test('sharing exposes a read-only page and revocation invalidates it', async ({
  browser,
  baseURL,
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);

  const created = await page.context().request.post('/api/documents', {
    data: { title: '公开分享验收', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string; version: number };

  const updated = await page.context().request.patch(`/api/documents/${document.id}`, {
    data: {
      version: document.version,
      title: '公开分享验收',
      content,
      contentHtml: '<p>匿名访客可以看到这段文字。</p>',
      contentText: '匿名访客可以看到这段文字。',
    },
  });
  expect(updated.status()).toBe(200);

  const shared = await page.context().request.patch(`/api/documents/${document.id}/share`, {
    data: { shared: true },
  });
  expect(shared.status()).toBe(200);
  const shareId = ((await shared.json()) as { shareId: string }).shareId;
  expect(shareId).toMatch(/^[A-Za-z0-9]{24}$/);

  const anonymous = await createIsolatedPage(browser, baseURL);
  try {
    const publicResponse = await anonymous.page.context().request.get(`/api/shares/${shareId}`);
    expect(publicResponse.status()).toBe(200);
    expect((await publicResponse.json()) as { title: string }).toMatchObject({
      title: '公开分享验收',
    });

    await anonymous.page.goto(`/share/${shareId}`);
    await expect(anonymous.page.getByRole('heading', { name: '公开分享验收' })).toBeVisible();
    await expect(anonymous.page.getByText('匿名访客可以看到这段文字。')).toBeVisible();

    const revoked = await page.context().request.patch(`/api/documents/${document.id}/share`, {
      data: { shared: false },
    });
    expect(revoked.status()).toBe(200);

    await anonymous.page.reload();
    await expect(anonymous.page.getByRole('heading', { name: '这篇分享已经结束' })).toBeVisible();
    const expired = await anonymous.page.context().request.get(`/api/shares/${shareId}`);
    expect(expired.status()).toBe(404);
  } finally {
    await anonymous.context.close();
  }
});
