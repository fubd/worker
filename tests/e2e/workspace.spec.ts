import { expect, test, type Page } from '@playwright/test';

const DOCS_URL = /\/docs(?:\/[A-Za-z0-9]{24})?(?:\?|$)/;

function uniqueUsername(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`.slice(0, 32);
}

async function isolateClient(page: Page): Promise<void> {
  const octet = () => Math.floor(Math.random() * 250) + 1;
  await page.context().setExtraHTTPHeaders({
    'cf-connecting-ip': `10.${octet()}.${octet()}.${octet()}`,
    'x-real-ip': `10.${octet()}.${octet()}.${octet()}`,
  });
}

async function registerByApi(page: Page): Promise<{ username: string; password: string }> {
  const username = uniqueUsername('e2e');
  const password = 'Playwright-pass-2026';
  const response = await page.context().request.post('/api/auth/register', {
    data: { username, password },
  });
  expect(response.status()).toBe(200);
  return { username, password };
}

async function clearSession(page: Page): Promise<void> {
  await page.context().clearCookies();
}

async function createDocumentFromSidebar(page: Page): Promise<void> {
  await page.getByRole('button', { name: '新建或导入' }).click();
  await page.getByRole('menuitem', { name: '新建文档' }).click();
}

async function expectVisibleTouchTargets(page: Page, selectors: string[]): Promise<void> {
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

async function expectWorkspaceHydratedInPlace(page: Page): Promise<void> {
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

test('registers through the UI, edits, saves, and reloads a document', async ({ page }) => {
  const username = uniqueUsername('ui');
  const password = 'Playwright-pass-2026';

  await isolateClient(page);
  await clearSession(page);
  await page.goto('/login');
  await expect(page.getByText('未绑定可信身份且忘记密码的账号无法自动恢复。')).toBeVisible();
  await page.getByRole('button', { name: '创建账号' }).click();
  await page.getByLabel('账号名').fill(username);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByLabel('确认密码').fill(password);
  await page.getByRole('button', { name: '创建并进入' }).click();

  await expect(page).toHaveURL(DOCS_URL);
  await createDocumentFromSidebar(page);
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}/);

  await expect(page.getByRole('button', { name: '完成', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: '无标题文档' }).fill('M5 自动化验收');
  await page.getByRole('textbox', { name: '文档正文' }).fill('自动保存与刷新恢复正常。');
  await expect(page.getByText('已保存')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: '完成', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '无标题文档' })).toHaveValue('M5 自动化验收');
  await expect(page.getByRole('textbox', { name: '文档正文' })).toContainText(
    '自动保存与刷新恢复正常。',
  );
  const bookmarkedUrl = page.url();
  await page.goto('/docs');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  await page.goto(bookmarkedUrl);
  await expect(page.getByRole('textbox', { name: '无标题文档' })).toHaveValue('M5 自动化验收');
  await expect(
    page.locator('.swan-sidebar-root-documents').getByText('M5 自动化验收'),
  ).toBeVisible();
  await expect(page.getByText('未归档')).toHaveCount(0);
});

test('home and direct document links keep the active login', async ({ page }) => {
  await isolateClient(page);
  await clearSession(page);
  await page.goto('/login');
  await page.getByRole('button', { name: '创建账号', exact: true }).click();
  const username = uniqueUsername('session');
  await page.getByLabel('账号名').fill(username);
  await page.getByLabel('密码', { exact: true }).fill('Playwright-pass-2026');
  await page.getByLabel('确认密码').fill('Playwright-pass-2026');
  await page.getByRole('button', { name: '创建并进入' }).click();
  await expect(page).toHaveURL(DOCS_URL);
  // 这条用例验证的是登录态；从侧栏新建会以编辑态打开并记进 sessionStorage，刷新后就没有标题元素
  const created = await page.context().request.post('/api/documents', {
    data: { title: '无标题文档', folderId: null },
  });
  expect(created.status()).toBe(201);
  const documentUrl = `/docs/${((await created.json()) as { id: string }).id}`;

  await page.goto('/');
  await expect(page.locator('.swan-public-login')).toHaveText('进入文档');
  await page.locator('.swan-home-actions').getByRole('link', { name: '进入文档' }).click();
  await expect(page).toHaveURL(DOCS_URL);
  await expect(page.getByRole('button', { name: '新建或导入' })).toBeVisible();
  await expectWorkspaceHydratedInPlace(page);

  await page.goto(documentUrl);
  await expect(page.getByRole('heading', { name: '无标题文档' })).toBeVisible();
  await expectWorkspaceHydratedInPlace(page);
});

test('static docs shell hydrates as the only top-level workspace', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const created = await page.context().request.post('/api/documents', {
    data: { title: '水合验证文档', folderId: null },
  });
  expect(created.status()).toBe(201);

  let workspaceRequests = 0;
  let activeDocumentRequests = 0;
  page.on('request', (request) => {
    if (request.method() !== 'GET') return;
    const pathname = new URL(request.url()).pathname;
    if (pathname === '/api/workspace') workspaceRequests += 1;
    if (/^\/api\/documents\/[A-Za-z0-9]{24}$/.test(pathname)) activeDocumentRequests += 1;
  });

  await page.goto('/docs');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  await expect(page.getByRole('button', { name: '新建或导入' })).toBeVisible();
  await expectWorkspaceHydratedInPlace(page);
  expect(workspaceRequests).toBe(1);
  expect(activeDocumentRequests).toBe(0);

  workspaceRequests = 0;
  activeDocumentRequests = 0;
  await page.reload();
  await expect(page.getByRole('button', { name: '新建或导入' })).toBeVisible();
  await expectWorkspaceHydratedInPlace(page);
  expect(workspaceRequests).toBe(1);
  expect(activeDocumentRequests).toBe(0);
});

test('unauthenticated home resolves to its final login action', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/');
  const primary = page.locator('.swan-home-actions').getByRole('link', { name: '开始写作' });
  const nav = page.locator('.swan-public-login');
  await expect(primary).toHaveAttribute('href', '/login');
  await expect(primary).toHaveText('开始写作');
  await expect(nav).toHaveAttribute('href', '/login');
  await expect(nav).toHaveText('登录');
  await context.close();
});

test('creating a group preserves the current workspace tree', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const createdDirectory = await page.context().request.post('/api/documents', {
    data: { title: '根目录文档', folderId: null },
  });
  expect(createdDirectory.status()).toBe(201);
  const folderResponse = await page.context().request.post('/api/folders', {
    data: { name: '已有分组', parentId: null },
  });
  expect(folderResponse.status()).toBe(201);
  const folderId = ((await folderResponse.json()) as { id: string }).id;
  const folderDocumentResponse = await page.context().request.post('/api/documents', {
    data: { title: '分组文档', folderId },
  });
  expect(folderDocumentResponse.status()).toBe(201);

  await page.goto('/docs');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  await expect(page.locator('.swan-sidebar-root-documents').getByText('根目录文档')).toBeVisible();
  await expect(page.locator('.swan-folder-row').filter({ hasText: '已有分组' })).toBeVisible();
  await expect(page.getByRole('button', { name: /(?:展开|收起) 分组 已有分组/ })).toBeVisible();
  if (await page.getByRole('button', { name: '收起 分组 已有分组' }).count()) {
    await page.getByRole('button', { name: '收起 分组 已有分组' }).click();
  }
  await expect(page.getByRole('button', { name: '展开 分组 已有分组' })).toBeVisible();
  await page.locator('.swan-folder-row.is-root').filter({ hasText: '已有分组' }).click();
  await expect(page.locator('.swan-sidebar-root-documents').getByText('根目录文档')).toBeVisible();
  await expect(
    page.locator('.swan-sidebar-doc-item').filter({ hasText: '分组文档' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: '收起 分组 已有分组' })).toBeVisible();
  await page.getByRole('button', { name: '收起 分组 已有分组' }).click();
  await expect(page.locator('.swan-sidebar-root-documents').getByText('分组文档')).toHaveCount(0);
  await page.locator('.swan-folder-row.is-root').filter({ hasText: '已有分组' }).click();
  await expect(
    page.locator('.swan-sidebar-doc-item').filter({ hasText: '分组文档' }),
  ).toBeVisible();
  await page.getByRole('link', { name: '全部文档' }).click();
  await expect(page).not.toHaveURL(/[?&]folder=/);

  await page.goto('/docs');
  await expect(page.locator('.swan-sidebar-root-documents').getByText('根目录文档')).toBeVisible();
  await page.getByRole('button', { name: '新建或导入' }).click();
  await page.getByRole('menuitem', { name: '新建分组' }).click();
  await page.getByLabel('新分组名称').fill('项目资料');
  const createdProjectFolder = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/folders' &&
      response.status() === 201,
  );
  await page.getByRole('button', { name: '创建分组' }).click();
  await createdProjectFolder;

  await expect(page.getByText('分组已创建')).toBeVisible();
  const projectFolder = page.locator('.swan-folder-tree-node').filter({
    has: page.locator('.swan-folder-row .swan-overflow-text', { hasText: /^项目资料$/ }),
  });
  const projectFolderButton = projectFolder.locator('.swan-folder-row');
  await expect(projectFolder.locator('.swan-overflow-text')).toHaveText('项目资料');
  await expect(page.getByLabel('新分组名称')).toHaveCount(0);
  await page.reload();
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  await expect(page.getByRole('button', { name: '收起 分组 已有分组' })).toBeVisible();
  const reloaded = projectFolder;
  await expect(reloaded.locator('.swan-overflow-text')).toHaveText('项目资料');
  expect(await projectFolderButton.evaluate((element) => element.clientWidth)).toBeGreaterThan(32);
  expect(
    await projectFolderButton.evaluate(
      (element) => getComputedStyle(element).gridTemplateColumns.split(' ').length,
    ),
  ).toBe(3);
  await expect(page.locator('.swan-sidebar-root-documents').getByText('根目录文档')).toBeVisible();
  await page.getByRole('button', { name: '收起 分组 已有分组' }).click();
  await expect(page.getByRole('button', { name: '展开 分组 已有分组' })).toBeVisible();
  await page.getByRole('button', { name: '展开 分组 已有分组' }).click();
  await expect(page.getByRole('button', { name: '收起 分组 已有分组' })).toBeVisible();
  await expect(page.locator('.swan-sidebar-root-documents').getByText('根目录文档')).toBeVisible();
  await expect(page.locator('.swan-folder-row').filter({ hasText: '项目资料' })).toBeVisible();

  await page.getByRole('button', { name: '在 已有分组 中新建' }).click();
  const createdInFolder = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/documents' &&
      response.status() === 201,
  );
  await page.getByRole('menuitem', { name: '新建文档' }).click();
  const createdInFolderResponse = await createdInFolder;
  const createdInFolderFolderId = (
    (await createdInFolderResponse.json()) as {
      folderId: string | null;
    }
  ).folderId;
  expect(createdInFolderFolderId).toBe(folderId);
  await expect(page.getByRole('textbox', { name: '文档正文' })).not.toHaveAttribute(
    'aria-readonly',
    'true',
  );
  await page.getByRole('textbox', { name: '无标题文档' }).fill('分组内新建文档');
  await expect(page.getByText('已保存')).toBeVisible();
  await page.locator('.swan-folder-row.is-root').filter({ hasText: '已有分组' }).click();
  await expect(page).not.toHaveURL(new RegExp(`folder=${folderId}`));
  await expect(page.locator('.swan-sidebar-root-documents').getByText('根目录文档')).toBeVisible();
  await expect(
    page.locator('.swan-sidebar-root-documents').getByText('分组内新建文档'),
  ).toHaveCount(0);

  await page.locator('.swan-folder-row.is-root').filter({ hasText: '已有分组' }).click();
  await expect(page.locator('.swan-sidebar-root-documents').getByText('根目录文档')).toBeVisible();
  await expect(
    page.locator('.swan-sidebar-doc-item').filter({ hasText: '分组内新建文档' }),
  ).toBeVisible();
  const folderDocuments = await page.context().request.get(`/api/documents?folderId=${folderId}`);
  expect(folderDocuments.status()).toBe(200);
  expect(
    ((await folderDocuments.json()) as { items: Array<{ title: string; folderId: string }> }).items,
  ).toContainEqual(expect.objectContaining({ title: '分组内新建文档', folderId }));

  await page.getByRole('button', { name: '分组操作 已有分组' }).click();
  const parentMenu = page.getByRole('menu').filter({ hasText: '新建分组' });
  await expect(parentMenu.getByRole('menuitem', { name: '重命名' })).toBeVisible();
  await expect(parentMenu.getByRole('menuitem', { name: '删除' })).toBeVisible();
  await parentMenu.getByRole('menuitem', { name: '新建分组' }).click();
  await page.getByLabel('新分组名称').fill('子目录');
  await page.getByRole('button', { name: '创建分组' }).click();
  await expect(page.locator('.swan-folder-row').filter({ hasText: '子目录' })).toBeVisible();

  await page.getByRole('button', { name: '分组操作 子目录' }).click();
  await page.getByRole('menuitem', { name: '重命名' }).last().click();
  await expect(page.getByRole('dialog', { name: '重命名分组' })).toBeVisible();
  await page.getByLabel('名称').fill('重命名后的目录');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(
    page.locator('.swan-folder-row').filter({ hasText: '重命名后的目录' }),
  ).toBeVisible();

  await page.getByRole('button', { name: '分组操作 重命名后的目录' }).click();
  await page.getByRole('menuitem', { name: '删除' }).last().click();
  await expect(
    page.getByRole('dialog').filter({ hasText: '删除“重命名后的目录”？' }),
  ).toBeVisible();
  await page
    .getByRole('dialog')
    .filter({ hasText: '删除“重命名后的目录”？' })
    .getByRole('button', { name: /^删\s*除$/ })
    .click();
  await expect(page.locator('.swan-folder-row').filter({ hasText: '重命名后的目录' })).toHaveCount(
    0,
  );
});

test('creates and nests documents under existing documents', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const parent = await page.context().request.post('/api/documents', {
    data: { title: '父文档', folderId: null },
  });
  expect(parent.status()).toBe(201);
  const child = await page.context().request.post('/api/documents', {
    data: {
      title: '子文档',
      folderId: null,
      parentId: ((await parent.json()) as { id: string }).id,
    },
  });
  expect(child.status()).toBe(201);

  await page.goto('/docs');
  await expect(page.locator('.swan-sidebar-root-documents').getByText('父文档')).toBeVisible();
  await expect(page.getByText('子文档')).toHaveCount(0);
  await page.getByRole('button', { name: '展开子文档' }).click();
  await expect(page.locator('.swan-document-children').getByText('子文档')).toBeVisible();
  await page.getByRole('button', { name: '收起子文档' }).click();
  await expect(page.locator('.swan-document-children')).toHaveCount(0);

  await page.getByRole('button', { name: '更多操作 父文档' }).click();
  const menu = page.getByRole('menu').filter({ hasText: '新建子文档' });
  await menu.getByRole('menuitem', { name: '新建子文档' }).click();
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}/);
  await expect(page.getByPlaceholder('无标题文档')).toBeVisible();
});

test('keeps document list order stable while browsing documents', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const titles = ['第一份文档', '第二份文档', '第三份文档'];
  const rankedTitles = [...titles].reverse();
  for (const title of rankedTitles) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
  }

  const initialList = await page.context().request.get('/api/documents?sort=edited');
  expect(initialList.status()).toBe(200);
  const initialOrder = (
    (await initialList.json()) as { items: Array<{ id: string; title: string }> }
  ).items.map((document) => document.id);
  expect(initialOrder).toHaveLength(3);

  await page.goto('/docs');
  await page.waitForTimeout(25);
  const rows = page.locator(
    '.swan-sidebar-root-documents button.swan-sidebar-doc, .swan-sidebar-doc-list button.swan-sidebar-doc',
  );
  await expect(rows).toHaveCount(3);
  const titlesInOrder = async () =>
    await rows.evaluateAll((items) => items.map((item) => item.textContent));
  const orderBefore = await titlesInOrder();
  const rowTitles = await rows.evaluateAll((items) =>
    items.map((item) => item.textContent?.match(/^(.*?)\d\d\/\d\d\s/)?.[1] ?? ''),
  );
  expect([...rowTitles].sort()).toEqual([...titles].sort());

  for (const index of [0, 2, 1]) {
    const title = rowTitles[index];
    const row = rows.filter({ hasText: title });
    await row.click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(row).toHaveClass(/is-selected/);
    await expect.poll(titlesInOrder).toEqual(orderBefore);
  }

  const editedList = await page.context().request.get('/api/documents?sort=edited');
  expect(editedList.status()).toBe(200);
  expect(
    ((await editedList.json()) as { items: Array<{ id: string }> }).items.map(
      (document) => document.id,
    ),
  ).toEqual(initialOrder);

  const recentList = await page.context().request.get('/api/documents?recent=1&sort=activity');
  expect(recentList.status()).toBe(200);
  const recentItems = (
    (await recentList.json()) as { items: Array<{ lastViewedAt: string | null }> }
  ).items;
  expect(recentItems).toHaveLength(3);
  expect(recentItems.every((document) => document.lastViewedAt !== null)).toBe(true);

  await page.getByRole('link', { name: '最近浏览' }).click();
  const recentRows = page.locator('.swan-sidebar-doc-list .swan-sidebar-doc');
  await expect(recentRows).toHaveCount(3);
  await expect(recentRows.first()).toHaveClass(/is-selected/);
});

test('keeps list order stable while editing and loads one document on switch', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  for (const title of ['第一份文档', '第二份文档', '第三份文档']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
  }

  const initialDocuments = await page.context().request.get('/api/documents?sort=edited');
  expect(initialDocuments.status()).toBe(200);
  const initialItems = (
    (await initialDocuments.json()) as {
      items: Array<{ id: string; title: string; parentId: string | null }>;
    }
  ).items;
  const initialDocument = initialItems.find((item) => item.parentId === null)!;
  const initialDocumentId = initialDocument.id;
  await page.goto(`/docs/${initialDocumentId}`);
  const rows = page.locator('.swan-sidebar-root-documents .swan-sidebar-doc');
  await expect(rows).toHaveCount(3);
  await expect(page.getByRole('textbox', { name: '文档正文' })).toBeVisible();
  await expect(page.getByRole('heading', { name: initialDocument.title })).toBeVisible();
  const order = async () =>
    rows.evaluateAll((items) =>
      items.map((item) => item.textContent?.match(/^(.*?)\d\d\/\d\d\s/)?.[1]),
    );
  await rows.filter({ hasText: initialDocument.title }).click();
  await expect(page.getByRole('heading', { name: initialDocument.title })).toBeVisible();
  const orderBefore = await order();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await page.getByRole('textbox', { name: '文档正文' }).fill('验证保存不会改变列表顺序。');
  await expect(page.getByText('已保存')).toBeVisible();
  await expect(page.getByRole('textbox', { name: '文档正文' })).toContainText(
    '验证保存不会改变列表顺序。',
  );
  await expect.poll(order).toEqual(orderBefore);
  await page.reload();
  await expect(page.getByRole('button', { name: '完成', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '文档正文' })).toContainText(
    '验证保存不会改变列表顺序。',
  );

  const documentRequests: Array<{ path: string; preview: boolean }> = [];
  const listRequests: string[] = [];
  const onRequest = (request: { method(): string; url(): string }) => {
    const url = new URL(request.url());
    if (request.method() !== 'GET') return;
    if (/^\/api\/documents\/[A-Za-z0-9]{24}$/.test(url.pathname)) {
      documentRequests.push({
        path: url.pathname,
        preview: url.searchParams.get('preview') === '1',
      });
    }
    if (url.pathname === '/api/documents' || url.pathname === '/api/folders')
      listRequests.push(url.pathname);
  };
  const secondRow = rows.filter({ hasText: '第二份文档' });
  await secondRow.click();
  await expect(page.getByRole('heading', { name: '第二份文档' })).toBeVisible();
  await expect(page.getByRole('button', { name: '编辑', exact: true })).toBeVisible();
  page.on('request', onRequest);
  const startedAt = performance.now();
  await rows.filter({ hasText: initialDocument.title }).click();
  await expect(page.getByRole('button', { name: '完成', exact: true })).toBeVisible();
  const switchDuration = performance.now() - startedAt;
  await expect(page.getByRole('textbox', { name: '文档正文' })).toContainText(
    '验证保存不会改变列表顺序。',
  );
  page.off('request', onRequest);
  expect(documentRequests).toHaveLength(1);
  expect(documentRequests[0].path).toMatch(/^\/api\/documents\/[A-Za-z0-9]{24}$/);
  expect(documentRequests.every((document) => !document.preview)).toBe(true);
  expect(listRequests).toEqual([]);
  expect(await order()).toEqual(orderBefore);
  expect(switchDuration).toBeLessThan(1500);
  console.log(`DOCUMENT_SWITCH_MS=${Math.round(switchDuration)}`);
});

test('groups document creation and batch actions into compact menus', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  for (const title of ['批量文档一', '批量文档二']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
  }

  await page.goto('/docs');
  await expect(page.getByRole('button', { name: '新建或导入' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: '新建文档' })).toHaveCount(0);
  await expect(page.getByLabel('导入文档')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '批量选择' })).toHaveCount(0);

  await page.getByRole('button', { name: '新建或导入' }).click();
  const createMenu = page.getByRole('menu');
  await expect(createMenu.getByRole('menuitem', { name: '新建文档' })).toBeVisible();
  await expect(createMenu.getByRole('menuitem', { name: '新建分组' })).toBeVisible();
  await expect(createMenu.getByRole('menuitem', { name: '导入文档' })).toBeVisible();
  await createMenu.getByRole('menuitem', { name: '批量选择' }).click();

  await page.getByRole('checkbox', { name: '选择文档 批量文档一' }).check();
  await page.getByRole('button', { name: '所选文档操作' }).click();
  const batchMenu = page.getByRole('menu').last();
  for (const name of ['移动到', '收藏', '导出', '移入回收站']) {
    await expect(batchMenu.getByRole('menuitem', { name })).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '退出批量选择' }).click();
  await expect(page.getByRole('button', { name: '新建或导入' })).toBeVisible();
});

test('moves documents between folders and document parents', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const folderResponse = await page.context().request.post('/api/folders', {
    data: { name: '移动目标', parentId: null },
  });
  expect(folderResponse.status()).toBe(201);
  const folderId = ((await folderResponse.json()) as { id: string }).id;

  const create = async (title: string) => {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as { id: string };
  };
  const parent = await create('移动父文档');
  const child = await create('移动子文档');
  const grandchild = await create('移动孙文档');

  let response = await page.context().request.patch(`/api/documents/${parent.id}/folder`, {
    data: { folderId, parentId: null },
  });
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ folderId, parentId: null });

  response = await page.context().request.patch(`/api/documents/${child.id}/folder`, {
    data: { folderId, parentId: parent.id },
  });
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ folderId, parentId: parent.id });

  response = await page.context().request.patch(`/api/documents/${grandchild.id}/folder`, {
    data: { folderId, parentId: child.id },
  });
  expect(response.status()).toBe(200);

  response = await page.context().request.patch(`/api/documents/${parent.id}/folder`, {
    data: { folderId, parentId: child.id },
  });
  expect(response.status()).toBe(409);
  response = await page.context().request.patch(`/api/documents/${parent.id}/folder`, {
    data: { folderId, parentId: parent.id },
  });
  expect(response.status()).toBe(409);

  response = await page.context().request.post('/api/documents/batch', {
    data: { ids: [parent.id], action: 'move', folderId },
  });
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ updatedCount: 1 });
  expect(
    await (await page.context().request.get(`/api/documents/${parent.id}`)).json(),
  ).toMatchObject({ folderId, parentId: null });
  expect(
    await (await page.context().request.get(`/api/documents/${child.id}`)).json(),
  ).toMatchObject({ folderId, parentId: parent.id });
  response = await page.context().request.post('/api/documents/batch', {
    data: { ids: [parent.id, child.id], action: 'move', folderId },
  });
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ updatedCount: 2 });
  expect(
    await (await page.context().request.get(`/api/documents/${parent.id}`)).json(),
  ).toMatchObject({ folderId, parentId: null });
  expect(
    await (await page.context().request.get(`/api/documents/${child.id}`)).json(),
  ).toMatchObject({ folderId, parentId: null });

  await page.goto('/docs');
  await expect(page.locator('.swan-sidebar-root-documents').getByText('移动子文档')).toHaveCount(0);
  await expect(page.locator('.swan-folder-row').filter({ hasText: '移动目标' })).toBeVisible();
  await page.getByRole('button', { name: '分组操作 移动目标' }).click();
  const renameItem = page.getByRole('menuitem', { name: '重命名' });
  await renameItem.click();
  await expect(page.getByRole('dialog', { name: '重命名分组' })).toBeVisible();
});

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
  const createdIds: string[] = [];

  for (let index = 0; index < 60; index += 1) {
    const response = await firstContext.request.post('/api/documents', {
      data: { title: `分页文档 ${index + 1}`, folderId: null },
    });
    expect(response.status()).toBe(201);
    createdIds.push(((await response.json()) as { id: string }).id);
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
  await expect(firstPage.locator('.swan-sidebar-doc-item')).toHaveCount(50);
  await firstPage.getByRole('button', { name: '载入更多文档' }).click();
  await expect(firstPage.locator('.swan-sidebar-doc-item')).toHaveCount(60);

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

  const rateLimited = await context.request.post('/api/documents', {
    data: { title: '超过创建频率', folderId: null },
  });
  expect(rateLimited.status()).toBe(429);
  await context.close();
});

test('mobile workspace keeps the topbar readable and primary targets at least 44px', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  await page.goto('/docs');
  await createDocumentFromSidebar(page);
  await page.getByPlaceholder('无标题文档').fill('移动端走查');
  await page.getByRole('textbox', { name: '文档正文' }).fill('移动端正文');
  await expect(page.getByText('已保存')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: /打开位置菜单/ })).toBeVisible();

  const dimensions = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);

  for (const name of [/打开菜单/, /打开位置菜单/, /文档操作/, /完成|编辑/]) {
    const locator = page.getByRole('button', { name });
    const box = await locator.boundingBox();
    expect(box, String(name)).not.toBeNull();
    expect(box?.width ?? 0, `${name} width`).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0, `${name} height`).toBeGreaterThanOrEqual(44);
  }

  await expect(page.locator('.swan-format-more')).toBeVisible();
  await expect(page.locator('.swan-format-secondary').first()).toBeHidden();

  await page.getByRole('button', { name: '打开菜单' }).click();
  const addButton = page.getByRole('button', { name: '新建或导入' });
  await expect(addButton).toHaveCount(1);
  const addButtonBox = await addButton.boundingBox();
  expect(addButtonBox).not.toBeNull();
  expect(Math.round(addButtonBox?.width ?? 0)).toBeGreaterThanOrEqual(44);
  expect(Math.round(addButtonBox?.height ?? 0)).toBeGreaterThanOrEqual(44);
});

test('mobile public entry controls keep 44px touch targets', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '让文字 飞起来。' })).toBeVisible();
  await expectVisibleTouchTargets(page, [
    '.swan-public-brand',
    '.swan-public-nav a',
    '.swan-home-actions .swan-public-button',
    '.swan-public-footer a',
  ]);

  await page.goto('/login');
  await expect(page.getByRole('heading', { name: '回到你的文字' })).toBeVisible();
  await expectVisibleTouchTargets(page, [
    '.swan-public-brand',
    '.swan-login-back',
    '.swan-login-form .ant-input-suffix',
    '.swan-login-switch button',
  ]);
});

test('permanently deletes a trashed document and its attachment metadata', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  await page.goto('/docs');
  await expect(page.getByRole('link', { name: '回收站' })).toBeVisible();
  const created = await page.context().request.post('/api/documents', {
    data: { title: '永久删除验收', folderId: null },
  });
  expect(created.status()).toBe(201);
  const documentId = ((await created.json()) as { id: string }).id;

  const uploaded = await page.context().request.post(`/api/documents/${documentId}/attachments`, {
    multipart: {
      file: {
        name: 'm5.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('M5 attachment cleanup'),
      },
    },
  });
  expect(uploaded.status()).toBe(201);

  const deleted = await page.context().request.delete(`/api/documents/${documentId}`);
  expect(deleted.status()).toBe(200);

  await page.goto('/docs?view=trash');
  await expect(page.getByRole('link', { name: '回收站' })).toBeVisible();
  await page.getByRole('link', { name: '回收站' }).click();
  const row = page.locator('.swan-sidebar-doc.is-trash').filter({ hasText: '永久删除验收' });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: '永久删除 永久删除验收' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '永久删除', exact: true }).click();
  await expect(row).toHaveCount(0);

  const trash = await page.context().request.get('/api/documents/trash');
  expect(trash.status()).toBe(200);
  expect(
    ((await trash.json()) as { items: Array<{ id: string }> }).items.some(
      (item) => item.id === documentId,
    ),
  ).toBe(false);
  expect(
    (await page.context().request.get(`/api/documents/${documentId}/attachments`)).status(),
  ).toBe(404);
});

test('typing right after creating a document keeps the typed title', async ({ page }) => {
  // 降速放大「新建 → 路由加载 → 补设当前文档」之间的窗口，标题在这一拍曾被服务端标题覆盖
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 8 });

  await isolateClient(page);
  await registerByApi(page);
  // 竞态需要一次「已打开文档 → 新文档」的切换，空账号不会触发
  const existing = await page.context().request.post('/api/documents', {
    data: { title: '根目录文档', folderId: null },
  });
  expect(existing.status()).toBe(201);

  await page.goto('/docs');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  await createDocumentFromSidebar(page);
  const title = page.getByRole('textbox', { name: '无标题文档' });
  await title.fill('新建后立刻输入的标题');
  await expect(page.getByText('已保存')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(title).toHaveValue('新建后立刻输入的标题');
});

test('typing right after importing a document edits the imported one and keeps the title', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  // 导入前先打开一篇文档：导入后必须切到新文档，输入不能落到旧文档上
  const existing = await page.context().request.post('/api/documents', {
    data: { title: '导入前的文档', folderId: null },
  });
  expect(existing.status()).toBe(201);
  await page.goto('/docs');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  const beforeImportUrl = page.url();
  await page.getByRole('button', { name: '新建或导入' }).click();
  await page.getByRole('menuitem', { name: '导入文档' }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: '导入笔记.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('导入的正文段落'),
  });
  await page.getByRole('button', { name: '导入并打开' }).click();

  const title = page.getByRole('textbox', { name: '无标题文档' });
  await expect(title).toHaveValue('导入笔记');
  await title.fill('导入后立刻输入的标题');
  await expect(page.getByText('已保存')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(title).toHaveValue('导入后立刻输入的标题');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  expect(page.url()).not.toBe(beforeImportUrl);
  await expect(page.locator('.swan-prosemirror')).toContainText('导入的正文段落');
  await page.reload();
  await expect(page.getByRole('textbox', { name: '无标题文档' })).toHaveValue(
    '导入后立刻输入的标题',
  );
  await expect(page.locator('.swan-prosemirror')).toContainText('导入的正文段落');
});
