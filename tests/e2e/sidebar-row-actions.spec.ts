import { expect, test } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

test('document and folder rows expose Yuque-style more and add actions on hover', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const documentResponse = await page.context().request.post('/api/documents', {
    data: { title: '行操作文档', folderId: null },
  });
  expect(documentResponse.status()).toBe(201);
  const document = (await documentResponse.json()) as { id: string };
  const folderResponse = await page.context().request.post('/api/folders', {
    data: { name: '行操作分组', parentId: null },
  });
  expect(folderResponse.status()).toBe(201);

  await page.goto('/docs');
  const documentItem = page
    .locator('.swan-sidebar-root-documents .swan-sidebar-doc-item')
    .filter({ hasText: '行操作文档' })
    .first();
  await documentItem.hover();
  const more = documentItem.locator('.swan-sidebar-doc-more');
  const add = documentItem.locator('.swan-sidebar-doc-add');
  await expect(more).toBeVisible();
  await expect(add).toBeVisible();
  const [moreBox, addBox] = await Promise.all([more.boundingBox(), add.boundingBox()]);
  expect(moreBox).not.toBeNull();
  expect(addBox).not.toBeNull();
  expect(moreBox!.x).toBeLessThan(addBox!.x);
  expect(addBox!.x - (moreBox!.x + moreBox!.width)).toBeGreaterThanOrEqual(7);
  expect(moreBox!.width).toBe(24);
  expect(moreBox!.height).toBe(24);
  expect(addBox!.width).toBe(24);
  expect(addBox!.height).toBe(24);
  expect(await more.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(38, 38, 38)');
  await more.hover();
  await expect
    .poll(() => more.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe('rgb(236, 238, 240)');

  const createChildRequest = page.waitForRequest(
    (request) =>
      request.method() === 'POST' && new URL(request.url()).pathname === '/api/documents',
  );
  await add.click();
  expect((await createChildRequest).postDataJSON()).toMatchObject({ parentId: document.id });

  const folderItem = page
    .locator('.swan-folder-item')
    .filter({
      has: page.locator('.swan-folder-row .swan-overflow-text', { hasText: /^行操作分组$/ }),
    })
    .first();
  await expect(folderItem.locator('.swan-folder-row')).toHaveText('行操作分组');
  await expect(folderItem.locator('.swan-folder-meta')).toHaveCount(0);
  await folderItem.hover();
  const folderMore = folderItem.locator('.swan-folder-edit');
  const folderAdd = folderItem.locator('.swan-folder-add');
  await expect(folderMore).toBeVisible();
  await expect(folderAdd).toBeVisible();
  const [folderMoreBox, folderAddBox] = await Promise.all([
    folderMore.boundingBox(),
    folderAdd.boundingBox(),
  ]);
  expect(folderMoreBox).not.toBeNull();
  expect(folderAddBox).not.toBeNull();
  expect(folderMoreBox!.x).toBeLessThan(folderAddBox!.x);
  expect(folderAddBox!.x - (folderMoreBox!.x + folderMoreBox!.width)).toBeGreaterThanOrEqual(7);
  expect(folderMoreBox!.width).toBe(24);
  expect(folderMoreBox!.height).toBe(24);
  expect(folderAddBox!.width).toBe(24);
  expect(folderAddBox!.height).toBe(24);
  expect(await folderMore.evaluate((element) => getComputedStyle(element).color)).toBe(
    'rgb(38, 38, 38)',
  );
  await folderMore.hover();
  await expect
    .poll(() => folderMore.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe('rgb(236, 238, 240)');

  await folderAdd.click();
  await expect(page.getByRole('menuitem', { name: '新建文档' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: '新建分组' })).toBeVisible();
  await page.keyboard.press('Escape');
  await folderMore.click();
  await expect(page.getByRole('menuitem', { name: '重命名' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: '查看分组文档' })).toHaveCount(0);
});

test('mobile sidebar keeps document and folder row actions inside the panel with 44px targets', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await isolateClient(page);
  await registerByApi(page);
  for (const title of ['移动端文档一', '移动端文档二']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
  }
  const folderResponse = await page.context().request.post('/api/folders', {
    data: { name: '移动端分组', parentId: null },
  });
  expect(folderResponse.status()).toBe(201);

  await page.goto('/docs');
  await page.getByRole('button', { name: '打开菜单' }).click();
  await expect(page.locator('.swan-workspace')).toHaveClass(/is-sidebar-open/);
  await expect
    .poll(() =>
      page
        .locator('.swan-sidebar')
        .evaluate((element) => Math.round(element.getBoundingClientRect().x)),
    )
    .toBe(0);

  const sidebarBox = await page.locator('.swan-sidebar').boundingBox();
  expect(sidebarBox).not.toBeNull();
  const sidebarRight = sidebarBox!.x + sidebarBox!.width;
  const documentItem = page
    .locator('.swan-sidebar-root-documents .swan-sidebar-doc-item')
    .filter({ hasText: '移动端文档一' })
    .first();
  const documentRow = documentItem.locator('.swan-sidebar-doc');
  const rowBox = await documentRow.boundingBox();
  const moreBox = await documentItem.locator('.swan-sidebar-doc-more').boundingBox();
  const addBox = await documentItem.locator('.swan-sidebar-doc-add').boundingBox();
  const titleBox = await documentItem.locator('.swan-sidebar-doc-title').boundingBox();
  expect(rowBox).not.toBeNull();
  expect(moreBox).not.toBeNull();
  expect(addBox).not.toBeNull();
  expect(titleBox).not.toBeNull();
  expect(rowBox!.height).toBe(56);
  expect(moreBox!.width).toBe(44);
  expect(moreBox!.height).toBe(44);
  expect(addBox!.width).toBe(44);
  expect(addBox!.height).toBe(44);
  expect(moreBox!.x).toBeLessThan(addBox!.x);
  expect(addBox!.x + addBox!.width).toBeLessThanOrEqual(rowBox!.x + rowBox!.width);
  expect(titleBox!.x + titleBox!.width).toBeLessThanOrEqual(moreBox!.x);

  const folderItem = page
    .locator('.swan-folder-item')
    .filter({
      has: page.locator('.swan-folder-row .swan-overflow-text', { hasText: /^移动端分组$/ }),
    })
    .first();
  await expect(folderItem.locator('.swan-folder-meta')).toHaveCount(0);
  const folderMore = await folderItem.locator('.swan-folder-edit').boundingBox();
  const folderAdd = await folderItem.locator('.swan-folder-add').boundingBox();
  expect(folderMore).not.toBeNull();
  expect(folderAdd).not.toBeNull();
  expect(folderMore!.width).toBe(44);
  expect(folderMore!.height).toBe(44);
  expect(folderAdd!.width).toBe(44);
  expect(folderAdd!.height).toBe(44);
  expect(folderMore!.x).toBeLessThan(folderAdd!.x);
  expect(folderAdd!.x + folderAdd!.width).toBeLessThanOrEqual(sidebarRight);
  const mobileDocIcon = await documentItem.locator('.swan-sidebar-doc-icon').boundingBox();
  const mobileFolderIcon = await folderItem.locator('.swan-folder-row svg').first().boundingBox();
  expect(mobileDocIcon).not.toBeNull();
  expect(mobileFolderIcon).not.toBeNull();
  expect(mobileDocIcon!.x).toBe(mobileFolderIcon!.x);
  const dimensions = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
});

test('document and folder rows keep icon and title columns aligned with or without child items', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const parentResponse = await page.context().request.post('/api/documents', {
    data: { title: '对齐有子项', folderId: null },
  });
  expect(parentResponse.status()).toBe(201);
  const parent = (await parentResponse.json()) as { id: string };
  const childResponse = await page.context().request.post('/api/documents', {
    data: { title: '对齐子项', folderId: null, parentId: parent.id },
  });
  expect(childResponse.status()).toBe(201);
  const leafResponse = await page.context().request.post('/api/documents', {
    data: { title: '对齐无子项', folderId: null },
  });
  expect(leafResponse.status()).toBe(201);
  const folderResponse = await page.context().request.post('/api/folders', {
    data: { name: '对齐分组', parentId: null },
  });
  expect(folderResponse.status()).toBe(201);
  await page.goto('/docs');
  const itemByTitle = (title: string) =>
    page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item').filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: new RegExp(`^${title}$`),
      }),
    });
  const parentItem = itemByTitle('对齐有子项');
  const leafItem = itemByTitle('对齐无子项');
  const folderRow = page.locator('.swan-folder-row').filter({ hasText: '对齐分组' }).first();
  const [parentIcon, parentTitle, leafIcon, leafTitle, folderIcon, folderTitle] = await Promise.all(
    [
      parentItem.locator('.swan-sidebar-doc-icon').boundingBox(),
      parentItem.locator('.swan-sidebar-doc-title').boundingBox(),
      leafItem.locator('.swan-sidebar-doc-icon').boundingBox(),
      leafItem.locator('.swan-sidebar-doc-title').boundingBox(),
      folderRow.locator('svg').first().boundingBox(),
      folderRow.locator('.swan-overflow-text').boundingBox(),
    ],
  );
  for (const box of [parentIcon, parentTitle, leafIcon, leafTitle, folderIcon, folderTitle]) {
    expect(box).not.toBeNull();
  }
  expect(leafIcon!.x).toBe(parentIcon!.x);
  expect(folderIcon!.x).toBe(parentIcon!.x);
  expect(leafTitle!.x).toBe(parentTitle!.x);
  expect(folderTitle!.x).toBe(parentTitle!.x);
  const toggle = parentItem.locator('.swan-document-toggle');
  await expect(toggle).toHaveCSS('width', '24px');
  await expect(toggle).toHaveCSS('height', '24px');
  await toggle.hover();
  await expect
    .poll(() =>
      parentItem
        .locator(':scope > .swan-sidebar-doc')
        .evaluate((element) => getComputedStyle(element).backgroundColor),
    )
    .toBe('rgb(238, 240, 241)');
  await expect
    .poll(() => toggle.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe('rgb(223, 228, 232)');
  await expect
    .poll(() => toggle.evaluate((element) => getComputedStyle(element.querySelector('svg')!).color))
    .toBe('rgb(24, 32, 42)');
  await parentItem.getByRole('button', { name: '展开子文档' }).click();
  const childIcon = await page
    .locator('.swan-sidebar-doc-item')
    .filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: /^对齐子项$/,
      }),
    })
    .locator('.swan-sidebar-doc-icon')
    .boundingBox();
  expect(childIcon).not.toBeNull();
  expect(childIcon!.x - parentIcon!.x).toBe(25);
});

