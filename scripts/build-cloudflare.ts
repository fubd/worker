/**
 * Assemble the Cloudflare Workers static assets bundle.
 *
 * Cloudflare 版的站点壳全部由 Worker 的 assets 直接托管，不再经过 Vercel：
 * - dist/cloudflare 是上传给 Workers Assets 的目录；
 * - 首页 / 以及所有 SPA 路由由 Worker 根据 Cookie 和路由表返回对应 HTML；
 * - /api/* 由同一个 Worker 处理（单入口，不再需要跨域 rewrite）。
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const DIST = 'dist';
const OUT = `${DIST}/cloudflare`;
const buildHash = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
  encoding: 'utf8',
}).trim();

for (const file of [
  'login.html',
  'account.html',
  'docs.html',
  'trash.html',
  'share.html',
  'visitor.html',
  'member.html',
  'favicon.svg',
  'favicon.ico',
  'apple-touch-icon.png',
  'app-icon-512.png',
]) {
  if (!existsSync(`${DIST}/${file}`)) {
    throw new Error(`Cloudflare bundle is missing dist/${file}; run the static build first`);
  }
}
if (!existsSync(`${DIST}/static`)) {
  throw new Error('Cloudflare bundle is missing dist/static');
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

for (const file of [
  'favicon.svg',
  'favicon.ico',
  'apple-touch-icon.png',
  'app-icon-512.png',
  'login.html',
  'account.html',
  'docs.html',
  'trash.html',
  'share.html',
  'visitor.html',
  'member.html',
]) {
  cpSync(`${DIST}/${file}`, `${OUT}/${file}`);
}
cpSync(`${DIST}/brand`, `${OUT}/brand`, { recursive: true });
cpSync(`${DIST}/static`, `${OUT}/static`, { recursive: true });

// 首页两份模板都要带上构建号，客户端和验证脚本都会用到。
for (const filename of ['visitor.html', 'member.html']) {
  const html = readFileSync(`${OUT}/${filename}`, 'utf8').replace(
    '</head>',
    `  <meta name="yuyan-build" content="${buildHash}">\n  </head>`,
  );
  writeFileSync(`${OUT}/${filename}`, html);
}

// 让 /docs、/login 等干净路径被 Assets 解析到对应的 HTML 文件。
for (const page of ['login', 'account', 'docs', 'trash', 'share']) {
  cpSync(`${OUT}/${page}.html`, `${OUT}/${page}/index.html`, { recursive: false });
}
// SPA 路由兜底：未知路径交给 Worker 的 404 处理，但 /docs/:id、/share/:id 等
// 深链接由 Worker 显式命中对应模板，不依赖这份兜底。
const notFound = `<!doctype html>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>页面不存在 · 雨燕</title>
<body style="font:14px/1.6 system-ui,sans-serif;padding:48px;color:#0f172a">
  <p>页面不存在。</p>
  <p><a href="/">返回雨燕首页</a></p>
</body>
`;
writeFileSync(`${OUT}/404.html`, notFound);

console.log(
  `[cloudflare] wrote public, login, account, docs, trash, share and home entry pages (build ${buildHash})`,
);
