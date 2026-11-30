/**
 * Mirror Vercel's public rewrites for local E2E checks. The root is selected
 * from the session cookie, public pages stay static, and API traffic is
 * proxied to the Worker.
 */
import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';

import { HOME_COOKIE } from '../src/shared/home-session';
import { SESSION_COOKIE } from '../src/worker/auth/session';

const root = resolve('dist/vercel');
const worker = process.env.YUYAN_HOME_WORKER_ORIGIN ?? 'http://127.0.0.1:8787';

function targetPath(pathname: string): string {
  if (pathname === '/login') return '/login.html';
  if (pathname === '/docs' || pathname.startsWith('/docs/')) return '/docs.html';
  if (pathname.startsWith('/share/')) return '/share.html';
  return pathname;
}

function headers(request: Request): Headers {
  const result = new Headers(request.headers);
  for (const key of ['host', 'connection', 'content-length', 'accept-encoding']) result.delete(key);
  return result;
}

function hasHomeCookie(request: Request): boolean {
  const value = request.headers.get('cookie') ?? '';
  return value.split(';').some((part) => {
    const name = part.trim().split('=', 1)[0];
    return name === HOME_COOKIE || name === SESSION_COOKIE;
  });
}

function htmlResponse(file: string): Response {
  const path = resolve(root, `.${file}`);
  if (!path.startsWith(`${root}${sep}`) || !existsSync(path)) {
    return new Response('Not Found', { status: 404 });
  }
  return new Response(Bun.file(path), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'CDN-Cache-Control': 'no-store, max-age=0',
      Vary: 'Cookie',
    },
  });
}

async function proxy(request: Request, origin: string, path: string): Promise<Response> {
  const response = await fetch(`${origin}${path}`, {
    method: request.method,
    headers: headers(request),
    body: ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer(),
    redirect: 'manual',
  });
  const responseHeaders = new Headers(response.headers);
  responseHeaders.delete('content-encoding');
  responseHeaders.delete('content-length');
  return new Response(request.method === 'HEAD' ? null : response.body, {
    status: response.status,
    headers: responseHeaders,
  });
}

Bun.serve({
  port: 3003,
  hostname: 'localhost',
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/') {
      return htmlResponse(hasHomeCookie(request) ? '/_home/member.html' : '/_home/visitor.html');
    }
    if (url.pathname.startsWith('/api/'))
      return proxy(request, worker, `${url.pathname}${url.search}`);
    if (url.pathname.startsWith('/_home/')) {
      // Production sends this to the Worker's routes; local E2E uses the bundle.
    }
    const file = resolve(root, `.${targetPath(url.pathname)}`);
    if (!file.startsWith(`${root}${sep}`) || !existsSync(file)) {
      return new Response('Not Found', { status: 404 });
    }
    return new Response(Bun.file(file));
  },
});
console.log('[preview] http://localhost:3003/');
