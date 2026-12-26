/**
 * 最近浏览写入的服务端隔离级熔断。
 *
 * 即使 D1 写入额度已耗尽或数据库暂时失败，last_viewed_at 在数据库里也不会更新；
 * 只依赖数据库时间戳判断会导致每个 GET 都重复排入写入任务。这里以 isolate 内存时间为准，
 * 同一 owner + 文档在冷却窗口内最多尝试一次写入，不随请求频率放大。
 */
export const RECENT_VIEW_ATTEMPT_INTERVAL_MS = 60_000;
const MAX_TRACKED_KEYS = 2_000;
const lastAttempts = new Map<string, number>();

export function claimRecentViewWrite(
  ownerId: number,
  documentId: string,
  now = Date.now(),
): boolean {
  const key = `${ownerId}:${documentId}`;
  const last = lastAttempts.get(key);
  if (last !== undefined && now - last < RECENT_VIEW_ATTEMPT_INTERVAL_MS) return false;
  lastAttempts.set(key, now);
  if (lastAttempts.size > MAX_TRACKED_KEYS) {
    const cutoff = now - RECENT_VIEW_ATTEMPT_INTERVAL_MS;
    for (const [entryKey, attemptedAt] of lastAttempts) {
      if (attemptedAt <= cutoff) lastAttempts.delete(entryKey);
    }
    while (lastAttempts.size > MAX_TRACKED_KEYS) {
      const oldest = lastAttempts.keys().next().value;
      if (oldest === undefined) break;
      lastAttempts.delete(oldest);
    }
  }
  return true;
}

export function resetRecentViewWriteThrottle(): void {
  lastAttempts.clear();
}
