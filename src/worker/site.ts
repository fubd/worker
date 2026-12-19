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
