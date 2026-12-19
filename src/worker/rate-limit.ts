import type { MiddlewareHandler } from 'hono';

import {
  API_WRITES_PER_MINUTE,
  ATTACHMENT_UPLOADS_PER_MINUTE,
  DOCUMENT_CREATES_PER_MINUTE,
  PUBLIC_READS_PER_MINUTE,
} from '../shared/limits';
import { hashRateLimitKey } from './auth/password';
import { clientIpFromHeaders } from './client-ip';
import type { AppEnv, D1Queryable } from './types';

interface RateLimitPolicy {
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

interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function rateLimitRetryAfterSeconds(blockedUntil: number, now = Date.now()): number {
  return blockedUntil > now ? Math.max(1, Math.ceil((blockedUntil - now) / 1_000)) : 0;
}

async function consumeRateLimit(
  db: D1Queryable,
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

type RateLimiterBinding = { limit: (options: { key: string }) => Promise<{ success: boolean }> };

async function limitAtEdge(
  binding: RateLimiterBinding | undefined,
  key: string,
): Promise<boolean | null> {
  if (!binding) return null;
  const { success } = await binding.limit({ key });
  return success;
}

function createRateLimitMiddleware(
  policy: Omit<RateLimitPolicy, 'key'> & { name: string },
  bindingName?: 'RATE_WRITE' | 'RATE_CREATE' | 'RATE_UPLOAD',
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const subject = `user:${c.get('user').id}`;
    const edgeAllowed = await limitAtEdge(
      bindingName && c.env.ENVIRONMENT === 'production'
        ? (c.env[bindingName] as RateLimiterBinding | undefined)
        : undefined,
      `${policy.name}:${subject}`,
    );
    if (edgeAllowed === false) {
      c.header('Retry-After', '60');
      return c.json({ error: '请求过于频繁，请稍后再试', retryAfter: 60 }, 429);
    }
    if (edgeAllowed === true) return next();
    const result = await consumeRateLimit(c.get('db'), subject, {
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
  bindingName?: 'RATE_PUBLIC',
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const clientIp = clientIpFromHeaders(c.req.raw.headers);
    const subject = `ip:${clientIp}`;
    const edgeAllowed = await limitAtEdge(
      bindingName && c.env.ENVIRONMENT === 'production'
        ? (c.env[bindingName] as RateLimiterBinding | undefined)
        : undefined,
      `${policy.name}:${subject}`,
    );
    if (edgeAllowed === false) {
      c.header('Retry-After', '60');
      return c.json({ error: '请求过于频繁，请稍后再试', retryAfter: 60 }, 429);
    }
    if (edgeAllowed === true) return next();
    const result = await consumeRateLimit(c.get('db'), subject, {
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

const writeRateLimit = createRateLimitMiddleware(
  {
    name: 'api:write',
    limit: API_WRITES_PER_MINUTE,
    windowMs: 60_000,
    blockMs: 60_000,
  },
  'RATE_WRITE',
);

export const apiWriteRateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method === 'GET' || c.req.method === 'HEAD' || c.req.method === 'OPTIONS') {
    return next();
  }
  return writeRateLimit(c, next);
};

export const documentCreateRateLimit = createRateLimitMiddleware(
  {
    name: 'documents:create',
    limit: DOCUMENT_CREATES_PER_MINUTE,
    windowMs: 60_000,
    blockMs: 60_000,
  },
  'RATE_CREATE',
);

export const attachmentUploadRateLimit = createRateLimitMiddleware(
  {
    name: 'attachments:upload',
    limit: ATTACHMENT_UPLOADS_PER_MINUTE,
    windowMs: 60_000,
    blockMs: 60_000,
  },
  'RATE_UPLOAD',
);

export const avatarUploadRateLimit = createRateLimitMiddleware({
  name: 'avatars:upload',
  limit: 5,
  windowMs: 60_000,
  blockMs: 60_000,
});

export const publicShareRateLimit = createPublicRateLimitMiddleware(
  {
    name: 'shares:read',
    limit: PUBLIC_READS_PER_MINUTE,
    windowMs: 60_000,
    blockMs: 60_000,
  },
  'RATE_PUBLIC',
);

export const userLookupRateLimit = createPublicRateLimitMiddleware(
  {
    name: 'users:lookup',
    limit: PUBLIC_READS_PER_MINUTE,
    windowMs: 60_000,
    blockMs: 60_000,
  },
  'RATE_PUBLIC',
);

export const collaborationRateLimit = createPublicRateLimitMiddleware(
  {
    name: 'collaboration:ws',
    limit: PUBLIC_READS_PER_MINUTE,
    windowMs: 60_000,
    blockMs: 60_000,
  },
  'RATE_PUBLIC',
);

export const preferredIpReportRateLimit = createPublicRateLimitMiddleware(
  {
    name: 'preferred-ip:report',
    limit: PUBLIC_READS_PER_MINUTE,
    windowMs: 60_000,
    blockMs: 60_000,
  },
  'RATE_PUBLIC',
);
