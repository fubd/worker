import { expect, test, type Page } from '@playwright/test';

import { isolateClient, registerByApi } from './workspace-helpers';

const delay = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function expectNoSkeleton(page: Page) {
  await expect(page.locator('.swan-skeleton-bar')).toHaveCount(0);
  await expect(page.locator('.swan-loading-surface')).toHaveCount(0);
}

test('account entry keeps a stable shell while auth resolves', async ({ page }) => {
  await isolateClient(page);
  const { username } = await registerByApi(page);
  await page.route('**/api/auth/me', async (route) => {
    await delay(1_000);
    await route.continue();
  });

  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: '账号设置' })).toBeVisible();
  await expectNoSkeleton(page);
  await expect(page.getByRole('heading', { name: username })).toBeVisible();
});

test('docs entry shows stable navigation while workspace data resolves', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  let workspaceRequests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/workspace') workspaceRequests += 1;
  });
  let releaseWorkspace = () => {};
  const workspaceGate = new Promise<void>((resolve) => {
    releaseWorkspace = resolve;
  });
  await page.route('**/api/workspace*', async (route) => {
    await workspaceGate;
    await route.continue();
  });

  await page.goto('/docs', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('navigation', { name: '文档视图' })).toBeVisible();
  if (!process.env.PLAYWRIGHT_PRODUCTION_PROXY) {
    await expect(page.locator('.swan-skeleton-bar').first()).toBeVisible();
  }
  releaseWorkspace();
  await expect(page.locator('.swan-sidebar-user')).toBeVisible();
  await expectNoSkeleton(page);
  expect(workspaceRequests).toBe(1);
});

test('docs entry keeps the skeleton until the editor can render', async ({ page }) => {
  await isolateClient(page);
  await registerByApi(page);
  const title = `快速加载 ${Date.now()}`;
  const created = await page.context().request.post('/api/documents', {
    data: { title, folderId: null },
  });
  expect(created.ok()).toBe(true);
  const documentId = ((await created.json()) as { id: string }).id;

  await page.addInitScript(() => {
    const state = {
      blankMainSeen: false,
      blankCanvasSeen: false,
      emptyStateSeen: false,
      skeletonSeen: false,
      done: false,
    };
    Object.assign(window, { __docsLoadingState: state });
    let editorFrames = 0;
    let frames = 0;
    const record = () => {
      const root = document.getElementById('root');
      if (!root || root.childElementCount === 0) return false;

      const skeleton = root.querySelector(
        '.swan-document-loading, .swan-document-skeleton, .swan-skeleton-bar',
      );
      const empty = root.querySelector('.swan-workspace-empty');
      const editor = root.querySelector('.swan-editor-page:not(.swan-document-skeleton)');
      const main = root.querySelector('.swan-workspace-main');
      const canvases = [...root.querySelectorAll('.swan-editor-canvas')];
      const blankCanvas = canvases.some(
        (canvas) =>
          !canvas.classList.contains('swan-document-loading') &&
          canvas.querySelector('.swan-editor-page') === null,
      );

      if (skeleton) state.skeletonSeen = true;
      if (empty) state.emptyStateSeen = true;
      if (blankCanvas) state.blankCanvasSeen = true;
      if (
        main &&
        !main.querySelector('.swan-document-loading, .swan-workspace-empty, .swan-editor-page')
      ) {
        state.blankMainSeen = true;
      }
      return editor !== null;
    };
    const tick = () => {
      editorFrames = record() ? editorFrames + 1 : 0;
      frames += 1;
      if (editorFrames >= 3 || frames >= 900) {
        state.done = true;
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  await page.route('**/static/js/async/document-editor*.mjs', async (route) => {
    await delay(700);
    await route.continue();
  });

  await page.goto(`/docs/${documentId}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(title).first()).toBeVisible();
  await page.waitForFunction(
    () => (window as { __docsLoadingState?: { done: boolean } }).__docsLoadingState?.done,
  );
  expect(
    await page.evaluate(
      () =>
        (
          window as {
            __docsLoadingState?: {
              blankMainSeen: boolean;
              blankCanvasSeen: boolean;
              emptyStateSeen: boolean;
              skeletonSeen: boolean;
            };
          }
        ).__docsLoadingState,
    ),
  ).toMatchObject({
    blankMainSeen: false,
    blankCanvasSeen: false,
    emptyStateSeen: false,
    skeletonSeen: true,
  });
  await expectNoSkeleton(page);
});

test('share entry uses a quiet status instead of a document skeleton', async ({ page }) => {
  await page.route('**/api/shares/*', async (route) => {
    await delay(1_000);
    await route.continue();
  });

  await page.goto('/share/AAAAAAAAAAAAAAAAAAAAAAAA', {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByText('正在打开分享文档')).toBeVisible();
  await expectNoSkeleton(page);
  await expect(page.getByText('这篇分享已经结束')).toBeVisible();
});
