import type { MiddlewareHandler } from 'hono';

import {
  API_WRITES_PER_MINUTE,
  ATTACHMENT_UPLOADS_PER_MINUTE,
  DOCUMENT_CREATES_PER_MINUTE,
  PUBLIC_READS_PER_MINUTE,
} from '../shared/limits';
import { hashRateLimitKey } from './auth/password';
import type { AppEnv } from './types';

export interface RateLimitPolicy {
  key: string;
  limit: number;
  windowMs: number;
  blockMs: number;
}

interface RateLimitRow {
  attempts: number;
  window_started_at: number;
  blocked_until: number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function rateLimitRetryAfterSeconds(blockedUntil: number, now = Date.now()): number {
  return blockedUntil > now ? Math.max(1, Math.ceil((blockedUntil - now) / 1_000)) : 0;
}

async function consumeRateLimit(
  db: D1Database,
  subject: string,
  policy: RateLimitPolicy,
  now = Date.now(),
): Promise<RateLimitResult> {
  const key = await hashRateLimitKey(`${policy.key}:${subject}`);
  const windowStartedAtCutoff = now - policy.windowMs;
  const nextBlockedUntil = now + policy.blockMs;
  const row = await db
    .prepare(
      `INSERT INTO auth_rate_limits (key, attempts, window_started_at, blocked_until)
       VALUES (?, 1, ?, CASE WHEN 1 > ? THEN ? ELSE 0 END)
       ON CONFLICT(key) DO UPDATE SET
         attempts = CASE
           WHEN blocked_until > ? THEN attempts
           WHEN window_started_at <= ? THEN 1
           ELSE attempts + 1
         END,
         window_started_at = CASE
           WHEN blocked_until > ? THEN window_started_at
           WHEN window_started_at <= ? THEN ?
           ELSE window_started_at
         END,
         blocked_until = CASE
           WHEN blocked_until > ? THEN blocked_until
           WHEN (
             CASE
               WHEN window_started_at <= ? THEN 1
               ELSE attempts + 1
             END
           ) > ? THEN ?
           ELSE 0
         END
       RETURNING attempts, window_started_at, blocked_until`,
    )
    .bind(
      key,
      now,
      policy.limit,
      nextBlockedUntil,
      now,
      windowStartedAtCutoff,
      now,
      windowStartedAtCutoff,
      now,
      now,
      windowStartedAtCutoff,
      policy.limit,
      nextBlockedUntil,
    )
    .first<RateLimitRow>();
  if (!row) throw new Error('Rate limit state was not returned');
  const retryAfterSeconds = rateLimitRetryAfterSeconds(row.blocked_until, now);

  return {
    allowed: retryAfterSeconds === 0,
    retryAfterSeconds,
  };
}

function createRateLimitMiddleware(
  policy: Omit<RateLimitPolicy, 'key'> & { name: string },
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const result = await consumeRateLimit(c.env.DB, `user:${c.get('user').id}`, {
      key: policy.name,
      limit: policy.limit,
      windowMs: policy.windowMs,
      blockMs: policy.blockMs,
    });

    if (!result.allowed) {
      c.header('Retry-After', String(result.retryAfterSeconds));
      return c.json(
        { error: '请求过于频繁，请稍后再试', retryAfter: result.retryAfterSeconds },
        429,
      );
    }

    await next();
  };
}

function createPublicRateLimitMiddleware(
  policy: Omit<RateLimitPolicy, 'key'> & { name: string },
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const clientIp =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'unknown';
    const result = await consumeRateLimit(c.env.DB, `ip:${clientIp}`, {
      key: policy.name,
      limit: policy.limit,
      windowMs: policy.windowMs,
      blockMs: policy.blockMs,
    });

    if (!result.allowed) {
      c.header('Retry-After', String(result.retryAfterSeconds));
      return c.json(
        { error: '请求过于频繁，请稍后再试', retryAfter: result.retryAfterSeconds },
        429,
      );
    }

    await next();
  };
}

const writeRateLimit = createRateLimitMiddleware({
  name: 'api:write',
  limit: API_WRITES_PER_MINUTE,
  windowMs: 60_000,
  blockMs: 60_000,
});

export const apiWriteRateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method === 'GET' || c.req.method === 'HEAD' || c.req.method === 'OPTIONS') {
    return next();
  }
  return writeRateLimit(c, next);
};

export const documentCreateRateLimit = createRateLimitMiddleware({
  name: 'documents:create',
  limit: DOCUMENT_CREATES_PER_MINUTE,
  windowMs: 60_000,
  blockMs: 60_000,
});

export const attachmentUploadRateLimit = createRateLimitMiddleware({
  name: 'attachments:upload',
  limit: ATTACHMENT_UPLOADS_PER_MINUTE,
  windowMs: 60_000,
  blockMs: 60_000,
});

export const publicShareRateLimit = createPublicRateLimitMiddleware({
  name: 'shares:read',
  limit: PUBLIC_READS_PER_MINUTE,
  windowMs: 60_000,
  blockMs: 60_000,
});
