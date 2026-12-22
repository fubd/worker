import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

test('creating a group preserves the tree', async ({ page }) => {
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
  await page.getByRole('button', { name: '新建', exact: true }).click();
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

  await page.getByRole('button', { name: '在 项目资料 中新建' }).click();
  await page.getByRole('menuitem', { name: '新建分组' }).click();
  await page.getByLabel('新分组名称').fill('子分组');
  const createdChildFolder = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/folders' &&
      response.status() === 201,
  );
  await page.getByRole('button', { name: '创建分组' }).click();
  await createdChildFolder;

  const childFolderRow = page.locator('.swan-folder-row:not(.is-root)').filter({
    has: page.locator('.swan-overflow-text', { hasText: /^子分组$/ }),
  });
  await expect(childFolderRow.locator('.swan-overflow-text')).toHaveText('子分组');
  expect(await childFolderRow.evaluate((element) => element.clientWidth)).toBeGreaterThan(32);
});

test('keeps a newly created group when an earlier workspace refresh finishes late', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  await page.context().request.post('/api/documents', {
    data: { title: '刷新竞态文档', folderId: null },
  });

  await page.goto('/docs');
  await expect(
    page.locator('.swan-sidebar-root-documents').getByText('刷新竞态文档'),
  ).toBeVisible();

  let releaseFirstRefresh = () => {};
  const firstRefreshReleased = new Promise<void>((resolve) => {
    releaseFirstRefresh = resolve;
  });
  let firstRefreshStartedResolve = () => {};
  const firstRefreshStarted = new Promise<void>((resolve) => {
    firstRefreshStartedResolve = resolve;
  });
  let heldFirstRefresh = false;

  await page.route('**/api/workspace*', async (route) => {
    if (heldFirstRefresh) {
      await route.continue();
      return;
    }
    heldFirstRefresh = true;
    const response = await route.fetch();
    firstRefreshStartedResolve();
    await firstRefreshReleased;
    await route.fulfill({ response });
  });

  const createGroup = async (name: string) => {
    await page.getByRole('button', { name: '新建', exact: true }).click();
    await page.getByRole('menuitem', { name: '新建分组' }).click();
    await page.getByLabel('新分组名称').fill(name);
    const response = page.waitForResponse(
      (candidate) =>
        candidate.request().method() === 'POST' &&
        new URL(candidate.url()).pathname === '/api/folders' &&
        candidate.status() === 201,
    );
    await page.getByRole('button', { name: '创建分组' }).click();
    expect((await response).ok()).toBe(true);
    await expect(page.getByLabel('新分组名称')).toHaveCount(0);
  };

  await createGroup('先创建的分组');
  await firstRefreshStarted;
  await createGroup('后创建的分组');
  await expect(
    page.locator('.swan-folder-row .swan-overflow-text').filter({ hasText: /^后创建的分组$/ }),
  ).toBeVisible();

  releaseFirstRefresh();
  await expect(
    page.locator('.swan-folder-row .swan-overflow-text').filter({ hasText: /^先创建的分组$/ }),
  ).toBeVisible();
  await expect(
    page.locator('.swan-folder-row .swan-overflow-text').filter({ hasText: /^后创建的分组$/ }),
  ).toBeVisible();
});

