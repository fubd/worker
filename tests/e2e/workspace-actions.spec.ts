import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

test('keeps document creation focused on create actions', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  let firstDocumentId = '';
  for (const title of ['批量文档一', '批量文档二']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
    if (!firstDocumentId) {
      firstDocumentId = ((await response.json()) as { id: string }).id;
    }
  }

  await page.goto(`/docs/${firstDocumentId}`);
  await expect(page.getByRole('heading', { name: '批量文档一' })).toBeVisible();
  await expect(page.getByRole('button', { name: '新建', exact: true })).toHaveCount(1);
  await expect(page.getByLabel('导入文档')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '批量选择' })).toHaveCount(0);

  const createMain = page.getByRole('button', { name: '新建', exact: true });
  const mainBox = await createMain.boundingBox();
  expect(mainBox?.width ?? 0).toBeGreaterThanOrEqual(150);
  expect(mainBox?.height ?? 0).toBeGreaterThanOrEqual(36);

  await page.getByRole('button', { name: '新建', exact: true }).click();
  const createMenu = page.getByRole('menu');
  await expect(createMenu.getByRole('menuitem', { name: '新建文档' })).toBeVisible();
  await expect(createMenu.getByRole('menuitem', { name: '新建分组' })).toBeVisible();
  await expect(createMenu.getByRole('menuitem', { name: '导入文档' })).toBeVisible();
  await expect(createMenu.getByRole('menuitem', { name: '批量选择' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '新建', exact: true })).toBeVisible();
});

test('separates frequent document actions from the more menu', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const response = await page.context().request.post('/api/documents', {
    data: { title: '文档操作分层', folderId: null },
  });
  expect(response.status()).toBe(201);
  const documentId = ((await response.json()) as { id: string }).id;

  await page.goto(`/docs/${documentId}`);
  const actions = page.locator('.swan-workspace-actions');
  await expect(actions.getByRole('button', { name: '附件' })).toHaveCount(0);
  await expect(actions.getByRole('button', { name: '管理文档成员' })).toHaveCount(0);
  await expect(actions.getByRole('button', { name: '分享与权限' })).toBeVisible();
  await expect(actions.getByRole('button', { name: '演示' })).toBeVisible();

  await actions.getByRole('button', { name: '分享与权限' }).click();
  let menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: '成员与权限' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: '复制文档链接' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: '创建只读分享' })).toBeVisible();
  await page.keyboard.press('Escape');

  await actions.getByRole('button', { name: '文档操作' }).click();
  menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: '置顶文档' })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: '收藏文档' })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: '分享' })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: '演示' })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: '附件' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: '文档信息' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: '版本历史' })).toBeVisible();
  await menu.getByRole('menuitem', { name: '导出' }).hover();
  await expect(page.getByRole('menuitem', { name: '复制 Markdown' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: '导出 HTML' })).toBeVisible();
  const submenuAlignment = await menu
    .locator('.ant-dropdown-menu-submenu-title')
    .filter({ hasText: '导出' })
    .evaluate((title) => {
      const label = title.querySelector('.ant-dropdown-menu-title-content');
      const arrow = title.querySelector('.ant-dropdown-menu-submenu-expand-icon');
      if (!label || !arrow) return Number.POSITIVE_INFINITY;
      const labelRect = label.getBoundingClientRect();
      const arrowRect = arrow.getBoundingClientRect();
      return Math.abs(
        labelRect.top + labelRect.height / 2 - (arrowRect.top + arrowRect.height / 2),
      );
    });
  expect(submenuAlignment).toBeLessThanOrEqual(1);
  await expect(menu.getByRole('menuitem', { name: '移入回收站' })).toBeVisible();
  await page.keyboard.press('Escape');

  await actions.getByRole('button', { name: '演示' }).click();
  const workspace = page.locator('.swan-workspace');
  await expect(workspace).toHaveClass(/is-presenting/);
  await expect(page.locator('.swan-sidebar')).toBeHidden();
  await expect(page.getByText('演示模式', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '退出演示' })).toBeVisible();
  await expect(page.locator('.swan-editor-toolbar')).toHaveCount(0);

  await page.getByRole('button', { name: '退出演示' }).click();
  await expect(workspace).not.toHaveClass(/is-presenting/);
  await expect(actions.getByRole('button', { name: '演示' })).toBeVisible();
});

