/**
 * Fail the build if the Cloudflare Workers Assets bundle is missing a page shell,
 * references an un-copied static file, or drops a route the Worker depends on.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const OUT = 'dist/cloudflare';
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

if (!existsSync(`${OUT}/static`)) throw new Error('Cloudflare bundle is missing static/');
if (existsSync(`${OUT}/index.html`)) {
  throw new Error(
    'Cloudflare bundle must not ship a static index.html; the Worker selects the homepage shell',
  );
}
for (const file of [
  'visitor.html',
  'member.html',
  'login.html',
  'account.html',
  'docs.html',
  'trash.html',
  'share.html',
  '404.html',
  'login/index.html',
  'account/index.html',
  'docs/index.html',
  'trash/index.html',
  'share/index.html',
]) {
  if (!existsSync(`${OUT}/${file}`)) throw new Error(`Cloudflare bundle is missing ${file}`);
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
const accountHtml = readFileSync(`${OUT}/account.html`, 'utf8');
if (!accountHtml.includes('swan-account-page'))
  throw new Error('/account is missing its account shell');
const docsHtml = readFileSync(`${OUT}/docs.html`, 'utf8');
if (!docsHtml.includes('swan-workspace-is-loading'))
  throw new Error('/docs is missing its authentication shell');
const trashHtml = readFileSync(`${OUT}/trash.html`, 'utf8');
if (!trashHtml.includes('swan-trash-page'))
  throw new Error('/trash is missing its recycle bin shell');
if (!trashHtml.includes('__swanPageBootstrap'))
  throw new Error('/trash is missing its early recycle bin bootstrap');
if (!docsHtml.includes('__swanPageBootstrap'))
  throw new Error('/docs is missing its early workspace bootstrap');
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
    if (content.includes(origin))
      throw new Error(`${name} still references external static origin ${origin}`);
  }
  if (extname(file) !== '.html') continue;
  for (const match of content.matchAll(
    /\b(?:src|href)=["'](\/(?:static|favicon|brand|apple-touch-icon|app-icon)[^"'?#]*)/g,
  )) {
    const asset = match[1];
    if (!existsSync(join(OUT, asset.slice(1)))) {
      throw new Error(`${name} references missing Cloudflare asset ${asset}`);
    }
    checkedRefs += 1;
  }
}
if (!foundDocsRoute || !foundEditorRuntime) {
  throw new Error('the docs route and lazy editor runtime were not emitted as separate chunks');
}

const wrangler = readFileSync('wrangler.jsonc', 'utf8');
if (!wrangler.includes('"run_worker_first": true')) {
  throw new Error(
    'wrangler assets must run the Worker first so routing and cache headers stay under Worker control',
  );
}

if (!wrangler.includes('"directory": "./dist/cloudflare"')) {
  throw new Error('wrangler assets directory must be ./dist/cloudflare');
}
if (!wrangler.includes('"pattern": "deephos.com/*"')) {
  throw new Error('wrangler routes is missing the deephos.com/* Worker route');
}
for (const host of ['deephos.com']) {
  if (!wrangler.includes(`"pattern": "${host}/*"`)) {
    throw new Error(`wrangler routes is missing the ${host}/* Worker route`);
  }
}
console.log(`[cloudflare] verified ${checkedRefs} local static references`);
