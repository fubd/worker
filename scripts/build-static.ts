/**
 * Render public and private entry shells through the same React Router table
 * used by the browser. Authentication and document data load after hydration.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import {
  COLLAPSED_SIDEBAR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  DESKTOP_SIDEBAR_MIN_VIEWPORT,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  SIDEBAR_LAYOUT_STORAGE_KEY,
  WORKSPACE_MIN_CONTENT_WIDTH,
} from '../src/client/sidebar-layout';

type StaticRender = {
  html: string;
  styles: string;
  hydrationData: {
    loaderData: Record<string, unknown>;
    actionData: Record<string, unknown> | null;
  };
};

type ServerEntry = {
  renderStaticRoute(options: { path: string }): Promise<StaticRender>;
};

const DIST = 'dist';
const SERVER_ENTRY = resolve(DIST, 'server/server.mjs');
const HOME_ENTRY = resolve(DIST, 'server/home-html.mjs');
const HOME_RENDERED_ENTRY = resolve(DIST, 'server/home-html.txt');
type HomeServer = ServerEntry & {
  memberShell: string;
  visitorShell: string;
};

execFileSync(process.execPath, ['scripts/build-home-template.ts'], { stdio: 'inherit' });

function injectRender(template: string, render: StaticRender): string {
  if (!template.includes('<div id="root"></div>')) {
    throw new Error('browser template is missing <div id="root"></div>');
  }
  const hydrationJson = JSON.stringify(render.hydrationData)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  const withStyles = template.replace(
    '</head>',
    `${render.styles}\n  <script>window.__staticRouterHydrationData = ${hydrationJson};</script>\n  </head>`,
  );
  return withStyles.replace('<div id="root"></div>', `<div id="root">${render.html}</div>`);
}

function injectEditorPrefetch(html: string): string {
  const asyncDir = `${DIST}/static/js/async`;
  const files = readdirSync(asyncDir);
  const editorFiles = files.filter((file) =>
    /^document-editor(?:-vendor)?\.[a-z0-9]+\.mjs$/.test(file),
  );
  if (editorFiles.length !== 2) {
    throw new Error(`expected editor and vendor chunks, found ${editorFiles.join(', ')}`);
  }
  const links = editorFiles
    .sort((left, right) => Number(right.includes('-vendor')) - Number(left.includes('-vendor')))
    .map(
      (file) =>
        `  <link rel="prefetch" href="/static/js/async/${file}" as="script" fetchpriority="low">`,
    )
    .join('\n');
  return html.replace('</head>', `${links}\n</head>`);
}

function injectPageBootstrap(html: string, path: string): string {
  const sidebarLayoutBootstrap = `
    try {
      const stored = JSON.parse(localStorage.getItem(${JSON.stringify(SIDEBAR_LAYOUT_STORAGE_KEY)}) || 'null');
      const layoutViewport = innerWidth >= ${DESKTOP_SIDEBAR_MIN_VIEWPORT}
        ? innerWidth
        : ${MAX_SIDEBAR_WIDTH + COLLAPSED_SIDEBAR_WIDTH + WORKSPACE_MIN_CONTENT_WIDTH};
      const availableMax = Math.max(
        ${MIN_SIDEBAR_WIDTH},
        layoutViewport - ${COLLAPSED_SIDEBAR_WIDTH} - ${WORKSPACE_MIN_CONTENT_WIDTH}
      );
      const maxWidth = Math.min(${MAX_SIDEBAR_WIDTH}, availableMax);
      const width = Math.round(
        Math.min(maxWidth, Math.max(${MIN_SIDEBAR_WIDTH}, Number(stored?.width) || ${DEFAULT_SIDEBAR_WIDTH}))
      );
      const collapsed = stored?.collapsed === true;
      document.documentElement.dataset.swanSidebarCollapsed = String(collapsed);
      document.documentElement.style.setProperty(
        '--swan-sidebar-width',
        width + 'px'
      );
    } catch {
      document.documentElement.dataset.swanSidebarCollapsed = 'false';
      document.documentElement.style.setProperty(
        '--swan-sidebar-width',
        '${DEFAULT_SIDEBAR_WIDTH}px'
      );
    }`;
  const shared = `
    const start = (key, path) => {
      const response = fetch(path, {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        priority: 'high',
      });
      response.catch(() => undefined);
      window.__swanPageBootstrap = window.__swanPageBootstrap || {};
      window.__swanPageBootstrap[key] = { path, response };
    };`;
  let body = '';

  if (path === '/docs') {
    body = `
      ${sidebarLayoutBootstrap}
      ${shared}
      const pathname = location.pathname.replace(/\\/+$/, '') || '/';
      const params = new URLSearchParams(location.search);
      const rawView = params.get('view');
      const view = rawView === 'trash' || rawView === 'favorites' || rawView === 'recent'
        ? rawView
        : 'documents';
      const activeValue = view === 'trash'
        ? null
        : (pathname.match(/^\\/docs\\/([^/]+)\\/?$/) || [])[1];
      const activeId = activeValue && /^[A-Za-z0-9]{24}$/.test(activeValue)
        ? activeValue
        : null;
      const rawFolder = params.get('folder');
      const query = new URLSearchParams();
      if (activeId) query.set('activeId', activeId);
      if (view === 'documents') {
        if (rawFolder === 'unfiled') query.set('folder', 'unfiled');
        else if (rawFolder && /^[A-Za-z0-9]{24}$/.test(rawFolder)) query.set('folder', rawFolder);
      }
      const search = (params.get('q') || '').trim();
      if (search) query.set('q', search);
      if (view === 'favorites') query.set('favorite', '1');
      if (view === 'recent') query.set('recent', '1');
      query.set('sort', view === 'recent' ? 'activity' : 'manual');
      if (view === 'trash') query.set('trash', '1');
      start('workspace', '/api/workspace?' + query.toString());`;
  } else if (path === '/trash') {
    body = `
      ${shared}
      start('workspace', '/api/workspace?trash=1');
      start('account', '/api/account');`;
  } else if (path === '/account') {
    body = `
      ${shared}
      start('session', '/api/auth/me');
      start('account', '/api/account');`;
  } else if (path === '/login') {
    body = `
      ${shared}
      start('session', '/api/auth/me');`;
  } else if (path === '/share/preview') {
    body = `
      ${shared}
      const shareId = (location.pathname.match(/^\\/share\\/([^/]+)\\/?$/) || [])[1];
      if (shareId && /^[A-Za-z0-9]{24}$/.test(shareId)) {
        start('share', '/api/shares/' + shareId);
      }`;
  }

  if (!body) return html;
  if (!html.includes('<head>')) {
    throw new Error('browser template is missing <head>');
  }
  // Start the API request before the browser parses the inline design tokens and hydration data.
  return html.replace('<head>', `<head>\n  <script>${body}\n  </script>`);
}

if (!existsSync(`${DIST}/index.html`)) {
  throw new Error('dist/index.html is missing; run rsbuild build first');
}
if (!existsSync(SERVER_ENTRY)) {
  throw new Error('dist/server/server.mjs is missing; enable the Rsbuild node environment');
}
if (!existsSync(HOME_ENTRY)) {
  throw new Error('dist/server/home-html.mjs is missing; enable the Rsbuild node environment');
}

const indexHtml = `${DIST}/index.html`;
const template = readFileSync(indexHtml, 'utf8');
if (!template.includes('<div id="root"></div>')) {
  throw new Error('build-static requires the untouched Rsbuild template');
}
// Wrangler needs its assets directory before Vercel rewrites are assembled.
mkdirSync(`${DIST}/vercel`, { recursive: true });
const server = (await import(pathToFileURL(SERVER_ENTRY).href)) as ServerEntry;
const homeServer = (await import(pathToFileURL(HOME_ENTRY).href)) as HomeServer;
const memberMarker = '\n<!----yuyan-member-home---->\n';
const freshShell = (shell: string) =>
  shell.replace(' name="yuyan-home-auth"', ' name="yuyan-home-fresh-auth"');
writeFileSync(
  resolve(DIST, 'server/home-html-fresh.txt'),
  `${freshShell(homeServer.visitorShell)}${memberMarker}${freshShell(homeServer.memberShell)}`,
);
writeFileSync(
  HOME_RENDERED_ENTRY,
  `${homeServer.visitorShell}${memberMarker}${homeServer.memberShell}`,
);
const pages = [
  { path: '/', output: 'index.html' },
  { path: '/login', output: 'login.html' },
  { path: '/account', output: 'account.html' },
  { path: '/docs', output: 'docs.html' },
  { path: '/trash', output: 'trash.html' },
  { path: '/share/preview', output: 'share.html' },
] as const;

for (const page of pages) {
  const output = `${DIST}/${page.output}`;
  if (page.path === '/') {
    writeFileSync('dist/visitor.html', homeServer.visitorShell);
    writeFileSync('dist/member.html', homeServer.memberShell);
    writeFileSync(
      output,
      template.replace('<div id="root"></div>', `<div id="root">${homeServer.visitorShell}</div>`),
    );
  } else {
    const html = injectRender(template, await server.renderStaticRoute({ path: page.path }));
    const bootstrapped = injectPageBootstrap(html, page.path);
    writeFileSync(
      output,
      page.path === '/docs' ? injectEditorPrefetch(bootstrapped) : bootstrapped,
    );
  }
  console.log(`[static] wrote dist/${page.output} (${statSync(output).size} bytes)`);
}