test('dragging a document uses Yuque-style blue outline and neutral drop surface', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const documentResponse = await page.context().request.post('/api/documents', {
    data: { title: '拖拽视觉文档', folderId: null },
  });
  expect(documentResponse.status()).toBe(201);
  const folderResponse = await page.context().request.post('/api/folders', {
    data: { name: '拖拽目标分组', parentId: null },
  });
  expect(folderResponse.status()).toBe(201);
  const targetDocumentResponse = await page.context().request.post('/api/documents', {
    data: { title: '拖拽目标文档', folderId: null },
  });
  expect(targetDocumentResponse.status()).toBe(201);

  await page.goto('/docs');
  const source = page
    .locator('.swan-sidebar-root-documents .swan-sidebar-doc')
    .filter({ hasText: '拖拽视觉文档' })
    .first();
  const targetItem = page
    .locator('.swan-folder-item')
    .filter({ has: page.locator('.swan-folder-row', { hasText: '拖拽目标分组' }) })
    .first();
  const sourceBox = await source.boundingBox();
  const targetBox = await targetItem.boundingBox();
  const targetDocument = page
    .locator('.swan-sidebar-root-documents .swan-sidebar-doc')
    .filter({ hasText: '拖拽目标文档' })
    .first();
  const targetDocumentBox = await targetDocument.boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(targetBox).not.toBeNull();
  expect(targetDocumentBox).not.toBeNull();
  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    targetDocumentBox!.x + targetDocumentBox!.width / 2,
    targetDocumentBox!.y + 4,
    {
      steps: 12,
    },
  );
  const indicator = targetDocument.locator('..').locator('.swan-doc-drop-indicator');
  await expect(indicator).toHaveClass(/is-before/);
  await expect(indicator.locator('.swan-doc-drop-arrow')).toHaveCount(1);
  const indicatorStyle = await indicator.evaluate((element) => {
    const line = element.querySelector<HTMLElement>('.swan-doc-drop-line');
    const arrow = element.querySelector<HTMLElement>('.swan-doc-drop-arrow');
    return {
      lineHeight: line ? getComputedStyle(line).height : '',
      lineBackground: line ? getComputedStyle(line).backgroundColor : '',
      arrowColor: arrow ? getComputedStyle(arrow).borderLeftColor : '',
    };
  });
  expect(indicatorStyle.lineHeight).toBe('1.5px');
  expect(indicatorStyle.lineBackground).toBe('rgb(47, 142, 244)');
  expect(indicatorStyle.arrowColor).toBe('rgb(47, 142, 244)');
  await page.mouse.move(targetBox!.x + targetBox!.width / 2, targetBox!.y + targetBox!.height / 2, {
    steps: 12,
  });
  await expect(targetItem).toHaveClass(/is-drop-target/);
  await expect
    .poll(() => targetItem.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe('rgb(238, 240, 241)');
  const targetStyle = await targetItem.evaluate((element) => {
    const style = getComputedStyle(element);
    return { boxShadow: style.boxShadow, color: style.color };
  });
  expect(targetStyle.boxShadow).toContain('rgb(47, 142, 244)');
  expect(targetStyle.color).not.toBe('rgb(47, 111, 232)');
  expect(
    Number(await source.evaluate((element) => getComputedStyle(element).opacity)),
  ).toBeLessThan(0.4);
  const moved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname.endsWith('/folder'),
  );
  await page.mouse.up();
  expect((await moved).status()).toBe(200);
});

