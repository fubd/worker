import { expect, test } from '@playwright/test';

import { createDocumentFromSidebar, isolateClient, registerByApi } from './workspace-helpers';

test('docs first paint uses the persisted collapsed sidebar before hydration', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'swan:sidebar-layout',
      JSON.stringify({ collapsed: true, width: 340 }),
    );
  });

  let releaseMainScript = () => {};
  const mainScriptGate = new Promise<void>((resolve) => {
    releaseMainScript = resolve;
  });
  let interceptedMainScript = false;
  await page.route(/\/static\/js\/index\.[a-z0-9]+\.mjs$/, async (route) => {
    interceptedMainScript = true;
    await mainScriptGate;
    await route.continue();
  });

  await page.goto('/docs', { waitUntil: 'commit' });
  try {
    const sidebar = page.locator('.swan-sidebar-bootstrap');
    await expect(sidebar).toBeAttached();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.swanSidebarCollapsed))
      .toBe('true');
    await expect.poll(async () => (await sidebar.boundingBox())?.width ?? Infinity).toBeLessThan(1);
    await expect(sidebar.locator('.swan-sidebar-nav')).toBeHidden();
    await expect(sidebar.locator('.swan-documents-panel')).toBeHidden();
    await expect(sidebar.locator('.swan-sidebar-layout-toggle')).toBeVisible();
    expect(interceptedMainScript).toBe(true);
  } finally {
    releaseMainScript();
  }
  await page.waitForLoadState('load');
});

test('desktop sidebar collapses without moving the editor and expands on demand', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await isolateClient(page);
  await registerByApi(page);
  await page.goto('/docs');
  await createDocumentFromSidebar(page);
  await expect(page.getByRole('textbox', { name: '文档正文' })).toBeVisible();
  await expect(page.locator('.swan-sidebar-doc time')).toHaveCount(0);
  await expect(page.locator('.swan-editor-submeta')).toBeVisible();

  const workspace = page.locator('.swan-workspace');
  const sidebar = page.locator('.swan-sidebar');
  const navigationRail = sidebar.locator('.swan-navigation-rail');
  const documentsPanel = sidebar.locator('.swan-documents-panel');
  const main = page.locator('.swan-workspace-main');
  const createButton = documentsPanel.locator('.swan-sidebar-create-main');
  const searchButton = documentsPanel.getByRole('button', { name: '搜索或跳转' });
  const editorPage = page.locator('.swan-editor-page');
  const editorStage = page.locator('.swan-editor-stage');
  const collapseButton = page.getByRole('button', { name: '收起文档列表' });
  const expandedEditorWidth = (await editorPage.boundingBox())?.width ?? 0;
  const sidebarBox = await sidebar.boundingBox();
  const expandedToggleBox = await collapseButton.boundingBox();
  expect(sidebarBox).not.toBeNull();
  expect(expandedToggleBox).not.toBeNull();
  expect((expandedToggleBox?.x ?? 0) + (expandedToggleBox?.width ?? 0) / 2).toBeCloseTo(
    (sidebarBox?.x ?? 0) + (sidebarBox?.width ?? 0),
    0,
  );
  const avatar = page.locator('.swan-sidebar-user-avatar');
  await expect.poll(async () => (await avatar.boundingBox())?.width ?? 0).toBeCloseTo(32, 0);
  await expect.poll(async () => (await avatar.boundingBox())?.height ?? 0).toBeCloseTo(32, 0);
  await expect.poll(async () => (await searchButton.boundingBox())?.width ?? 0).toBeGreaterThan(90);
  await expect.poll(async () => (await searchButton.boundingBox())?.height ?? 0).toBeCloseTo(36, 0);
  await expect(navigationRail.getByRole('button', { name: '搜索文档' })).toHaveCount(0);
  await expect(navigationRail.locator('.swan-sidebar-create-main')).toHaveCount(0);
  await expect(
    documentsPanel.locator('.swan-sidebar-section-head .swan-sidebar-create-main'),
  ).toHaveCount(0);
  await expect(
    documentsPanel.locator('.swan-sidebar-toolbar .swan-sidebar-create-main'),
  ).toHaveCount(1);
  await expect
    .poll(async () => (await createButton.boundingBox())?.width ?? 0)
    .toBeGreaterThanOrEqual(72);
  await expect.poll(async () => (await createButton.boundingBox())?.height ?? 0).toBeCloseTo(36, 0);
  await expect
    .poll(async () => (await sidebar.locator('.swan-sidebar-brand-mark').boundingBox())?.width ?? 0)
    .toBeCloseTo(30, 0);
  await expect
    .poll(() => collapseButton.evaluate((element) => getComputedStyle(element).opacity))
    .toBe('0');
  await collapseButton.hover();
  await expect
    .poll(() => collapseButton.evaluate((element) => getComputedStyle(element).opacity))
    .toBe('1');

  await collapseButton.click();
  await expect(workspace).toHaveClass(/is-sidebar-collapsed/);
  await expect.poll(async () => (await sidebar.boundingBox())?.width ?? 0).toBeLessThan(1);
  await expect(navigationRail).toBeHidden();
  await expect(documentsPanel).toBeHidden();
  await expect.poll(async () => (await main.boundingBox())?.x ?? 0).toBeCloseTo(0, 0);
  const collapsedMainX = (await main.boundingBox())?.x ?? 0;
  await expect
    .poll(async () => (await page.getByRole('button', { name: '展开文档列表' }).boundingBox())?.x)
    .toBeCloseTo(0, 0);
  await expect
    .poll(async () => (await editorPage.boundingBox())?.width ?? 0)
    .toBeGreaterThan(expandedEditorWidth + 100);
  await expect
    .poll(async () => {
      const mainBox = await main.boundingBox();
      const stageBox = await editorStage.boundingBox();
      if (!mainBox || !stageBox) return Number.POSITIVE_INFINITY;
      return Math.min(
        stageBox.x - mainBox.x,
        mainBox.x + mainBox.width - stageBox.x - stageBox.width,
      );
    })
    .toBeLessThan(120);
  await expect
    .poll(async () => {
      const mainBox = await main.boundingBox();
      const pageBox = await editorPage.boundingBox();
      if (!mainBox || !pageBox) return Number.POSITIVE_INFINITY;
      return Math.max(pageBox.x - mainBox.x, mainBox.x + mainBox.width - pageBox.x - pageBox.width);
    })
    .toBeLessThan(180);
  await expect
    .poll(() => avatar.evaluate((element) => getComputedStyle(element).borderTopWidth))
    .toBe('0px');
  await expect
    .poll(() => avatar.evaluate((element) => getComputedStyle(element).boxShadow))
    .toBe('none');

  await page.goto('/docs?view=recent');
  await expect(workspace).toHaveClass(/is-sidebar-collapsed/);
  await expect(documentsPanel).toBeHidden();
  await expect.poll(async () => (await sidebar.boundingBox())?.width ?? 0).toBeLessThan(1);
  expect(Math.abs(((await main.boundingBox())?.x ?? 0) - collapsedMainX)).toBeLessThanOrEqual(1);

  const expandButton = page.getByRole('button', { name: '展开文档列表' });
  await expect(expandButton).toBeVisible();
  await expect.poll(async () => (await sidebar.boundingBox())?.width ?? 0).toBeLessThan(1);

  await expandButton.click();
  await expect(workspace).not.toHaveClass(/is-sidebar-collapsed/);
  await expect(navigationRail).toBeVisible();
  await expect(documentsPanel).toBeVisible();
  await expect.poll(async () => (await main.boundingBox())?.x ?? 0).toBeCloseTo(368, 0);
  await expect
    .poll(() => avatar.evaluate((element) => getComputedStyle(element).borderTopWidth))
    .toBe('0px');

  const resizer = page.getByRole('separator', { name: '调整侧栏宽度' });
  await resizer.focus();
  const initialWidth = Number(await resizer.getAttribute('aria-valuenow'));
  await resizer.press('ArrowRight');
  await expect(resizer).toHaveAttribute('aria-valuenow', String(initialWidth + 16));
  await expect
    .poll(() =>
      page.evaluate(() => {
        const value = JSON.parse(window.localStorage.getItem('swan:sidebar-layout') ?? '{}') as {
          width?: number;
        };
        return value.width;
      }),
    )
    .toBe(initialWidth + 16);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(resizer).toHaveAttribute('aria-valuenow', String(initialWidth + 16));

  await page.reload();
  await expect(page.getByRole('separator', { name: '调整侧栏宽度' })).toHaveAttribute(
    'aria-valuenow',
    String(initialWidth + 16),
  );
});

