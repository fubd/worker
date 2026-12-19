import type { MiddlewareHandler } from 'hono';

import { D1_BOOKMARK_HEADER } from '../../shared/d1-bookmark';
import type { AppEnv } from '../types';

const MAX_BOOKMARK_LENGTH = 1024;

function readBookmark(value: string | undefined): string | null {
  const bookmark = value?.trim();
  if (!bookmark || bookmark.length > MAX_BOOKMARK_LENGTH) return null;
  return /^[A-Za-z0-9._~:+/=-]+$/.test(bookmark) ? bookmark : null;
}

/**
 * 每个 API 请求使用一条 D1 Session：
 * - 无 bookmark 的只读 GET 用 first-unconstrained（任意一致副本），避免隐身/新标签首请求被
 *   first-primary 建锚点拖慢约 130ms；后续响应仍返回 bookmark，同一客户端后续请求会携带；
 * - 无 bookmark 的写请求仍 first-primary，保证写后读一致；
 * - 有 bookmark 时按 bookmark 落到一致副本，写入由 D1 自动发主库并推进 bookmark。
 */
export const d1Session: MiddlewareHandler<AppEnv> = async (c, next) => {
  const incomingBookmark = readBookmark(c.req.header(D1_BOOKMARK_HEADER));
  const isReadOnly = c.req.method === 'GET' || c.req.method === 'HEAD';
  const constraint = incomingBookmark ?? (isReadOnly ? 'first-unconstrained' : 'first-primary');
  const db = c.env.DB.withSession(constraint);
  c.set('db', db);

  await next();

  const bookmark = db.getBookmark() ?? incomingBookmark;
  if (bookmark) c.header(D1_BOOKMARK_HEADER, bookmark);
};
