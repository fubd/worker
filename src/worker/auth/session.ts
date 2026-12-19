import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { setMetric } from 'hono/timing';

import { toBase64Url } from '../../shared/base64url';
import { deleteOtherSessions, deleteSession, getUserBySession } from '../db/auth';
import type { AppEnv } from '../types';
import type { AuthUser } from '../../shared/types';

export const SESSION_COOKIE = 'yuyan_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const SHARED_COOKIE_DOMAIN = 'deephos.com';

function cookieDomainFor(hostname: string): string | undefined {
  return hostname === SHARED_COOKIE_DOMAIN || hostname.endsWith(`.${SHARED_COOKIE_DOMAIN}`)
    ? SHARED_COOKIE_DOMAIN
    : undefined;
}

function requestHostname(c: Context<AppEnv>): string {
  // 本地代理（dev-home / dev-preview）转发到 wrangler dev 时 URL 的 host 固定为 127.0.0.1，
  // 用代理写入的 x-forwarded-host 还原浏览器实际访问域名；线上环境该头由边缘覆盖。
  const forwarded = c.req.header('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwarded || c.req.header('host');
  if (host) return host.split(':')[0]!.toLowerCase();
  try {
    return new URL(c.req.url).hostname;
  } catch {
    return '';
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function hashSessionToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return bytesToHex(new Uint8Array(digest));
}

export function sessionExpiresAt(): string {
  return new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
}

function readSessionToken(c: Context<AppEnv>): string | null {
  const cookieHeader = c.req.header('cookie');
  if (!cookieHeader) return null;
  const matches = [...cookieHeader.matchAll(/(?:^|;\s*)yuyan_session=([^;]+)/g)].map((m) => m[1]!);
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0]!;
  // 同请求可能同时带有共享 domain cookie 与旧 host-only cookie。优先取共享 Cookie；
  // 两个 Token 都不可用的情况交给调用方按无效会话处理，避免旧值覆盖新登录态。
  return matches[matches.length - 1] ?? matches[0]!;
}

export async function readSessionUser(c: Context<AppEnv>) {
  const token = readSessionToken(c);
  if (!token) return null;
  const tokenHash = await hashSessionToken(token);
  const cached = sessionUserCache.get(tokenHash);
  if (cached && Date.now() - cached.at < SESSION_USER_CACHE_TTL_MS) {
    return cached.user;
  }
  const user = await getUserBySession(c.get('db'), tokenHash);
  sessionUserCache.set(tokenHash, { user, at: Date.now() });
  if (user) migrateSessionCookie(c, token);
  return user;
}

// 会话鉴权结果 10 秒短缓存（按 token hash），避免每个 API 请求都查 sessions+users。
// 退出登录/改密等会主动清理该 token；缓存命中仍会在每请求校验用户当前版本逻辑保留失败回退。
const SESSION_USER_CACHE_TTL_MS = 10_000;
const sessionUserCache = new Map<string, { user: AuthUser | null; at: number }>();
export function clearSessionUserCache(): void {
  sessionUserCache.clear();
}

/**
 * 把旧版 host-only 会话 cookie 懒迁移成 deephos.com 共享 cookie，保证主域下登录态一致。
 * 在已鉴权请求的响应里补一次带 Domain 的 Set-Cookie 并清理旧 host-only Cookie；
 * 浏览器随后在 deephos.com 下都会携带同一份共享 Cookie。
 */
function migrateSessionCookie(c: Context<AppEnv>, token: string): void {
  const hostname = requestHostname(c);
  if (cookieDomainFor(hostname) !== SHARED_COOKIE_DOMAIN) return;
  setSessionCookie(c, token);
}

export function setSessionCookie(c: Context<AppEnv>, token: string): void {
  const hostname = requestHostname(c);
  const domain = cookieDomainFor(hostname);
  const secure = new URL(c.req.url).protocol === 'https:';
  // 本地开发/E2E 的 localhost 请求不能设置 Domain=deephos.com，否则浏览器会拒收 Cookie。
  const shareDomain = domain === SHARED_COOKIE_DOMAIN && hostname.endsWith(SHARED_COOKIE_DOMAIN);
  const options = {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
    ...(shareDomain ? { domain: SHARED_COOKIE_DOMAIN } : {}),
  } as const;
  setCookie(c, SESSION_COOKIE, token, options);
  // 旧版 host-only Cookie 在切换共享 Cookie 后需要一并清理，防止同源请求携带两份同名 Cookie。
  if (shareDomain) {
    deleteCookie(c, SESSION_COOKIE, {
      path: '/',
      secure,
    });
  }
}

export function clearSessionCookie(c: Context<AppEnv>): void {
  const hostname = requestHostname(c);
  const domain = cookieDomainFor(hostname);
  const shareDomain = domain === SHARED_COOKIE_DOMAIN && hostname.endsWith(SHARED_COOKIE_DOMAIN);
  const options = {
    path: '/',
    secure: new URL(c.req.url).protocol === 'https:',
    ...(shareDomain ? { domain: SHARED_COOKIE_DOMAIN } : {}),
  } as const;
  deleteCookie(c, SESSION_COOKIE, options);
  // 同时清理旧版 host-only cookie，避免登出后仍被同源请求携带。
  if (domain) {
    deleteCookie(c, SESSION_COOKIE, {
      path: '/',
      secure: options.secure,
    });
  }
}

export async function invalidateCurrentSession(c: Context<AppEnv>): Promise<void> {
  const token = readSessionToken(c);
  if (token) {
    const tokenHash = await hashSessionToken(token);
    await deleteSession(c.get('db'), tokenHash);
    sessionUserCache.delete(tokenHash);
  }
  clearSessionCookie(c);
}

export async function invalidateOtherSessions(c: Context<AppEnv>, userId: number): Promise<void> {
  const token = readSessionToken(c);
  if (token) {
    await deleteOtherSessions(c.get('db'), userId, await hashSessionToken(token));
    sessionUserCache.clear();
  }
}

const sessionUserRequests = new WeakMap<
  Context<AppEnv>,
  Promise<Awaited<ReturnType<typeof readSessionUser>>>
>();

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  // 某些请求可能经过多个路由层的 requireAuth；已解析过的用户直接复用，避免重复查 sessions/users。
  const existingUser = c.get('user') as AppEnv['Variables']['user'] | undefined;
  if (existingUser) {
    await next();
    return;
  }
  const startedAt = performance.now();
  let pending = sessionUserRequests.get(c);
  if (!pending) {
    pending = readSessionUser(c);
    sessionUserRequests.set(c, pending);
  }
  const user = await pending;
  if (!user) {
    clearSessionCookie(c);
    return c.json({ error: '请先登录' }, 401);
  }
  c.set('user', user);
  setMetric(c, 'auth', performance.now() - startedAt, 'auth');
  await next();
};
