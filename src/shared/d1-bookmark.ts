export const D1_BOOKMARK_HEADER = 'X-D1-Bookmark';

/** D1 bookmark 可按字典序比较，只允许客户端推进，避免并发响应让版本回退。 */
export function newerD1Bookmark(current: string, incoming: string | null): string {
  return incoming && incoming > current ? incoming : current;
}