test('drag targets clear between rows, expanded documents accept inside drops and collapsed ones auto-expand', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const createDocument = async (title: string, parentId: string | null = null) => {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null, parentId },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as { id: string; title: string };
  };
  const parent = await createDocument('可展开父文档');
  await createDocument('父文档子项', parent.id);
  const sourceDocument = await createDocument('拖拽源文档');
  const autoParent = await createDocument('自动展开父文档');
  await createDocument('自动展开子项', autoParent.id);
  const autoSource = await createDocument('自动展开源');

  await page.goto('/docs');
  const rowByTitle = (title: string) =>
    page.locator('.swan-sidebar-doc-item').filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: new RegExp(`^${title}$`),
      }),
    });
  const parentItem = rowByTitle('可展开父文档');
  await parentItem.getByRole('button', { name: '展开子文档' }).click();
  await expect(parentItem).toHaveClass(/is-expanded/);
  const source = rowByTitle('拖拽源文档').locator(':scope > .swan-sidebar-doc');
  const sourceBox = await source.boundingBox();
  expect(sourceBox).not.toBeNull();

  let patchRequests = 0;
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().includes('/folder')) patchRequests += 1;
  });
  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    sourceBox!.x + sourceBox!.width / 2 + 12,
    sourceBox!.y + sourceBox!.height / 2,
    {
      steps: 6,
    },
  );
  await expect(page.locator('.swan-doc-drop-indicator')).toHaveCount(0);
  await expect(page.locator('.swan-sidebar-root-documents.is-drop-target')).toHaveCount(0);
  await page.mouse.up();
  await page.waitForTimeout(200);
  expect(patchRequests).toBe(0);

  const parentRow = parentItem.locator(':scope > .swan-sidebar-doc');
  const parentBox = await parentRow.boundingBox();
  expect(parentBox).not.toBeNull();
  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(parentBox!.x + parentBox!.width / 2, parentBox!.y + parentBox!.height / 2, {
    steps: 12,
  });
  await expect(parentItem).toHaveClass(/is-drop-inside/);
  expect(await parentRow.evaluate((element) => getComputedStyle(element).boxShadow)).toContain(
    'rgb(47, 142, 244)',
  );
  await expect(page.locator('.swan-doc-drop-indicator')).toHaveCount(0);

  const rootHeadBox = await page.locator('.swan-sidebar-section-head').boundingBox();
  expect(rootHeadBox).not.toBeNull();
  await page.mouse.move(
    rootHeadBox!.x + rootHeadBox!.width / 2,
    rootHeadBox!.y + rootHeadBox!.height / 2,
    {
      steps: 12,
    },
  );
  // 源文档本来就在根目录，拖到标题不应再出现根落点或底部横线。
  await expect(page.locator('.swan-root-drop-indicator')).toHaveCount(0);
  await expect(page.locator('.swan-doc-drop-indicator')).toHaveCount(0);
  await expect(parentItem).not.toHaveClass(/is-drop-inside/);
  await page.mouse.move(parentBox!.x + parentBox!.width / 2, parentBox!.y + parentBox!.height / 2, {
    steps: 12,
  });
  await expect(page.locator('.swan-doc-drop-indicator')).toHaveCount(0);
  await expect(parentItem).toHaveClass(/is-drop-inside/);
  const movedIntoParent = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/documents/${sourceDocument.id}/folder`,
  );
  await page.mouse.up();
  const movedIntoParentResponse = await movedIntoParent;
  expect(movedIntoParentResponse.status()).toBe(200);
  expect(movedIntoParentResponse.request().postDataJSON()).toMatchObject({ parentId: parent.id });

  const autoParentItem = rowByTitle('自动展开父文档');
  await expect(autoParentItem).not.toHaveClass(/is-expanded/);
  const autoSourceBox = await rowByTitle('自动展开源')
    .locator(':scope > .swan-sidebar-doc')
    .boundingBox();
  const autoParentBox = await autoParentItem.locator(':scope > .swan-sidebar-doc').boundingBox();
  expect(autoSourceBox).not.toBeNull();
  expect(autoParentBox).not.toBeNull();
  await page.mouse.move(
    autoSourceBox!.x + autoSourceBox!.width / 2,
    autoSourceBox!.y + autoSourceBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    autoParentBox!.x + autoParentBox!.width / 2,
    autoParentBox!.y + autoParentBox!.height / 2,
    { steps: 12 },
  );
  await expect(autoParentItem).toHaveClass(/is-drop-inside/);
  await expect(autoParentItem.getByRole('button', { name: '收起子文档' })).toBeVisible({
    timeout: 2000,
  });
  const movedIntoAutoParent = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/documents/${autoSource.id}/folder`,
  );
  await page.mouse.up();
  const movedIntoAutoParentResponse = await movedIntoAutoParent;
  expect(movedIntoAutoParentResponse.status()).toBe(200);
  expect(movedIntoAutoParentResponse.request().postDataJSON()).toMatchObject({
    parentId: autoParent.id,
  });
});