test('drags whole rows and expands a collapsed group while hovering', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const documentResponse = await page.context().request.post('/api/documents', {
    data: { title: '拖动文档', folderId: null },
  });
  expect(documentResponse.status()).toBe(201);
  const documentId = ((await documentResponse.json()) as { id: string }).id;
  const targetFolderResponse = await page.context().request.post('/api/folders', {
    data: { name: '目标分组', parentId: null },
  });
  expect(targetFolderResponse.status()).toBe(201);
  const targetFolderId = ((await targetFolderResponse.json()) as { id: string }).id;
  const sourceFolderResponse = await page.context().request.post('/api/folders', {
    data: { name: '待移动分组', parentId: null },
  });
  expect(sourceFolderResponse.status()).toBe(201);
  const sourceFolderId = ((await sourceFolderResponse.json()) as { id: string }).id;

  await page.goto('/docs');
  const documentRow = page
    .locator('.swan-sidebar-root-documents .swan-sidebar-doc-item')
    .filter({ hasText: '拖动文档' });
  const documentButton = documentRow.locator('.swan-sidebar-doc');
  const targetFolderNode = page.locator('.swan-folder-tree-node').filter({
    has: page.locator('.swan-folder-row .swan-overflow-text', { hasText: /^目标分组$/ }),
  });
  const targetFolderRow = targetFolderNode.locator('.swan-folder-row');
  const sourceFolderRow = page.locator('.swan-folder-row').filter({ hasText: '待移动分组' });

  await expect(documentButton).toHaveAttribute('draggable', 'true');
  await expect(targetFolderNode.locator('.swan-folder-item')).toHaveAttribute('draggable', 'true');
  await expect(page.locator('.swan-document-drag')).toHaveCount(0);
  await expect(documentRow.locator('.swan-sidebar-doc-more')).toHaveCount(1);

  const dragToTarget = async (
    source: typeof documentButton,
    target: typeof targetFolderRow,
    method: 'PATCH',
    pathname: string,
  ) => {
    const sourceBox = await source.boundingBox();
    const targetBox = await target.boundingBox();
    expect(sourceBox).not.toBeNull();
    expect(targetBox).not.toBeNull();
    if (!sourceBox || !targetBox) return null;

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, {
      steps: 12,
    });
    await expect(targetFolderRow).toHaveAttribute('aria-expanded', 'true');
    const responsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === method && new URL(response.url()).pathname === pathname,
    );
    await page.mouse.up();
    return responsePromise;
  };

  const movedDocument = await dragToTarget(
    documentButton,
    targetFolderRow,
    'PATCH',
    `/api/documents/${documentId}/folder`,
  );
  expect(movedDocument?.status()).toBe(200);

  const movedFolder = await dragToTarget(
    sourceFolderRow,
    targetFolderRow,
    'PATCH',
    `/api/folders/${sourceFolderId}/move`,
  );
  expect(movedFolder?.status()).toBe(200);

  const folderDocument = await page
    .context()
    .request.get(`/api/documents?folderId=${targetFolderId}`);
  expect(folderDocument.status()).toBe(200);
  expect(
    ((await folderDocument.json()) as { items: Array<{ id: string; folderId: string }> }).items,
  ).toContainEqual(expect.objectContaining({ id: documentId, folderId: targetFolderId }));
});

test('accepts a document dropped immediately into a collapsed group', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const documentResponse = await page.context().request.post('/api/documents', {
    data: { title: '快速拖动文档', folderId: null },
  });
  expect(documentResponse.status()).toBe(201);
  const documentId = ((await documentResponse.json()) as { id: string }).id;
  const folderResponse = await page.context().request.post('/api/folders', {
    data: { name: '快速投放分组', parentId: null },
  });
  expect(folderResponse.status()).toBe(201);
  const folderId = ((await folderResponse.json()) as { id: string }).id;

  await page.goto('/docs');
  const documentButton = page
    .locator('.swan-sidebar-root-documents .swan-sidebar-doc-item')
    .filter({ hasText: '快速拖动文档' })
    .locator('.swan-sidebar-doc');
  const folderRow = page.locator('.swan-folder-row').filter({ hasText: '快速投放分组' });
  const moveResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/documents/${documentId}/folder`,
  );

  await documentButton.dragTo(folderRow);
  expect((await moveResponse).status()).toBe(200);

  const folderDocument = await page.context().request.get(`/api/documents?folderId=${folderId}`);
  expect(folderDocument.status()).toBe(200);
  expect(
    ((await folderDocument.json()) as { items: Array<{ id: string; folderId: string }> }).items,
  ).toContainEqual(expect.objectContaining({ id: documentId, folderId }));
});

test('nests a document from one folder under a document in another folder', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const createFolder = async (name: string) => {
    const response = await page.context().request.post('/api/folders', {
      data: { name, parentId: null },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as { id: string; name: string };
  };
  const sourceFolder = await createFolder('拖拽源分组');
  const targetFolder = await createFolder('拖拽目标分组');
  const sourceResponse = await page.context().request.post('/api/documents', {
    data: { title: '跨分组源文档', folderId: sourceFolder.id },
  });
  expect(sourceResponse.status()).toBe(201);
  const source = (await sourceResponse.json()) as { id: string; title: string };
  const sourceChildResponse = await page.context().request.post('/api/documents', {
    data: { title: '跨分组源子文档', folderId: sourceFolder.id, parentId: source.id },
  });
  expect(sourceChildResponse.status()).toBe(201);
  const sourceChild = (await sourceChildResponse.json()) as { id: string; title: string };
  const targetResponse = await page.context().request.post('/api/documents', {
    data: { title: '跨分组父文档', folderId: targetFolder.id },
  });
  expect(targetResponse.status()).toBe(201);
  const target = (await targetResponse.json()) as { id: string; title: string };

  await page.goto('/docs');
  for (const folderName of [sourceFolder.name, targetFolder.name]) {
    const toggle = page.getByRole('button', {
      name: new RegExp(`^(展开|收起) 分组 ${folderName}$`),
    });
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  }

  const rowByTitle = (title: string) =>
    page.locator('.swan-sidebar-doc-item').filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: new RegExp(`^${title}$`),
      }),
    });
  const sourceRow = rowByTitle(source.title);
  const targetRow = rowByTitle(target.title);
  const sourceBox = await sourceRow.locator(':scope > .swan-sidebar-doc').boundingBox();
  const targetBox = await targetRow.locator(':scope > .swan-sidebar-doc').boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(targetBox).not.toBeNull();
  if (!sourceBox || !targetBox) return;

  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(sourceBox.x + sourceBox.width / 2 + 8, sourceBox.y + 8, { steps: 3 });
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, {
    steps: 12,
  });

  const moveResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/documents/${source.id}/folder`,
  );
  await page.mouse.up();
  const response = await moveResponse;
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    folderId: targetFolder.id,
    parentId: target.id,
  });
  const movedChild = await page.context().request.get(`/api/documents/${sourceChild.id}`);
  expect(movedChild.status()).toBe(200);
  expect(await movedChild.json()).toMatchObject({
    folderId: targetFolder.id,
    parentId: source.id,
  });

  await expect(targetRow).toHaveClass(/is-expanded/);
  await expect(targetRow.locator('.swan-document-children').getByText(source.title)).toBeVisible();
});

