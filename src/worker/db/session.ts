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
 * - 首次访问从主库建立一致性锚点；
 * - 后续请求携带 bookmark，可安全落到与锚点一致的读取副本；
 * - 写入仍由 D1 自动发往主库，同时推进 bookmark。
 */
export const d1Session: MiddlewareHandler<AppEnv> = async (c, next) => {
  const incomingBookmark = readBookmark(c.req.header(D1_BOOKMARK_HEADER));
  const db = c.env.DB.withSession(incomingBookmark ?? 'first-primary');
  c.set('db', db);

  await next();

  const bookmark = db.getBookmark() ?? incomingBookmark;
  if (bookmark) c.header(D1_BOOKMARK_HEADER, bookmark);
};