test('dragging shifts rows live around the placeholder and settles the floating row on drop', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  for (const title of ['占位拖拽一', '占位拖拽二', '占位拖拽三', '占位拖拽四']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
  }
  await page.goto('/docs');
  const itemByTitle = (title: string) =>
    page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item').filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: new RegExp(`^${title}$`),
      }),
    });
  const sourceItem = itemByTitle('占位拖拽一');
  const source = sourceItem.locator(':scope > .swan-sidebar-doc');
  const target = itemByTitle('占位拖拽三').locator(':scope > .swan-sidebar-doc');
  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(targetBox).not.toBeNull();
  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox!.x + targetBox!.width / 2, targetBox!.y + targetBox!.height - 4, {
    steps: 15,
  });
  await expect(page.locator('.swan-doc-drop-indicator.is-after')).toHaveCount(1);
  await expect(sourceItem).toHaveClass(/is-placeholder/);
  const movingItem = itemByTitle('占位拖拽二');
  expect(await movingItem.evaluate((element) => (element as HTMLElement).style.transform)).toBe(
    'translate3d(0px, 34px, 0px)',
  );
  await expect(movingItem).toHaveCSS('transition', /transform 0\.18s/);
  const follower = page.locator('.swan-drag-follower');
  await expect(follower).toHaveCount(1);
  const followerBox = await follower.boundingBox();
  expect(followerBox).not.toBeNull();
  expect(followerBox!.x).toBe(sourceBox!.x);
  expect(followerBox!.y).toBeLessThan(sourceBox!.y);
  await page.mouse.up();
  await expect(follower).toHaveCount(1);
  expect(await follower.evaluate((element) => (element as HTMLElement).style.transition)).toContain(
    'transform 160ms',
  );
  await expect(follower).toHaveCount(0, { timeout: 1500 });
  await expect
    .poll(async () =>
      page
        .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item .swan-sidebar-doc-title')
        .allTextContents(),
    )
    .toEqual(['占位拖拽四', '占位拖拽三', '占位拖拽一', '占位拖拽二']);
  expect(await sourceItem.evaluate((element) => (element as HTMLElement).style.transform)).toBe('');
  await expect(sourceItem).not.toHaveClass(/is-placeholder/);
});

