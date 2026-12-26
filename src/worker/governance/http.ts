import type { MiddlewareHandler } from 'hono';

import type { AppEnv } from '../types';
import { GovernanceError } from './errors';
import { governance } from './governor';
import type { GovernanceOperation } from './policy';

/** 把治理拒绝统一转成 HTTP 429 + Retry-After。 */
export function governanceErrorResponse(error: GovernanceError, rayId: string): Response {
  const headers = new Headers();
  if (error.retryAfterSeconds > 0) headers.set('Retry-After', String(error.retryAfterSeconds));
  return Response.json(
    {
      error: error.message,
      code: error.code,
      retryAfter: error.retryAfterSeconds,
      traceId: rayId,
    },
    { status: error.status, headers },
  );
}

export function governanceMiddleware(
  operation: GovernanceOperation,
  subject: (c: Parameters<MiddlewareHandler<AppEnv>>[0]) => string,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const decision = governance.consume(operation, subject(c));
    if (!decision.allowed) {
      throw new GovernanceError(
        'GOVERNANCE_RATE_LIMIT',
        '请求过于频繁，请稍后再试',
        429,
        decision.retryAfterSeconds,
      );
    }
    await next();
  };
}
