import { expect, test } from '@playwright/test';

import { createIsolatedPage, isolateClient, registerByApi } from './workspace-helpers';

function documentContent(text: string) {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

test('shows REST content and preserves scroll while collaboration connects', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const initial = await page.context().request.post('/api/documents', {
    data: { title: '已有文档', folderId: null },
  });
  expect(initial.status()).toBe(201);

  const created = await page.context().request.post('/api/documents', {
    data: { title: '协作连接前的预览', folderId: null },
  });
  expect(created.status()).toBe(201);
  const document = (await created.json()) as { id: string; version: number };
  const paragraphs = Array.from({ length: 80 }, (_, index) => `第 ${index + 1} 段预览内容`);
  const contentText = paragraphs.join('\n');
  const content = {
    type: 'doc',
    content: paragraphs.map((text) => ({
      type: 'paragraph',
      content: [{ type: 'text', text }],
    })),
  };
  const updated = await page.context().request.patch(`/api/documents/${document.id}`, {
    data: {
      version: document.version,
      title: '协作连接前的预览',
      content,
      contentHtml: paragraphs.map((text) => `<p>${text}</p>`).join(''),
      contentText,
    },
  });
  expect(updated.status()).toBe(200);

  // 协作用第二篇文档，另行确认它也是默认打开的最新文档。
  await page.goto('/docs');
  await expect(page).toHaveURL(new RegExp(`/docs/${document.id}$`));
  await expect(page.getByRole('heading', { name: '协作连接前的预览', exact: true })).toBeVisible();
  await expect(page.getByText('第 1 段预览内容', { exact: true })).toBeVisible();
  const canvas = page.locator('.swan-editor-canvas');
  // 单人不建 WebSocket，先确定走按需启用路径；要测试的连接由管理员/编辑者在另一页实际加入。
  await expect(canvas).toHaveAttribute('data-collaboration-state', 'disabled');
  const editorChunkRequests: string[] = [];
  page.on('request', (request) => {
    if (/\/document-editor(?:-vendor)?\.[a-z0-9]+\.mjs/.test(request.url())) {
      editorChunkRequests.push(request.url());
    }
  });

  let releaseTicket: (() => void) | undefined;
  const ticketHeld = new Promise<void>((resolve) => {
    releaseTicket = resolve;
  });
  let ticketStarted: (() => void) | undefined;
  const ticketRequested = new Promise<void>((resolve) => {
    ticketStarted = resolve;
  });
  await page.route(`**/api/documents/${document.id}/collaboration-ticket`, async (route) => {
    ticketStarted?.();
    await ticketHeld;
    await route.continue();
  });

  await page.getByRole('button', { name: '分享与权限' }).click();
  const membersDialog = page.getByRole('dialog');
  const member = await registerByApi(page);
  await membersDialog.getByPlaceholder('输入账号名').fill(member.username);
  await membersDialog.getByRole('button', { name: '查找', exact: true }).click();
  await expect(membersDialog.getByText(`@${member.username}`, { exact: true })).toBeVisible();
  await membersDialog.getByRole('combobox').click();
  await page.getByRole('option', { name: '可编辑' }).click();
  await membersDialog.getByRole('button', { name: '添加', exact: true }).click();
  await expect(membersDialog.getByText(`@${member.username}`, { exact: true })).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(membersDialog).toHaveCount(0);
  await ticketRequested;

  await expect(page.getByRole('heading', { name: '协作连接前的预览', exact: true })).toBeVisible();
  await expect(page.getByText('第 1 段预览内容', { exact: true })).toBeVisible();
  await expect(page.getByText('正在开启实时协作', { exact: true })).toBeVisible();
  await expect(page.locator('.swan-editor-canvas')).toHaveAttribute(
    'data-collaboration-state',
    'connecting',
  );
  const reader = page.getByRole('document', { name: '文档正文' });
  await expect(reader).toContainText('第 1 段预览内容');
  await expect(page.getByRole('textbox', { name: '文档正文' })).toHaveCount(0);
  expect(editorChunkRequests).toHaveLength(0);
  const editButton = page.getByRole('button', { name: '编辑', exact: true });
  await expect(editButton).toBeEnabled();
  await editButton.click();
  await expect(page.getByRole('button', { name: '正在准备…', exact: true })).toBeDisabled();
  expect(editorChunkRequests).toHaveLength(0);

  const scrollTop = await canvas.evaluate((element) => {
    element.scrollTop = 600;
    return element.scrollTop;
  });
  expect(scrollTop).toBeGreaterThan(300);
  await page.waitForTimeout(50);

  releaseTicket?.();
  await expect(canvas).toHaveAttribute('data-collaboration-state', 'active');
  await expect.poll(() => editorChunkRequests.length).toBeGreaterThan(0);
  const editor = page.getByRole('textbox', { name: '文档正文' });
  await expect(editor).toBeVisible();
  await expect(editor).toHaveAttribute('aria-readonly', 'false');
  await expect
    .poll(() =>
      canvas.evaluate(
        (element, expectedScrollTop) => Math.abs(element.scrollTop - expectedScrollTop),
        scrollTop,
      ),
    )
    .toBeLessThanOrEqual(2);

  await expect(page.getByRole('button', { name: '完成', exact: true })).toBeVisible();
  await expect(editor).toContainText('第 1 段预览内容');

  const timing = await page.evaluate((documentId) => {
    const entries = performance
      .getEntriesByType('mark')
      .filter(
        (entry) =>
          (entry as PerformanceMark).detail &&
          (entry as PerformanceMark).detail.documentId === documentId,
      );
    return {
      prepare: entries.find((entry) => entry.name === 'swan:collaboration.prepare.start')
        ?.startTime,
      documentApi: entries.find((entry) => entry.name === 'swan:workspace.document-api.end')
        ?.startTime,
      reader: entries.find((entry) => entry.name === 'swan:document.reader-ready')?.startTime,
      collaborative: entries.find((entry) => entry.name === 'swan:editor.collaborative-ready')
        ?.startTime,
    };
  }, document.id);
  expect(typeof timing.prepare).toBe('number');
  expect(typeof timing.documentApi).toBe('number');
  expect(typeof timing.reader).toBe('number');
  expect(typeof timing.collaborative).toBe('number');
  expect(timing.prepare!).toBeLessThan(timing.documentApi!);
  expect(timing.reader!).toBeLessThan(timing.collaborative!);
});