test('moving back to the source row or row gaps does not leave a stale bottom indicator', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  for (const title of ['残留一', '残留二', '残留三', '残留四']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
  }
  await page.goto('/docs');
  const itemByTitle = (title: string) =>
    page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item').filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: new RegExp(`^${title}$`),
      }),
    });
  const sourceItem = itemByTitle('残留一');
  const source = sourceItem.locator(':scope > .swan-sidebar-doc');
  const target = itemByTitle('残留三').locator(':scope > .swan-sidebar-doc');
  const nextItem = itemByTitle('残留二').locator(':scope > .swan-sidebar-doc');
  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(targetBox).not.toBeNull();
  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox!.x + targetBox!.width / 2, targetBox!.y + targetBox!.height - 4, {
    steps: 15,
  });
  await expect(page.locator('.swan-doc-drop-indicator.is-after')).toHaveCount(1);
  await expect(sourceItem).toHaveClass(/is-placeholder/);

  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2, {
    steps: 15,
  });
  await expect(page.locator('.swan-doc-drop-indicator')).toHaveCount(0);
  await expect(page.locator('.swan-root-drop-indicator')).toHaveCount(0);
  await expect(sourceItem).not.toHaveClass(/is-placeholder/);
  for (const title of ['残留二', '残留三', '残留四']) {
    expect(
      await itemByTitle(title).evaluate((element) => (element as HTMLElement).style.transform),
    ).toBe('');
  }

  const nextBox = await nextItem.boundingBox();
  expect(nextBox).not.toBeNull();
  await page.mouse.move(
    targetBox!.x + targetBox!.width / 2,
    (targetBox!.y + targetBox!.height + nextBox!.y) / 2,
    { steps: 10 },
  );
  await expect(page.locator('.swan-root-drop-indicator')).toHaveCount(0);
  const rootHeadBox = await page.locator('.swan-sidebar-section-head').boundingBox();
  expect(rootHeadBox).not.toBeNull();
  await page.mouse.move(
    rootHeadBox!.x + rootHeadBox!.width / 2,
    rootHeadBox!.y + rootHeadBox!.height / 2,
    { steps: 10 },
  );
  await expect(page.locator('.swan-doc-drop-indicator')).toHaveCount(0);
  await expect(page.locator('.swan-root-drop-indicator')).toHaveCount(0);
  await page.mouse.up();
});

