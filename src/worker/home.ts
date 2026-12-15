import type { Context } from 'hono';

import homeHtml from 'virtual:yuyan-home-html';
import freshHomeHtml from 'virtual:yuyan-home-fresh-html';
import { shellFor, shellParts } from './home-session';
import { clearSessionCookie, hashSessionToken, SESSION_COOKIE } from './auth/session';
import { deleteSession, getUserBySession } from './db/auth';
import type { AppEnv } from './types';

const MEMBER_META = '<meta name="yuyan-home-auth" content="member">';
const [visitorShell, memberShell] = shellParts(homeHtml);
const [freshVisitorShell, freshMemberShell] = shellParts(freshHomeHtml);

function responseFor(c: Context<AppEnv>, fresh: boolean, member: boolean): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
    Vary: 'Cookie',
  };
  if (member) {
    headers['Cache-Control'] = 'no-store';
    headers['X-Yuyan-Home-Auth'] = 'member';
  } else {
    headers['Cache-Control'] = 'public, max-age=0, must-revalidate';
    headers['CDN-Cache-Control'] = 'public, max-age=0, must-revalidate';
  }
  const shell = shellFor(
    fresh ? freshVisitorShell : visitorShell,
    fresh ? freshMemberShell : memberShell,
    member,
  );
  if (member && !shell.includes(MEMBER_META)) throw new Error('member home marker is missing');
  if (!member && shell.includes(MEMBER_META)) throw new Error('visitor home marker is invalid');
  // 通过 Hono 的 body 构造响应，确保注销会话时写入的 Set-Cookie 不会丢失。
  return c.body(shell, 200, headers);
}

export async function resolveHome(c: Context<AppEnv>): Promise<Response> {
  const fresh = new URL(c.req.url).searchParams.has('fresh');
  const cookies =
    c.req
      .header('cookie')
      ?.split(';')
      .map((item) => item.trim())
      .filter((item) => item.startsWith(`${SESSION_COOKIE}=`))
      .map((item) => item.slice(item.indexOf('=') + 1)) ?? [];
  const apiToken = cookies.at(-1);
  if (!apiToken) {
    return responseFor(c, fresh, false);
  }

  const tokenHash = await hashSessionToken(apiToken);
  try {
    const user = await getUserBySession(c.env.DB, tokenHash);
    if (user) return responseFor(c, fresh, true);
  } catch (error) {
    console.error('[home] session lookup failed:', error);
    return responseFor(c, fresh, false);
  }

  await deleteSession(c.env.DB, tokenHash);
  clearSessionCookie(c);
  return responseFor(c, fresh, false);
}
