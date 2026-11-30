import { describe, expect, test } from 'bun:test';

import { rateLimitRetryAfterSeconds } from '../../src/worker/rate-limit';

describe('rate limit retry-after', () => {
  test('allows requests outside an active block', () => {
    expect(rateLimitRetryAfterSeconds(0, 10_000)).toBe(0);
    expect(rateLimitRetryAfterSeconds(10_000, 10_000)).toBe(0);
  });

  test('rounds remaining block time up to whole seconds', () => {
    expect(rateLimitRetryAfterSeconds(12_001, 10_000)).toBe(3);
    expect(rateLimitRetryAfterSeconds(10_001, 10_000)).toBe(1);
  });
});
