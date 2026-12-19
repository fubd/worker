import { PREFERRED_IP_SITE_HOST } from './preferred-ip';
import { SESSION_COOKIE } from './auth/session';

/**
 * Cloudflare 单入口站点路由：根据请求方法和路径决定返回哪个 HTML 壳，
 * 以及是否需要由 Worker 处理（而不是直接交给静态资源）。
 */
export type SiteRoute =
  | { kind: 'home' }
  | { kind: 'html'; file: string }
  | { kind: 'redirect'; location: string }
  | { kind: 'api' }
  | { kind: 'asset' };

const REDIRECTS: Record<string, string> = {
  '/todos': '/docs',
  '/about': '/',
  '/index.html': '/',
};

const HTML_ROUTES: Array<[RegExp, string]> = [
  [/^\/login\/?$/, 'login.html'],
  [/^\/account\/?$/, 'account.html'],
  [/^\/docs(?:\/.+)?\/?$/, 'docs.html'],
  [/^\/trash\/?$/, 'trash.html'],
  [/^\/share\/.+$/, 'share.html'],
];

export function resolveSiteRoute(method: string, pathname: string): SiteRoute {
  if (method !== 'GET' && method !== 'HEAD') return { kind: 'api' };
  if (pathname === '/api' || pathname.startsWith('/api/')) return { kind: 'api' };
  if (pathname === '/home') return { kind: 'home' };
  const redirect = REDIRECTS[pathname];
  if (redirect) return { kind: 'redirect', location: redirect };
  if (pathname === '/') return { kind: 'home' };
  for (const [pattern, file] of HTML_ROUTES) {
    if (pattern.test(pathname)) return { kind: 'html', file };
  }
  // 静态资源（/static/*、图标、品牌图等）交给 Assets 处理。
  return { kind: 'asset' };
}

export function isSiteHost(hostname: string): boolean {
  return hostname === 'deephos.com' || hostname === PREFERRED_IP_SITE_HOST;
}

export function hasSessionCookie(cookieHeader: string | null | undefined): boolean {
  if (!cookieHeader) return false;
  return cookieHeader.split(';').some((part) => part.trim().startsWith(`${SESSION_COOKIE}=`));
}

/**
 * 主站优选入口跳转策略（纯函数，便于单测）：
 * - 只处理 GET；deephos.com 的首页和 SPA 壳都跳到 www-cn，避免首页命中慢的默认 anycast；
 * - /api/*、静态资源和明显不是 HTML 的请求不跳；
 * - 已从优选入口回退的用户（Cookie 标记）不再自动跳转，防止一条坏线路让用户陷入死循环；
 * - 目标主机必须等于受信任的 siteHost。
 */
export const SITE_FALLBACK_COOKIE = 'deephos_site_fallback';

export function preferredSiteRedirectTarget(request: Request, siteHost: string | null): URL | null {
  if (!siteHost) return null;
  const url = new URL(request.url);
  if (url.hostname !== 'deephos.com' || request.method !== 'GET') return null;
  if (siteHost === url.hostname) return null;
  const accept = request.headers.get('accept') ?? '';
  const wantsHtml =
    accept === '' ||
    accept.includes('text/html') ||
    accept.includes('*/*') ||
    request.headers.get('sec-fetch-dest') === 'document';
  if (!wantsHtml) return null;
  const path = url.pathname;
  const isPage =
    path === '/' ||
    path === '/home' ||
    path === '/login' ||
    path === '/account' ||
    path === '/trash' ||
    path === '/docs' ||
    path.startsWith('/docs/') ||
    path.startsWith('/share/');
  if (!isPage) return null;
  if ((request.headers.get('cookie') ?? '').includes(`${SITE_FALLBACK_COOKIE}=1`)) return null;
  if (siteHost !== PREFERRED_IP_SITE_HOST) return null;
  const target = new URL(url.toString());
  target.hostname = siteHost;
  return target;
}