test('document outline releases unused space when empty or collapsed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await isolateClient(page);
  await registerByApi(page);
  await page.goto('/docs');
  await createDocumentFromSidebar(page);

  const editor = page.getByRole('textbox', { name: '文档正文' });
  const editorPage = page.locator('.swan-editor-page');
  await expect(editor).toBeVisible();
  const emptyOutlineWidth = (await editorPage.boundingBox())?.width ?? 0;
  await expect(page.locator('.swan-document-outline')).toHaveCount(0);

  await editor.fill('一级标题');
  await page.getByRole('button', { name: 'H1', exact: true }).click();
  const outline = page.locator('.swan-document-outline');
  await expect(outline).toBeVisible();
  await expect(outline.getByRole('button', { name: '一级标题' })).toBeVisible();
  // 新建的单人文档不建立 WebSocket，编辑走 REST 保存。
  await expect(page.locator('.swan-editor-canvas')).toHaveAttribute(
    'data-collaboration-state',
    'disabled',
  );
  const pageBox = await editorPage.boundingBox();
  const outlineBox = await outline.boundingBox();
  expect(pageBox).not.toBeNull();
  expect(outlineBox).not.toBeNull();
  if (pageBox && outlineBox) {
    expect(outlineBox.x - (pageBox.x + pageBox.width)).toBeGreaterThanOrEqual(24);
  }
  await expect
    .poll(async () => (await editorPage.boundingBox())?.width ?? 0)
    .toBeLessThan(emptyOutlineWidth);
  const expandedOutlineWidth = (await editorPage.boundingBox())?.width ?? 0;

  await page.getByRole('button', { name: '收起文档大纲' }).click();
  await expect
    .poll(async () => (await editorPage.boundingBox())?.width ?? 0)
    .toBeGreaterThan(expandedOutlineWidth);
  await expect(outline.getByRole('button', { name: '展开文档大纲' })).toBeVisible();
});
