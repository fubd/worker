import type { PublicId } from '@/shared/ids';

/** 票据在消费前只在内存中缓存很短的窗口；服务端仍会校验有效期，避免旧票据被重放。 */
const TICKET_REUSE_WINDOW_MS = 10_000;

interface CachedTicket {
  token: string;
  expiresAt: number;
}

const cache = new Map<string, CachedTicket>();

function cacheKey(documentId: PublicId, userId: number): string {
  return `${userId}:${documentId}`;
}

export function getCachedCollaborationTicket(
  documentId: PublicId,
  userId: number,
  now = Date.now(),
): string | null {
  const key = cacheKey(documentId, userId);
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    cache.delete(key);
    return null;
  }
  return entry.token;
}

export function cacheCollaborationTicket(
  documentId: PublicId,
  userId: number,
  token: string,
  expiresAt: string,
  now = Date.now(),
): void {
  const expiry = Date.parse(expiresAt);
  if (!Number.isFinite(expiry)) return;
  const reusableUntil = Math.min(expiry, now + TICKET_REUSE_WINDOW_MS);
  if (reusableUntil <= now) return;
  cache.set(cacheKey(documentId, userId), { token, expiresAt: reusableUntil });
}

export function forgetCollaborationTicket(documentId: PublicId, userId: number): void {
  cache.delete(cacheKey(documentId, userId));
}

export function clearCollaborationTicketCache(): void {
  cache.clear();
}