test('inserts a document before a target in another folder with one atomic drop', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);

  const createFolder = async (name: string) => {
    const response = await page.context().request.post('/api/folders', {
      data: { name, parentId: null },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as { id: string; name: string };
  };
  const createDocument = async (
    title: string,
    folderId: string,
    parentId: string | null = null,
  ) => {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId, parentId },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as { id: string; title: string };
  };

  const sourceFolder = await createFolder('跨组插入源');
  const targetFolder = await createFolder('跨组插入目标');
  const source = await createDocument('跨组待插入文档', sourceFolder.id);
  const sourceChild = await createDocument('跨组待插入子文档', sourceFolder.id, source.id);
  const firstTarget = await createDocument('目标顺序 A', targetFolder.id);
  const secondTarget = await createDocument('目标顺序 B', targetFolder.id);
  const initialResponse = await page
    .context()
    .request.get(`/api/documents?folder=${targetFolder.id}&sort=manual`);
  expect(initialResponse.status()).toBe(200);
  const initialTargetOrder = (
    (await initialResponse.json()) as { items: Array<{ title: string }> }
  ).items.map((document) => document.title);
  const targetIndex = initialTargetOrder.indexOf(secondTarget.title);
  const expectedTargetOrder = [
    ...initialTargetOrder.slice(0, targetIndex),
    source.title,
    ...initialTargetOrder.slice(targetIndex),
  ];

  await page.goto('/docs');
  for (const folderName of [sourceFolder.name, targetFolder.name]) {
    const toggle = page.getByRole('button', {
      name: new RegExp(`^(展开|收起) 分组 ${folderName}$`),
    });
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  }

  const rowByTitle = (title: string) =>
    page.locator('.swan-sidebar-doc-item').filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: new RegExp(`^${title}$`),
      }),
    });
  const sourceRow = rowByTitle(source.title);
  const targetRow = rowByTitle(secondTarget.title);
  const sourceBox = await sourceRow.locator(':scope > .swan-sidebar-doc').boundingBox();
  const targetBox = await targetRow.locator(':scope > .swan-sidebar-doc').boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(targetBox).not.toBeNull();
  if (!sourceBox || !targetBox) return;

  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(sourceBox.x + sourceBox.width / 2 + 8, sourceBox.y + 8, { steps: 3 });
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height * 0.25, {
    steps: 12,
  });

  const reorderResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/documents/${source.id}/order`,
  );
  await page.mouse.up();
  const response = await reorderResponse;
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    id: source.id,
    folderId: targetFolder.id,
    parentId: null,
  });
  const movedChild = await page.context().request.get(`/api/documents/${sourceChild.id}`);
  expect(movedChild.status()).toBe(200);
  expect(await movedChild.json()).toMatchObject({
    folderId: targetFolder.id,
    parentId: source.id,
  });

  const persisted = await page
    .context()
    .request.get(`/api/documents?folder=${targetFolder.id}&sort=manual`);
  expect(persisted.status()).toBe(200);
  const persistedTitles = (
    (await persisted.json()) as { items: Array<{ title: string }> }
  ).items.map((document) => document.title);
  expect(
    persistedTitles.filter((title) =>
      [firstTarget.title, source.title, secondTarget.title].includes(title),
    ),
  ).toEqual(expectedTargetOrder);
});

test('rejects placing a parent document beside its descendant', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const parentResponse = await page.context().request.post('/api/documents', {
    data: { title: '循环父文档', folderId: null },
  });
  expect(parentResponse.status()).toBe(201);
  const parent = (await parentResponse.json()) as { id: string };
  const childResponse = await page.context().request.post('/api/documents', {
    data: { title: '循环子文档', folderId: null, parentId: parent.id },
  });
  expect(childResponse.status()).toBe(201);
  const child = (await childResponse.json()) as { id: string };

  const response = await page.context().request.patch(`/api/documents/${parent.id}/order`, {
    data: { targetId: child.id, placement: 'before' },
  });
  expect(response.status()).toBe(409);
});

test('honors before and after when moving siblings and persists the order', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const created: Record<string, string> = {};
  for (const title of ['顺序文档 A', '顺序文档 B', '顺序文档 C']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
    created[title] = ((await response.json()) as { id: string }).id;
  }

  await page.goto('/docs');
  const rows = page.locator('.swan-sidebar-root-documents .swan-sidebar-doc-item');
  const titles = async () =>
    await rows.evaluateAll((items) =>
      items.map((item) => item.querySelector('.swan-sidebar-doc-title')?.textContent?.trim() ?? ''),
    );
  await expect.poll(titles).toEqual(['顺序文档 C', '顺序文档 B', '顺序文档 A']);

  const drag = async (sourceTitle: string, targetTitle: string, placement: 'before' | 'after') => {
    const sourceBox = await rows
      .filter({ hasText: sourceTitle })
      .locator(':scope > .swan-sidebar-doc')
      .boundingBox();
    const targetBox = await rows
      .filter({ hasText: targetTitle })
      .locator(':scope > .swan-sidebar-doc')
      .boundingBox();
    expect(sourceBox).not.toBeNull();
    expect(targetBox).not.toBeNull();
    if (!sourceBox || !targetBox) return;
    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sourceBox.x + sourceBox.width / 2 + 8, sourceBox.y + 8, { steps: 3 });
    await page.mouse.move(
      targetBox.x + targetBox.width / 2,
      placement === 'before'
        ? targetBox.y + targetBox.height * 0.25
        : targetBox.y + targetBox.height - 3,
      { steps: 12 },
    );
    const reordered = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === `/api/documents/${created[sourceTitle]}/order`,
    );
    await page.mouse.up();
    expect((await reordered).status()).toBe(200);
  };

  // C 往后移动，能检查插入点下标在移除源之后的变化；同时覆盖同一目标前后两个落点。
  const manualOrder = async () => {
    const response = await page.context().request.get('/api/documents?sort=manual');
    expect(response.status()).toBe(200);
    return ((await response.json()) as { items: Array<{ id: string; title: string }> }).items
      .filter((item) => item.title.startsWith('顺序文档 '))
      .map((item) => item.title);
  };
  await drag('顺序文档 C', '顺序文档 B', 'after');
  const afterOrder = ['顺序文档 B', '顺序文档 C', '顺序文档 A'];
  await expect.poll(titles).toEqual(afterOrder);
  expect(await manualOrder()).toEqual(afterOrder);
  await page.reload();
  await expect.poll(titles).toEqual(afterOrder);

  await drag('顺序文档 A', '顺序文档 B', 'before');
  const beforeOrder = ['顺序文档 A', '顺序文档 B', '顺序文档 C'];
  await expect.poll(titles).toEqual(beforeOrder);
  expect(await manualOrder()).toEqual(beforeOrder);
});

test('reorders after an expanded document using only its row height', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const targetResponse = await page.context().request.post('/api/documents', {
    data: { title: '展开目标文档', folderId: null },
  });
  expect(targetResponse.status()).toBe(201);
  const targetId = ((await targetResponse.json()) as { id: string }).id;
  const sourceResponse = await page.context().request.post('/api/documents', {
    data: { title: '展开后待排序文档', folderId: null },
  });
  expect(sourceResponse.status()).toBe(201);
  const sourceId = ((await sourceResponse.json()) as { id: string }).id;
  const childResponse = await page.context().request.post('/api/documents', {
    data: { title: '展开目标子文档', folderId: null, parentId: targetId },
  });
  expect(childResponse.status()).toBe(201);

  await page.goto('/docs');
  const rootRows = page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item');
  const source = rootRows.filter({
    has: page.locator(':scope > .swan-sidebar-doc', { hasText: '展开后待排序文档' }),
  });
  const target = rootRows.filter({
    has: page.locator(':scope > .swan-sidebar-doc', { hasText: '展开目标文档' }),
  });
  await target.getByRole('button', { name: '展开子文档' }).click();
  await expect(page.locator('.swan-document-children').getByText('展开目标子文档')).toBeVisible();

  const originalSourceBox = await source.locator(':scope > .swan-sidebar-doc').boundingBox();
  const originalTargetBox = await target.locator(':scope > .swan-sidebar-doc').boundingBox();
  expect(originalSourceBox).not.toBeNull();
  expect(originalTargetBox).not.toBeNull();
  if (!originalSourceBox || !originalTargetBox) return;

  await page.mouse.move(
    originalSourceBox.x + originalSourceBox.width / 2,
    originalSourceBox.y + originalSourceBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    originalSourceBox.x + originalSourceBox.width / 2 + 8,
    originalSourceBox.y + 8,
    { steps: 3 },
  );
  // 同一动作可能触发后台刷新；每次调整坐标都以最新布局重新取节点和位置。
  const targetBounds = async () => {
    const position = await target.evaluate((node) => {
      node.scrollIntoView({ block: 'nearest' });
      const row = node.querySelector<HTMLElement>(':scope > .swan-sidebar-doc');
      return row ? row.getBoundingClientRect().toJSON() : null;
    });
    expect(position).not.toBeNull();
    return position!;
  };
  const itemBox = await target.boundingBox();
  expect(itemBox).not.toBeNull();
  if (!itemBox) return;
  await page.mouse.move(itemBox.x + itemBox.width / 2, itemBox.y + itemBox.height * 0.75, {
    steps: 12,
  });
  const reorder = page.waitForRequest(
    (request) =>
      request.method() === 'PATCH' &&
      new URL(request.url()).pathname === `/api/documents/${sourceId}/order`,
  );
  await page.mouse.up();
  const response = await (await reorder).response();
  expect(response?.status()).toBe(200);

  const persisted = await page.context().request.get('/api/documents?sort=manual');
  expect(persisted.status()).toBe(200);
  const titles = ((await persisted.json()) as { items: Array<{ title: string }> }).items.map(
    (item) => item.title,
  );
  expect(
    titles.filter((title) => title === '展开目标文档' || title === '展开后待排序文档'),
  ).toEqual(['展开目标文档', '展开后待排序文档']);
});

test('moves second- and third-level documents to the root by drag and drop', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const createDocument = async (title: string, parentId: string | null = null) => {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null, parentId },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as { id: string; title: string };
  };

  const secondParent = await createDocument('二级父文档');
  const secondLevel = await createDocument('二级待提升文档', secondParent.id);
  const thirdParent = await createDocument('三级父文档');
  const thirdChild = await createDocument('三级子文档', thirdParent.id);
  const thirdLevel = await createDocument('三级待提升文档', thirdChild.id);

  await page.goto('/docs');
  const rowByTitle = (title: string) =>
    page.locator('.swan-sidebar-doc-item').filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: new RegExp(`^${title}$`),
      }),
    });
  const expandChildren = async (title: string) => {
    await rowByTitle(title).getByRole('button', { name: '展开子文档' }).click();
  };

  await expandChildren('二级父文档');
  await expandChildren('三级父文档');
  await expandChildren('三级子文档');
  await expect(rowByTitle('二级待提升文档')).toBeVisible();
  await expect(rowByTitle('三级待提升文档')).toBeVisible();

  const rootTarget = page.locator('.swan-sidebar-section-head');
  const rootTitles = () =>
    page
      .locator(
        '.swan-sidebar-root-documents > .swan-sidebar-doc-item > .swan-sidebar-doc .swan-sidebar-doc-title',
      )
      .allTextContents();
  const dragToRoot = async (document: { id: string; title: string }, target = rootTarget) => {
    const source = rowByTitle(document.title).locator(':scope > .swan-sidebar-doc');
    const sourceBox = await source.boundingBox();
    const targetBox = await target.boundingBox();
    expect(sourceBox).not.toBeNull();
    expect(targetBox).not.toBeNull();
    if (!sourceBox || !targetBox) return;

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sourceBox.x + sourceBox.width / 2 + 8, sourceBox.y + 8, { steps: 3 });
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, {
      steps: 12,
    });
    await expect(rootTarget.getByText('移到顶层', { exact: true })).toHaveCount(0);
    await expect(rootTarget.locator('.swan-sidebar-section-title')).toBeVisible();

    const moveResponse = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === `/api/documents/${document.id}/folder`,
    );
    const refreshResponse = page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname === '/api/workspace',
    );
    await page.mouse.up();
    const response = await moveResponse;
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ folderId: null, parentId: null });
    // 移动后 store 会用服务端返回的列表刷新排序；等排序落地后再进行下一次拖拽，避免按旧坐标落点。
    const refreshed = await refreshResponse;
    const refreshedData = (await refreshed.json()) as {
      documents: { items: Array<{ title: string }> };
    };
    await expect.poll(rootTitles).toEqual(refreshedData.documents.items.map((item) => item.title));
  };

  await dragToRoot(secondLevel);
  await dragToRoot(thirdLevel);

  for (const document of [secondLevel, thirdLevel]) {
    const response = await page.context().request.get(`/api/documents/${document.id}`);
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ folderId: null, parentId: null });
  }
});

test('moves second- and third-level folders to the root by drag and drop', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const createFolder = async (name: string, parentId: string | null = null) => {
    const response = await page.context().request.post('/api/folders', {
      data: { name, parentId },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as { id: string; name: string };
  };

  const folderA = await createFolder('分组 A');
  const folderB = await createFolder('分组 B', folderA.id);
  const folderC = await createFolder('分组 C', folderB.id);
  const rootDocumentResponse = await page.context().request.post('/api/documents', {
    data: { title: '根级投放文档', folderId: null, parentId: null },
  });
  expect(rootDocumentResponse.status()).toBe(201);

  await page.goto('/docs');
  const folderRow = (name: string) => page.getByRole('button', { name: `${name} 0`, exact: true });
  await page.getByRole('button', { name: '展开 分组 分组 A' }).click();
  await folderRow('分组 B').click();
  await expect(folderRow('分组 C')).toBeVisible();

  const rootTarget = page.locator('.swan-sidebar-section-head');
  const dragToRoot = async (folder: { id: string; name: string }, target = rootTarget) => {
    const source = folderRow(folder.name).locator('..');
    const sourceBox = await source.boundingBox();
    const targetBox = await target.boundingBox();
    expect(sourceBox).not.toBeNull();
    expect(targetBox).not.toBeNull();
    if (!sourceBox || !targetBox) return;

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sourceBox.x + sourceBox.width / 2 + 8, sourceBox.y + 8, { steps: 3 });
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, {
      steps: 12,
    });

    const moveResponse = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === `/api/folders/${folder.id}/move`,
    );
    await page.mouse.up();
    const response = await moveResponse;
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ parentId: null });
  };

  await dragToRoot(
    folderB,
    page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item > .swan-sidebar-doc', {
      hasText: '根级投放文档',
    }),
  );
  await dragToRoot(folderC);

  const foldersResponse = await page.context().request.get('/api/folders');
  expect(foldersResponse.status()).toBe(200);
  const folders = (
    (await foldersResponse.json()) as {
      items: Array<{ id: string; parentId: string | null }>;
    }
  ).items;
  for (const folder of [folderB, folderC]) {
    expect(folders.find((item) => item.id === folder.id)).toMatchObject({ parentId: null });
  }
});

test('creates documents and child groups inside a group', async ({ page }) => {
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

  await page.goto('/docs');
  await expect(page).toHaveURL(/\/docs\/[A-Za-z0-9]{24}$/);
  await expect(page.locator('.swan-sidebar-root-documents').getByText('根目录文档')).toBeVisible();
  await page.locator('.swan-folder-row.is-root').filter({ hasText: '已有分组' }).click();
  await expect(page.getByRole('button', { name: '在 已有分组 中新建' })).toBeVisible();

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

test('reveals a directly opened nested document and warns before cascading delete', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const create = async (title: string, parentId: string | null = null) => {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null, parentId },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as { id: string; title: string };
  };
  const root = await create('根文档');
  const middle = await create('父文档', root.id);
  const active = await create('孙文档', middle.id);

  await page.goto(`/docs/${active.id}`);
  const sidebar = page.locator('.swan-sidebar');
  await expect(sidebar.getByText('根文档', { exact: true })).toBeVisible();
  await expect(sidebar.getByText('父文档', { exact: true })).toBeVisible();
  await expect(sidebar.getByText('孙文档', { exact: true })).toBeVisible();
  await expect(page.locator('.swan-sidebar-doc.is-selected .swan-sidebar-doc-title')).toHaveText(
    '孙文档',
  );
  const breadcrumb = page.getByRole('navigation', { name: '当前位置' });
  await expect(breadcrumb).toContainText('根文档');
  await expect(breadcrumb).toContainText('父文档');

  await page.getByRole('button', { name: '更多操作 根文档' }).click();
  await page.getByRole('menuitem', { name: '移入回收站' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('将这篇文档及其子文档移入回收站？');
  await expect(dialog).toContainText('下所有层级的子文档会一并移入回收站');
  await dialog.getByRole('button', { name: '移入回收站', exact: true }).click();
  await expect(page.getByText('已移入回收站，共 3 篇文档')).toBeVisible();
  await expect(sidebar.getByText('根文档', { exact: true })).toHaveCount(0);
});

test('move menu lists unloaded nested documents with full paths and reveals the moved document', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const create = async (title: string, parentId: string | null = null) => {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null, parentId },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as { id: string; title: string };
  };
  const root = await create('归档根文档');
  const middle = await create('归档父文档', root.id);
  const deep = await create('未展开的深层目标', middle.id);
  const source = await create('待移动源文档');

  await page.goto('/docs');
  const sidebar = page.locator('.swan-sidebar');
  await expect(sidebar.getByText('待移动源文档', { exact: true })).toBeVisible();
  await expect(sidebar.getByText('未展开的深层目标', { exact: true })).toHaveCount(0);

  const targetsLoaded = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/documents/move-targets',
  );
  await page.getByRole('button', { name: '更多操作 待移动源文档' }).click();
  expect((await targetsLoaded).status()).toBe(200);
  await page.getByRole('menuitem', { name: '移动到' }).click();
  const targetItem = page.getByRole('menuitem', {
    name: '根目录 / 归档根文档 / 归档父文档 / 未展开的深层目标',
  });
  await expect(targetItem).toBeVisible();
  await targetItem.click();

  await expect(sidebar.getByText('未展开的深层目标', { exact: true })).toBeVisible();
  await expect(sidebar.getByText('待移动源文档', { exact: true })).toBeVisible();
  const children = await page.context().request.get(`/api/documents/${deep.id}/children`);
  expect(children.status()).toBe(200);
  expect(
    ((await children.json()) as { items: Array<{ id: string }> }).items.map((item) => item.id),
  ).toEqual([source.id]);
});

test('flat search and favorites results show folder and parent document paths', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const folderResponse = await page.context().request.post('/api/folders', {
    data: { name: '产品', parentId: null },
  });
  expect(folderResponse.status()).toBe(201);
  const folder = (await folderResponse.json()) as { id: string };
  const parentResponse = await page.context().request.post('/api/documents', {
    data: { title: '同名文档', folderId: folder.id },
  });
  expect(parentResponse.status()).toBe(201);
  const parent = (await parentResponse.json()) as { id: string };
  const childResponse = await page.context().request.post('/api/documents', {
    data: { title: '同名文档', folderId: folder.id, parentId: parent.id },
  });
  expect(childResponse.status()).toBe(201);
  const child = (await childResponse.json()) as { id: string };

  await page.goto('/docs');
  await page.getByRole('searchbox', { name: '搜索文档' }).fill('同名文档');
  await expect(page).toHaveURL(/[?&]q=/);
  const locations = page.locator('.swan-sidebar-doc-location');
  await expect(locations).toHaveCount(2);
  expect((await locations.allTextContents()).sort()).toEqual(['产品', '产品 / 同名文档'].sort());

  const favorited = await page
    .context()
    .request.patch(`/api/documents/${child.id}/favorite`, { data: { favorite: true } });
  expect(favorited.status()).toBe(200);
  await page.goto('/docs?view=favorites');
  await expect(page.locator('.swan-sidebar-doc-list')).toContainText('同名文档');
  await expect(page.locator('.swan-sidebar-doc-location')).toHaveText('产品 / 同名文档');
});

test('keeps document order while browsing', async ({ page }) => {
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
    '.swan-sidebar-root-documents .swan-sidebar-doc, .swan-sidebar-doc-list .swan-sidebar-doc',
  );
  await expect(rows).toHaveCount(3);
  const titlesInOrder = async () =>
    await rows.evaluateAll((items) =>
      items.map((item) => item.querySelector('.swan-sidebar-doc-title')?.textContent?.trim() ?? ''),
    );
  const orderBefore = await titlesInOrder();
  const rowTitles = await titlesInOrder();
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

  // 视图特定排序（最近/搜索/收藏）不应改变全部文档的手动顺序：
  // 切走再切回后，文档树顺序必须与最初一致，而不是被最近/搜索结果顺序污染。
  await page.getByRole('link', { name: '全部文档' }).click();
  await expect(rows).toHaveCount(3);
  await expect.poll(titlesInOrder).toEqual(orderBefore);

  const search = page.getByRole('searchbox', { name: '搜索文档' });
  if (await search.isVisible()) {
    await search.fill('第二份');
    await expect(page).toHaveURL(/[?&]q=/);
    await expect(page.locator('.swan-sidebar-doc-list .swan-sidebar-doc')).toHaveCount(1);
    await page.getByRole('button', { name: '清除搜索' }).click();
    await expect(page).not.toHaveURL(/[?&]q=/);
    await expect(rows).toHaveCount(3);
    await expect.poll(titlesInOrder).toEqual(orderBefore);
  }
  await page.reload();
  await expect(rows).toHaveCount(3);
  await expect.poll(titlesInOrder).toEqual(orderBefore);
});

test('keeps order while editing and switching @smoke', async ({ page }) => {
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
  await expect(page.getByRole('document', { name: '文档正文' })).toBeVisible();
  await expect(page.getByRole('heading', { name: initialDocument.title })).toBeVisible();
  const order = async () =>
    rows.evaluateAll((items) =>
      items.map((item) => item.textContent?.match(/^(.*?)\d{1,2}\/\d{1,2}\s/)?.[1]),
    );
  await rows.filter({ hasText: initialDocument.title }).click();
  await expect(page.getByRole('heading', { name: initialDocument.title })).toBeVisible();
  const orderBefore = await order();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await page.getByRole('textbox', { name: '文档正文' }).fill('验证保存不会改变列表顺序。');
  // 阶段二：单人文档默认不建立 WS，协作状态为 disabled（无在线状态徽标）；编辑仍走 REST 自动保存。
  await expect(page.locator('[data-collaboration-state]')).toHaveAttribute(
    'data-collaboration-state',
    'disabled',
  );
  await expect
    .poll(async () => {
      const response = await page.context().request.get(`/api/documents/${initialDocumentId}`, {
        headers: { 'cache-control': 'no-cache' },
      });
      if (!response.ok()) return '';
      return ((await response.json()) as { contentText?: string }).contentText ?? '';
    })
    .toContain('验证保存不会改变列表顺序。');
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

test('keeps topbar actions mounted while switching @smoke', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);

  const first = await page.context().request.post('/api/documents', {
    data: { title: '顶栏稳定文档 A', folderId: null },
  });
  const second = await page.context().request.post('/api/documents', {
    data: { title: '顶栏稳定文档 B', folderId: null },
  });
  expect(first.status()).toBe(201);
  expect(second.status()).toBe(201);
  const firstId = ((await first.json()) as { id: string }).id;
  const secondId = ((await second.json()) as { id: string }).id;

  await page.goto(`/docs/${firstId}`);
  await expect(page.getByRole('heading', { name: '顶栏稳定文档 A' })).toBeVisible();
  const actions = page.locator('.swan-workspace-actions');
  await expect(actions).toBeVisible();

  let documentIntercepted = false;
  let releaseDocument!: () => void;
  const documentGate = new Promise<void>((resolve) => {
    releaseDocument = resolve;
  });
  await page.route(`**/api/documents/${secondId}`, async (route) => {
    documentIntercepted = true;
    await documentGate;
    await route.continue();
  });
  await page
    .locator('.swan-sidebar-root-documents .swan-sidebar-doc')
    .filter({ hasText: '顶栏稳定文档 B' })
    .evaluate((element) => (element as HTMLButtonElement).click());

  await expect.poll(() => documentIntercepted).toBe(true);
  await expect(actions).toBeVisible();
  await expect(actions.getByRole('button', { name: '编辑', exact: true })).toBeDisabled();

  releaseDocument();
  await expect(page.getByRole('heading', { name: '顶栏稳定文档 B' })).toBeVisible();
  await expect(actions).toBeVisible();
  await expect(actions.getByRole('button', { name: '编辑', exact: true })).toBeEnabled();
});
