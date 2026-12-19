import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';

import { toBase64Url } from '../../shared/base64url';
import { deleteOtherSessions, deleteSession, getUserBySession } from '../db/auth';
import type { AppEnv } from '../types';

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
  const user = await getUserBySession(c.get('db'), await hashSessionToken(token));
  if (user) migrateSessionCookie(c, token);
  return user;
}

/**
 * 把旧版 host-only 会话 cookie 懒迁移成 deephos.com 共享 cookie，支持主站与 www-cn 共享登录态。
 * 在已鉴权请求的响应里补一次带 Domain 的 Set-Cookie 并清理旧 host-only Cookie；
 * 浏览器随后在 deephos.com 与 www-cn 两个 host 都会携带同一份共享 Cookie，只触发一次。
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
  if (token) await deleteSession(c.get('db'), await hashSessionToken(token));
  clearSessionCookie(c);
}

export async function invalidateOtherSessions(c: Context<AppEnv>, userId: number): Promise<void> {
  const token = readSessionToken(c);
  if (token) {
    await deleteOtherSessions(c.get('db'), userId, await hashSessionToken(token));
  }
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await readSessionUser(c);
  if (!user) {
    clearSessionCookie(c);
    return c.json({ error: '请先登录' }, 401);
  }
  c.set('user', user);
  await next();
};