test('nested document dragged to the root heading shows the top indicator and moves to root', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const parentResponse = await page.context().request.post('/api/documents', {
    data: { title: '根投放父文档', folderId: null },
  });
  expect(parentResponse.status()).toBe(201);
  const parent = (await parentResponse.json()) as { id: string };
  const childResponse = await page.context().request.post('/api/documents', {
    data: { title: '根投放子文档', folderId: null, parentId: parent.id },
  });
  expect(childResponse.status()).toBe(201);
  const child = (await childResponse.json()) as { id: string };

  await page.goto('/docs');
  const rowByTitle = (title: string) =>
    page.locator('.swan-sidebar-doc-item').filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: new RegExp(`^${title}$`),
      }),
    });
  const parentItem = rowByTitle('根投放父文档');
  await parentItem.getByRole('button', { name: '展开子文档' }).click();
  const source = rowByTitle('根投放子文档').locator(':scope > .swan-sidebar-doc');
  const sourceBox = await source.boundingBox();
  const headBox = await page.locator('.swan-sidebar-section-head').boundingBox();
  const parentBox = await parentItem.locator(':scope > .swan-sidebar-doc').boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(headBox).not.toBeNull();
  expect(parentBox).not.toBeNull();
  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(headBox!.x + headBox!.width / 2, headBox!.y + headBox!.height / 2, {
    steps: 12,
  });
  const indicator = page.locator('.swan-root-drop-indicator.is-top');
  await expect(indicator).toHaveCount(1);
  await expect(page.locator('.swan-doc-drop-indicator')).toHaveCount(1);
  const indicatorBox = await indicator.boundingBox();
  expect(indicatorBox).not.toBeNull();
  expect(indicatorBox!.y).toBeLessThan(parentBox!.y + 2);
  const moved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/documents/${child.id}/folder`,
  );
  await page.mouse.up();
  const movedResponse = await moved;
  expect(movedResponse.status()).toBe(200);
  expect(movedResponse.request().postDataJSON()).toMatchObject({ folderId: null, parentId: null });
  await expect
    .poll(() =>
      page
        .locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item .swan-sidebar-doc-title')
        .allTextContents(),
    )
    .toContain('根投放子文档');
});

test('pointer staying in the opened placeholder gap keeps one stable target and drops correctly', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  let sourceId = '';
  for (const title of ['抖动四', '抖动三', '抖动二', '抖动一']) {
    const response = await page.context().request.post('/api/documents', {
      data: { title, folderId: null },
    });
    expect(response.status()).toBe(201);
    if (title === '抖动四') sourceId = ((await response.json()) as { id: string }).id;
  }
  await page.goto('/docs');
  const itemByTitle = (title: string) =>
    page.locator('.swan-sidebar-root-documents > .swan-sidebar-doc-item').filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: new RegExp(`^${title}$`),
      }),
    });
  const sourceItem = itemByTitle('抖动四');
  const sourceBox = await sourceItem.locator(':scope > .swan-sidebar-doc').boundingBox();
  const firstBox = await itemByTitle('抖动一').locator(':scope > .swan-sidebar-doc').boundingBox();
  const secondBox = await itemByTitle('抖动二').locator(':scope > .swan-sidebar-doc').boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(firstBox).not.toBeNull();
  expect(secondBox).not.toBeNull();
  const gapY = (firstBox!.y + firstBox!.height + secondBox!.y) / 2;
  const x = sourceBox!.x + sourceBox!.width / 2;
  await page.mouse.move(x, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, gapY, { steps: 20 });
  await expect(page.locator('.swan-doc-drop-indicator.is-before')).toHaveCount(1);
  await expect(sourceItem).toHaveClass(/is-placeholder/);
  const secondItem = itemByTitle('抖动二');
  expect(await secondItem.evaluate((element) => (element as HTMLElement).style.transform)).toBe(
    'translate3d(0px, 34px, 0px)',
  );

  for (let index = 0; index < 12; index += 1) {
    await page.mouse.move(x, gapY + (index % 2 === 0 ? -0.7 : 0.7));
    await page.waitForTimeout(20);
    const stable = await page.evaluate(() => ({
      indicators: document.querySelectorAll('.swan-doc-drop-indicator').length,
      placeholder: Boolean(document.querySelector('.swan-sidebar-doc-item.is-placeholder')),
      transform:
        document.querySelector<HTMLElement>(
          '.swan-sidebar-root-documents > .swan-sidebar-doc-item:nth-child(2)',
        )?.style.transform ?? '',
    }));
    expect(stable).toEqual({
      indicators: 1,
      placeholder: true,
      transform: 'translate3d(0px, 34px, 0px)',
    });
  }

  const reordered = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/documents/${sourceId}/order`,
  );
  await page.mouse.up();
  expect((await reordered).status()).toBe(200);
  await expect
    .poll(() =>
      page.locator('.swan-sidebar-root-documents .swan-sidebar-doc-title').allTextContents(),
    )
    .toEqual(['抖动一', '抖动四', '抖动二', '抖动三']);
});

