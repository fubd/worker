import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';

import { toBase64Url } from '../../shared/base64url';
import { deleteOtherSessions, deleteSession, getUserBySession } from '../db/auth';
import type { AppEnv } from '../types';

export const SESSION_COOKIE = 'yuyan_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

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
  return getCookie(c, SESSION_COOKIE) ?? null;
}

export async function readSessionUser(c: Context<AppEnv>) {
  const token = readSessionToken(c);
  if (!token) return null;
  return getUserBySession(c.get('db'), await hashSessionToken(token));
}

export function setSessionCookie(c: Context<AppEnv>, token: string): void {
  const options = {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  } as const;
  setCookie(c, SESSION_COOKIE, token, options);
}

export function clearSessionCookie(c: Context<AppEnv>): void {
  const options = {
    path: '/',
    secure: new URL(c.req.url).protocol === 'https:',
  } as const;
  deleteCookie(c, SESSION_COOKIE, options);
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