test('keeps the create entry available in aggregated views', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const response = await page.context().request.post('/api/documents', {
    data: { title: '跨视图新建入口', folderId: null },
  });
  expect(response.status()).toBe(201);

  for (const view of ['recent', 'favorites', 'shared']) {
    await page.goto(`/docs?view=${view}`);
    const createButton = page.getByRole('button', { name: '新建', exact: true });
    await expect(createButton).toBeVisible();
    await createButton.click();
    await expect(page.getByRole('menuitem', { name: '新建文档' })).toBeVisible();
    await page.keyboard.press('Escape');
  }
});

test('switches between document views without waiting for workspace requests', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  for (const title of ['快速切换一', '快速切换二', '快速切换三']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
  }

  await page.goto('/docs');
  await expect(page.locator('.swan-sidebar-root-documents .swan-sidebar-doc')).toHaveCount(3);

  const recentLink = page.getByRole('link', { name: '最近浏览' });
  const favoritesLink = page.getByRole('link', { name: '收藏' });
  const recentPrefetch = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/workspace' &&
      new URL(response.url()).searchParams.get('recent') === '1',
  );
  await recentLink.hover();
  await recentPrefetch;
  const favoritesPrefetch = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/workspace' &&
      new URL(response.url()).searchParams.get('favorite') === '1',
  );
  await favoritesLink.hover();
  await favoritesPrefetch;

  let workspaceRequests = 0;
  await page.route('**/api/workspace?*', async (route) => {
    workspaceRequests += 1;
    await new Promise((resolve) => setTimeout(resolve, 700));
    await route.continue();
  });

  const allDocumentsLink = page.getByRole('link', { name: '全部文档' });
  for (let round = 0; round < 3; round += 1) {
    await allDocumentsLink.click({ noWaitAfter: true });
    await recentLink.click({ noWaitAfter: true });
    await favoritesLink.click({ noWaitAfter: true });
  }

  await expect(page).toHaveURL(/view=favorites/);
  await expect(favoritesLink).toHaveClass(/is-selected/);
  await expect(page.locator('.swan-workspace-is-loading')).toHaveCount(0);
  expect(workspaceRequests).toBe(0);
});

test('does not reload the active document when its view is clicked repeatedly', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);

  const documents: Array<{ id: string; title: string }> = [];
  for (const title of ['视图点击一', '视图点击二']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
    const document = (await response.json()) as { id: string; title: string };
    documents.push(document);
    const favoriteResponse = await page
      .context()
      .request.patch(`/api/documents/${document.id}/favorite`, { data: { favorite: true } });
    expect(favoriteResponse.status()).toBe(200);
  }

  let workspaceRequests = 0;
  let documentRequests = 0;
  await page.route('**/api/workspace?*', async (route) => {
    workspaceRequests += 1;
    await route.continue();
  });
  await page.route(/\/api\/documents\/[A-Za-z0-9]+(?:\?.*)?$/, async (route) => {
    documentRequests += 1;
    await route.continue();
  });

  const assertActiveViewStaysPut = async (linkName: string, path: string) => {
    await page.goto(path);
    const activeLink = page.getByRole('link', { name: linkName });
    await expect(activeLink).toHaveClass(/is-selected/);
    const selectedTitle = await page
      .locator('.swan-sidebar-doc.is-selected .swan-sidebar-doc-title')
      .textContent();
    expect(selectedTitle).toBeTruthy();
    await expect(page.getByRole('heading', { name: selectedTitle! })).toBeVisible();
    const urlBeforeClicks = page.url();
    const workspaceBeforeClicks = workspaceRequests;
    const documentsBeforeClicks = documentRequests;

    for (let index = 0; index < 3; index += 1) {
      await activeLink.click();
    }
    await page.waitForTimeout(200);

    await expect(page).toHaveURL(urlBeforeClicks);
    await expect(page.getByRole('heading', { name: selectedTitle! })).toBeVisible();
    await expect(activeLink).toHaveClass(/is-selected/);
    await expect(page.locator('.swan-workspace-is-loading')).toHaveCount(0);
    expect(workspaceRequests).toBe(workspaceBeforeClicks);
    expect(documentRequests).toBe(documentsBeforeClicks);
  };

  await assertActiveViewStaysPut('全部文档', `/docs/${documents[1].id}`);
  await assertActiveViewStaysPut('最近浏览', '/docs?view=recent');
  await assertActiveViewStaysPut('收藏', '/docs?view=favorites');
});