test('dragging a nested child above its sibling stays stable and settles optimistically on release', async ({
  page,
}) => {
  await isolateClient(page);
  await registerByApi(page);
  const parentResponse = await page.context().request.post('/api/documents', {
    data: { title: '吃饭', folderId: null },
  });
  expect(parentResponse.status()).toBe(201);
  const parent = (await parentResponse.json()) as { id: string };
  const otherResponse = await page.context().request.post('/api/documents', {
    data: { title: '其他', folderId: null },
  });
  expect(otherResponse.status()).toBe(201);
  const sourceResponse = await page.context().request.post('/api/documents', {
    data: { title: '无标题文档', folderId: null, parentId: parent.id },
  });
  expect(sourceResponse.status()).toBe(201);
  const source = (await sourceResponse.json()) as { id: string };
  const hhhResponse = await page.context().request.post('/api/documents', {
    data: { title: 'hhh', folderId: null, parentId: parent.id },
  });
  expect(hhhResponse.status()).toBe(201);

  await page.goto('/docs');
  const itemByTitle = (title: string) =>
    page.locator('.swan-sidebar-doc-item').filter({
      has: page.locator(':scope > .swan-sidebar-doc .swan-sidebar-doc-title', {
        hasText: new RegExp(`^${title}$`),
      }),
    });
  const parentItem = itemByTitle('吃饭').first();
  await parentItem.getByRole('button', { name: '展开子文档' }).click();
  const sourceItem = itemByTitle('无标题文档').first();
  const sourceRow = sourceItem.locator(':scope > .swan-sidebar-doc');
  const hhhItem = itemByTitle('hhh').first();
  const hhhRow = hhhItem.locator(':scope > .swan-sidebar-doc');
  const sourceBox = await sourceRow.boundingBox();
  const hhhBox = await hhhRow.boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(hhhBox).not.toBeNull();
  const x = sourceBox!.x + sourceBox!.width / 2;
  const targetY = hhhBox!.y + 8;
  await page.mouse.move(x, sourceBox!.y + sourceBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, targetY, { steps: 20 });
  await page.mouse.move(x, targetY - 0.7);
  await expect(page.locator('.swan-doc-drop-indicator.is-before')).toHaveCount(1);
  await expect(sourceItem).toHaveClass(/is-placeholder/);
  expect(await hhhItem.evaluate((element) => (element as HTMLElement).style.transform)).toBe(
    'translate3d(0px, 34px, 0px)',
  );
  for (let index = 0; index < 14; index += 1) {
    await page.mouse.move(x, targetY + (index % 2 === 0 ? -0.7 : 0.7));
    await page.waitForTimeout(20);
    const stable = await page.evaluate(() => ({
      indicators: document.querySelectorAll('.swan-doc-drop-indicator').length,
      rootTarget: Boolean(document.querySelector('.swan-sidebar-root-documents.is-drop-target')),
      rootIndicator: document.querySelectorAll('.swan-root-drop-indicator').length,
      placeholder: Boolean(document.querySelector('.swan-sidebar-doc-item.is-placeholder')),
      transform:
        [...document.querySelectorAll<HTMLElement>('.swan-sidebar-doc-item')].find(
          (element) =>
            element.querySelector(':scope > .swan-sidebar-doc .swan-sidebar-doc-title')
              ?.textContent === 'hhh',
        )?.style.transform ?? '',
    }));
    expect(stable).toEqual({
      indicators: 1,
      rootTarget: false,
      rootIndicator: 0,
      placeholder: true,
      transform: 'translate3d(0px, 34px, 0px)',
    });
  }

  const reordered = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/documents/${source.id}/order`,
  );
  await page.mouse.up();
  await page.waitForFunction(
    () =>
      [
        ...document.querySelectorAll(
          '.swan-document-children > .swan-sidebar-doc-item > .swan-sidebar-doc .swan-sidebar-doc-title',
        ),
      ]
        .map((element) => element.textContent)
        .join('|') === '无标题文档|hhh',
    undefined,
    { polling: 'raf' },
  );
  // 列表已经乐观落位，浮层只是独立的滑入淡出动画，不再阻塞等待。
  await expect(page.locator('.swan-drag-follower')).toHaveCount(1);
  await expect(page.locator('.swan-drag-follower')).toHaveCount(0, { timeout: 1500 });
  expect((await reordered).status()).toBe(200);
});