test('keeps the newest document selected when an older request finishes late', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const initial = await page.context().request.post('/api/documents', {
    data: { title: '初始文档', folderId: null },
  });
  expect(initial.status()).toBe(201);
  const first = await page.context().request.post('/api/documents', {
    data: { title: '迟到的文档', folderId: null },
  });
  expect(first.status()).toBe(201);
  const firstDocument = (await first.json()) as {
    id: string;
    version: number;
    title: string;
  };
  const firstContent = '这篇旧文档的响应不应覆盖当前页面。';
  const firstUpdate = await page.context().request.patch(`/api/documents/${firstDocument.id}`, {
    data: {
      version: firstDocument.version,
      title: firstDocument.title,
      content: documentContent(firstContent),
      contentHtml: `<p>${firstContent}</p>`,
      contentText: firstContent,
    },
  });
  expect(firstUpdate.status()).toBe(200);
  const firstRecord = (await firstUpdate.json()) as Record<string, unknown>;

  const second = await page.context().request.post('/api/documents', {
    data: { title: '最新文档', folderId: null },
  });
  expect(second.status()).toBe(201);
  const secondDocument = (await second.json()) as { id: string };

  await page.goto('/docs');
  await expect(page).toHaveURL(new RegExp(`/docs/${secondDocument.id}$`));
  await expect(page.getByRole('heading', { name: '最新文档', exact: true })).toBeVisible();

  let releaseFirst: (() => void) | undefined;
  const firstHeld = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  let markFirstStarted: (() => void) | undefined;
  const firstStarted = new Promise<void>((resolve) => {
    markFirstStarted = resolve;
  });
  await page.route(`**/api/documents/${firstDocument.id}`, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue();
      return;
    }
    markFirstStarted?.();
    await firstHeld;
    try {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(firstRecord),
      });
    } catch {
      // 浏览器已经取消旧请求时，迟到的响应会被丢弃。
    }
  });

  await page
    .locator('.swan-sidebar-doc-item')
    .filter({ hasText: '迟到的文档' })
    .locator('.swan-sidebar-doc')
    .click();
  await firstStarted;
  await page
    .locator('.swan-sidebar-doc-item')
    .filter({ hasText: '最新文档' })
    .locator('.swan-sidebar-doc')
    .click();

  await expect(page).toHaveURL(new RegExp(`/docs/${secondDocument.id}$`));
  await expect(page.getByRole('heading', { name: '最新文档', exact: true })).toBeVisible();
  releaseFirst?.();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(new RegExp(`/docs/${secondDocument.id}$`));
  await expect(page.getByRole('heading', { name: '最新文档', exact: true })).toBeVisible();
  await expect(
    page.locator('.swan-editor-page').getByText(firstContent, { exact: true }),
  ).toHaveCount(0);
});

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
    // 默认仅按需连接；先确认邀请已显示在页面上，再触发成员变化重新查询在线状态。
    await Promise.all([
      page.getByRole('button', { name: '分享与权限' }).click(),
      collaborator.page.getByRole('button', { name: '分享与权限' }).click(),
    ]);
    const closeMembers = async () => {
      await Promise.all([
        page.keyboard.press('Escape'),
        collaborator.page.keyboard.press('Escape'),
      ]);
      await Promise.all([
        expect(page.getByRole('dialog')).toHaveCount(0),
        expect(collaborator.page.getByRole('dialog')).toHaveCount(0),
      ]);
    };
    await Promise.all([
      expect(page.getByRole('dialog')).toContainText(member.username),
      expect(collaborator.page.getByRole('dialog')).toContainText('e2e_'),
    ]);
    await closeMembers();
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
