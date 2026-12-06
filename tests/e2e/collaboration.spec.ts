import { expect, test } from '@playwright/test';

import { createIsolatedPage, isolateClient, registerByApi } from './workspace-helpers';

test('two editors receive live document updates and presence', async ({
  browser,
  baseURL,
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const created = await page.context().request.post('/api/documents', {
    data: { title: '实时协作测试', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string };

  const collaborator = await createIsolatedPage(browser, baseURL);
  try {
    const member = await registerByApi(collaborator.page);
    const invited = await page.context().request.post(`/api/documents/${document.id}/members`, {
      data: { username: member.username, role: 'editor' },
    });
    expect(invited.status()).toBe(201);

    await Promise.all([
      page.goto(`/docs/${document.id}`),
      collaborator.page.goto(`/docs/${document.id}`),
    ]);
    await Promise.all([
      page.getByRole('button', { name: '编辑', exact: true }).click(),
      collaborator.page.getByRole('button', { name: '编辑', exact: true }).click(),
    ]);

    await expect(page.getByText('实时协作 · 2 人在线')).toBeVisible();
    await expect(collaborator.page.getByText('实时协作 · 2 人在线')).toBeVisible();
    await expect
      .poll(async () => {
        const response = await page
          .context()
          .request.get(`/api/documents/${document.id}/collaboration-diagnostics`);
        if (!response.ok()) return 0;
        const diagnostics = (await response.json()) as {
          summary: { connectionOpens: number; ticketIssued: number };
        };
        return Math.min(diagnostics.summary.connectionOpens, diagnostics.summary.ticketIssued);
      })
      .toBeGreaterThanOrEqual(2);
    const collaboratorDiagnostics = await collaborator.page
      .context()
      .request.get(`/api/documents/${document.id}/collaboration-diagnostics`);
    expect([403, 404]).toContain(collaboratorDiagnostics.status());

    const ownerEditor = page.getByRole('textbox', { name: '文档正文' });
    const collaboratorEditor = collaborator.page.getByRole('textbox', { name: '文档正文' });
    await ownerEditor.click();
    await page.keyboard.type('来自所有者的实时内容');
    await expect(collaboratorEditor).toContainText('来自所有者的实时内容');

    await collaboratorEditor.click();
    await collaborator.page.keyboard.press('End');
    await collaborator.page.keyboard.type('，协作者继续输入');
    await expect(ownerEditor).toContainText('协作者继续输入');

    await collaborator.page.context().setOffline(true);
    await ownerEditor.click();
    await page.keyboard.press('End');
    await page.keyboard.type('，离线期间继续编辑');
    await collaborator.page.context().setOffline(false);
    await expect(collaboratorEditor).toContainText('离线期间继续编辑');

    await expect
      .poll(async () => {
        const response = await page.context().request.get(`/api/documents/${document.id}`, {
          headers: { 'cache-control': 'no-cache' },
        });
        if (!response.ok()) return '';
        const record = (await response.json()) as { contentText?: string };
        return record.contentText ?? '';
      })
      .toContain('来自所有者的实时内容，协作者继续输入，离线期间继续编辑');

    const title = page.locator('.swan-doc-title-input');
    await title.fill('实时协作测试（已改名）');
    await expect
      .poll(async () => {
        const response = await page.context().request.get(`/api/documents/${document.id}`, {
          headers: { 'cache-control': 'no-cache' },
        });
        if (!response.ok()) return '';
        const record = (await response.json()) as { title?: string };
        return record.title ?? '';
      })
      .toBe('实时协作测试（已改名）');
    await expect(page.getByText('内容已在别处更新')).toHaveCount(0);

    const removed = await page
      .context()
      .request.delete(`/api/documents/${document.id}/members/${member.username}`);
    expect(removed.status()).toBe(200);
    await expect(collaborator.page.getByText('实时协作暂不可用 · 内容仍会保存')).toBeVisible();
    await expect
      .poll(async () => {
        const response = await page
          .context()
          .request.get(`/api/documents/${document.id}/collaboration-diagnostics`);
        if (!response.ok()) return 0;
        const diagnostics = (await response.json()) as {
          summary: { accessRevoked: number };
        };
        return diagnostics.summary.accessRevoked;
      })
      .toBeGreaterThanOrEqual(1);

    await page.getByRole('button', { name: '文档操作' }).click();
    await page.route(`**/api/documents/${document.id}/collaboration-diagnostics`, async (route) => {
      const response = await route.fetch();
      const diagnostics = (await response.json()) as {
        events: unknown[];
        [key: string]: unknown;
      };
      await route.fulfill({
        status: response.status(),
        contentType: 'application/json',
        body: JSON.stringify({
          ...diagnostics,
          events: Array.from({ length: 50 }, (_, index) => ({
            id: 1000 + index,
            type: index % 2 === 0 ? 'ticket_issued' : 'connection_close',
            actor: 'user',
            actorName: index % 2 === 0 ? '林舟' : '周岚',
            actorUsername: index % 2 === 0 ? 'linzhou' : 'zhoulan',
            details:
              index % 2 === 0
                ? { role: 'owner' }
                : {
                    code: 1006,
                    clean: false,
                    reason: 'WebSocket disconnected without sending Close frame.',
                  },
            createdAt: new Date(Date.now() - index * 60_000).toISOString(),
          })),
        }),
      });
    });
    await page.getByText('实时协作状态', { exact: true }).click();
    const diagnosticsDialog = page.getByRole('dialog');
    await expect(diagnosticsDialog.getByText('实时协作状态', { exact: true })).toBeVisible();
    await expect(diagnosticsDialog.getByText('开启次数', { exact: true })).toBeVisible();
    await expect(diagnosticsDialog.getByText('文档同步', { exact: true })).toBeVisible();
    await expect(diagnosticsDialog.getByText(/结束方式：网络连接中断/).first()).toBeVisible();
    await expect(diagnosticsDialog).not.toContainText('WebSocket');
    await expect(diagnosticsDialog.getByText('正文投影', { exact: true })).toHaveCount(0);
    await expect(diagnosticsDialog.getByText('票据', { exact: true })).toHaveCount(0);
    const dialogBox = await diagnosticsDialog.boundingBox();
    const viewport = page.viewportSize();
    expect(dialogBox).not.toBeNull();
    expect(viewport).not.toBeNull();
    const eventList = diagnosticsDialog.locator('.swan-diagnostics-events-list');
    await expect(eventList).toHaveCSS('overflow-y', 'auto');
    const listMetrics = await eventList.evaluate((element) => ({
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
    }));
    expect(dialogBox!.height).toBeLessThanOrEqual(viewport!.height);
    expect(listMetrics.scrollHeight).toBeGreaterThan(listMetrics.clientHeight);
  } finally {
    await collaborator.context.close();
  }
});