test('keeps recent and favorite views selected when opening a document from their lists', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);

  const documents: Array<{ id: string; title: string }> = [];
  for (const title of ['保留视图一', '保留视图二']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
    const document = (await response.json()) as { id: string; title: string };
    documents.push(document);
    const favoriteResponse = await page
      .context()
      .request.patch(`/api/documents/${document.id}/favorite`, { data: { favorite: true } });
    expect(favoriteResponse.status()).toBe(200);
  }

  for (const document of documents) {
    await page.goto(`/docs/${document.id}`);
    await expect(page.getByRole('heading', { name: document.title })).toBeVisible();
  }

  const recentLink = page.getByRole('link', { name: '最近浏览' });
  await page.goto('/docs?view=recent');
  await expect(recentLink).toHaveClass(/is-selected/);
  const recentRows = page.locator('.swan-sidebar-doc-list .swan-sidebar-doc');
  await expect(recentRows).toHaveCount(2);
  await recentRows.filter({ hasText: documents[0].title }).click();
  await expect(page).toHaveURL(new RegExp(`/docs/${documents[0].id}\\?view=recent$`));
  await expect(recentLink).toHaveClass(/is-selected/);
  await expect(recentRows.filter({ hasText: documents[0].title })).toHaveClass(/is-selected/);

  const favoritesLink = page.getByRole('link', { name: '收藏' });
  await page.goto('/docs?view=favorites');
  await expect(favoritesLink).toHaveClass(/is-selected/);
  const favoriteRows = page.locator('.swan-sidebar-doc-list .swan-sidebar-doc');
  await expect(favoriteRows).toHaveCount(2);
  await favoriteRows.filter({ hasText: documents[0].title }).click();
  await expect(page).toHaveURL(new RegExp(`/docs/${documents[0].id}\\?view=favorites$`));
  await expect(favoritesLink).toHaveClass(/is-selected/);
  await expect(favoriteRows.filter({ hasText: documents[0].title })).toHaveClass(/is-selected/);
});

test('keeps the active document when switching between document views', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const documents: Array<{ id: string; title: string }> = [];
  for (const title of ['最近顺序一', '最近顺序二', '最近顺序三']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
    documents.push((await response.json()) as { id: string; title: string });
  }

  for (const document of documents) {
    await page.goto(`/docs/${document.id}`);
    await expect(page.getByRole('heading', { name: document.title })).toBeVisible();
  }

  const recentLink = page.getByRole('link', { name: '最近浏览' });
  const allDocumentsLink = page.getByRole('link', { name: '全部文档' });
  const recentRows = page.locator('.swan-sidebar-doc-list .swan-sidebar-doc');

  await page.goto('/docs?view=recent');
  await expect(recentLink).toHaveClass(/is-selected/);
  await expect(recentRows).toHaveCount(3);
  const orderBefore = await recentRows.allTextContents();
  const selectedDocument = documents[1];
  await recentRows.filter({ hasText: selectedDocument.title }).click();
  await expect(page).toHaveURL(new RegExp(`/docs/${selectedDocument.id}\\?view=recent$`));
  await expect(recentRows.filter({ hasText: selectedDocument.title })).toHaveClass(/is-selected/);

  await allDocumentsLink.click();
  await expect(allDocumentsLink).toHaveClass(/is-selected/);
  await expect(page).toHaveURL(new RegExp(`/docs/${selectedDocument.id}$`));
  await expect(page.getByRole('heading', { name: selectedDocument.title })).toBeVisible();

  await recentLink.click();

  await expect(page).toHaveURL(new RegExp(`/docs/${selectedDocument.id}\\?view=recent$`));
  await expect(recentLink).toHaveClass(/is-selected/);
  await expect(page.getByRole('heading', { name: selectedDocument.title })).toBeVisible();
  await expect(recentRows.filter({ hasText: selectedDocument.title })).toHaveClass(/is-selected/);
  await expect.poll(() => recentRows.allTextContents()).toEqual(orderBefore);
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
