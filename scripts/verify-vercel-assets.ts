/**
 * Fail the build if the Vercel bundle still depends on an external static
 * origin or references a local static file that was not copied.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

import { SESSION_COOKIE } from '../src/worker/auth/session';

const OUT = 'dist/vercel';
const TEXT_EXTENSIONS = new Set(['.html', '.json', '.mjs', '.css', '.svg']);
const FORBIDDEN = ['aliyuncs.com', 'oss-cn-', 'cdn.npmmirror.com'];

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) files.push(...walk(path));
    else files.push(path);
  }
  return files;
}

if (!existsSync(`${OUT}/static`)) {
  throw new Error('Vercel bundle is missing static/');
}
if (existsSync(`${OUT}/index.html`)) {
  throw new Error('Vercel bundle must not ship a static / index.html; it bypasses cookie rewrites');
}

const homeHtml = readFileSync(`${OUT}/visitor.html`, 'utf8');
const memberHtml = readFileSync(`${OUT}/member.html`, 'utf8');
if (!homeHtml.includes('开始写作') || !memberHtml.includes('进入文档')) {
  throw new Error('homepage variants do not contain the resolved action');
}
for (const html of [homeHtml, memberHtml]) {
  if (
    !html.includes('swan-home-hero') ||
    !html.includes('让文字') ||
    !html.includes('name="yuyan-build"')
  ) {
    throw new Error('/ is missing its complete public homepage');
  }
  if (/<script\b/i.test(html) || /<link\b[^>]*rel=["']stylesheet["']/i.test(html)) {
    throw new Error('/ must remain a static HTML response without runtime scripts or external CSS');
  }
  if (!/<style>[\s\S]*swan-home-hero[\s\S]*<\/style>/i.test(html)) {
    throw new Error('/ must inline the public home CSS');
  }
}

const loginHtml = readFileSync(`${OUT}/login.html`, 'utf8');
if (!loginHtml.includes('swan-login-card') || !loginHtml.includes('继续写作')) {
  throw new Error('/login is missing its login form');
}
for (const file of ['login.html', 'account.html', 'docs.html', 'trash.html', 'share.html']) {
  if (!existsSync(`${OUT}/_home/${file}`)) {
    throw new Error(`Vercel rewrite target /_home/${file} is missing`);
  }
}
for (const file of ['visitor.html', 'member.html']) {
  if (!existsSync(`${OUT}/_home/${file}`)) {
    throw new Error(`Vercel rewrite target /_home/${file} is missing`);
  }
}

const accountHtml = readFileSync(`${OUT}/account.html`, 'utf8');
if (!accountHtml.includes('swan-account-page')) {
  throw new Error('/account is missing its account shell');
}

const docsHtml = readFileSync(`${OUT}/docs.html`, 'utf8');
if (!docsHtml.includes('swan-workspace-is-loading')) {
  throw new Error('/docs is missing its authentication shell');
}

const trashHtml = readFileSync(`${OUT}/trash.html`, 'utf8');
if (!trashHtml.includes('swan-trash-page')) {
  throw new Error('/trash is missing its recycle bin shell');
}
if (!trashHtml.includes('__swanPageBootstrap')) {
  throw new Error('/trash is missing its early recycle bin bootstrap');
}
if (!docsHtml.includes('__swanPageBootstrap')) {
  throw new Error('/docs is missing its early workspace bootstrap');
}
if (
  !docsHtml.includes('swan-sidebar-bootstrap') ||
  !docsHtml.includes('swanSidebarCollapsed') ||
  !docsHtml.includes('--swan-sidebar-width')
) {
  throw new Error('/docs is missing its pre-hydration sidebar layout bootstrap');
}
if (
  /document-editor(?:-vendor)?\.[a-z0-9]+\.mjs/.test(docsHtml) ||
  /rel=["']prefetch["'][^>]*document-editor/.test(docsHtml)
) {
  throw new Error('/docs must not prefetch or bundle the editor runtime');
}

const config = JSON.parse(readFileSync(`${OUT}/vercel.json`, 'utf8')) as {
  redirects?: Array<{ source?: string; destination?: string }>;
  headers?: Array<{
    source?: string;
    headers?: Array<{ key?: string; value?: string }>;
    has?: Array<{ type?: string; key?: string }>;
  }>;
  rewrites?: Array<{
    source?: string;
    destination?: string;
    has?: Array<{ type?: string; key?: string }>;
  }>;
};

if (
  !config.rewrites?.some(
    (item) =>
      item.source === '/' &&
      item.destination === '/_home/member.html' &&
      item.has?.some(
        (condition) => condition.type === 'cookie' && condition.key === SESSION_COOKIE,
      ),
  )
) {
  throw new Error('the homepage is missing its cookie-aware member rewrite');
}
if (
  !config.rewrites?.some(
    (item) => item.source === '/' && item.destination === '/_home/visitor.html',
  )
) {
  throw new Error('the homepage is missing its default visitor rewrite');
}
for (const source of ['/', '/_home/member.html']) {
  const homeCacheHeaders = config.headers?.find((header) => header.source === source)?.headers;
  if (
    !homeCacheHeaders?.some(
      (header) => header.key === 'Cache-Control' && /no-store/.test(header.value ?? ''),
    ) ||
    !homeCacheHeaders?.some(
      (header) => header.key === 'CDN-Cache-Control' && /no-store/.test(header.value ?? ''),
    ) ||
    !homeCacheHeaders?.some((header) => header.key === 'Vary' && /Cookie/.test(header.value ?? ''))
  ) {
    throw new Error(`${source} must not be cached across sessions`);
  }
}
for (const path of ['/login', '/account', '/docs', '/docs/:path*', '/trash', '/share/:path*']) {
  if (
    !config.headers?.some(
      (header) =>
        header.source === path &&
        header.has?.some(
          (condition) => condition.type === 'cookie' && condition.key === SESSION_COOKIE,
        ),
    )
  ) {
    throw new Error(`${path} may serve a cached page to a member`);
  }
}
const avatarHeaders = config.headers?.find(
  (header) => header.source === '/api/avatars/:path*',
)?.headers;
if (
  !avatarHeaders?.some(
    (header) =>
      header.key === 'Cache-Control' && header.value === 'public, max-age=31536000, immutable',
  ) ||
  !avatarHeaders?.some(
    (header) =>
      header.key === 'CDN-Cache-Control' && header.value === 'public, max-age=31536000, immutable',
  )
) {
  throw new Error('/api/avatars/* must be immutable and cacheable');
}
if (!config.redirects?.some((item) => item.source === '/todos' && item.destination === '/docs')) {
  throw new Error('/todos is missing its /docs redirect');
}
if (!config.redirects?.some((item) => item.source === '/about' && item.destination === '/')) {
  throw new Error('/about is missing its homepage redirect');
}
if (!config.redirects?.some((item) => item.source === '/index.html' && item.destination === '/')) {
  throw new Error('/index.html is missing its homepage redirect');
}
for (const [source, destination] of [
  ['/login', '/_home/login.html'],
  ['/account', '/_home/account.html'],
  ['/docs', '/_home/docs.html'],
  ['/docs/:path*', '/_home/docs.html'],
  ['/trash', '/_home/trash.html'],
  ['/share/:path*', '/_home/share.html'],
]) {
  if (
    !config.rewrites?.some((item) => item.source === source && item.destination === destination)
  ) {
    throw new Error(`${source} is missing its ${destination} rewrite`);
  }
}

const files = walk(OUT);
let checkedRefs = 0;
let foundDocsRoute = false;
let foundEditorRuntime = false;

for (const file of files) {
  if (!TEXT_EXTENSIONS.has(extname(file))) continue;
  const content = readFileSync(file, 'utf8');
  const name = relative(OUT, file);

  if (extname(file) === '.mjs') {
    const hasDocsWorkspace = content.includes('swan-workspace');
    const hasEditorRuntime = content.includes('ProseMirror') || content.includes('tiptap');
    if (hasDocsWorkspace && hasEditorRuntime) {
      throw new Error(`${name} still bundles the editor runtime into the docs route`);
    }
    foundDocsRoute ||= hasDocsWorkspace;
    foundEditorRuntime ||= hasEditorRuntime;
  }

  for (const origin of FORBIDDEN) {
    if (content.includes(origin)) {
      throw new Error(`${name} still references external static origin ${origin}`);
    }
  }

  if (extname(file) !== '.html') continue;
  for (const match of content.matchAll(
    /\b(?:src|href)=["'](\/(?:static|favicon|brand|apple-touch-icon|app-icon)[^"'?#]*)/g,
  )) {
    const asset = match[1];
    if (!existsSync(join(OUT, asset.slice(1)))) {
      throw new Error(`${name} references missing Vercel asset ${asset}`);
    }
    checkedRefs += 1;
  }
}

if (!foundDocsRoute || !foundEditorRuntime) {
  throw new Error('the docs route and lazy editor runtime were not emitted as separate chunks');
}

console.log(`[vercel] verified ${checkedRefs} local static references`);
