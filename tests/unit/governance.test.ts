import { beforeEach, describe, expect, test } from 'bun:test';

import { GovernanceError } from '../../src/worker/governance/errors';
import { governance } from '../../src/worker/governance/governor';
import { governanceErrorResponse, governanceMiddleware } from '../../src/worker/governance/http';
import { GOVERNANCE_POLICIES } from '../../src/worker/governance/policy';
import { governR2 } from '../../src/worker/governance/r2';

beforeEach(() => governance.reset());

describe('统一资源治理器', () => {
  test('workspace.read 滑动窗口超限后进入冷却，并按 Retry-After 返回 429', async () => {
    const policy = GOVERNANCE_POLICIES['workspace.read'];
    for (let index = 0; index < policy.limit; index += 1) {
      expect(governance.consume('workspace.read', 'user:1', 1, 1_000 + index).allowed).toBe(true);
    }
    const blocked = governance.consume('workspace.read', 'user:1', 1, 2_000);
    expect(blocked).toMatchObject({ allowed: false, reason: 'rate_limited' });
    expect(governance.consume('workspace.read', 'user:2', 1, 2_000).allowed).toBe(true);

    const error = new GovernanceError('GOVERNANCE_RATE_LIMIT', '请求过于频繁，请稍后再试', 429, 30);
    const response = governanceErrorResponse(error, 'ray-test');
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('30');
    expect(await response.json()).toMatchObject({
      code: 'GOVERNANCE_RATE_LIMIT',
      retryAfter: 30,
      traceId: 'ray-test',
    });
  });

  test('中间件对 workspace 高频请求返回统一 GovernanceError', async () => {
    const middleware = governanceMiddleware('workspace.read', () => 'user:1');
    const context = { get: () => ({ id: 1 }) } as never;
    let passed = 0;
    const next = async () => {
      passed += 1;
    };
    const now = Date.now();
    for (let index = 0; index < 30; index += 1) {
      // 不依赖真实时间推进：直接通过治理器占满窗口
      governance.consume('workspace.read', 'user:1', 1, now);
    }
    await expect(middleware(context, next)).rejects.toBeInstanceOf(GovernanceError);
    expect(passed).toBe(0);
  });

  test('R2 代理在超限时抛 GovernanceError，未超限时透传操作', async () => {
    let puts = 0;
    const bucket = {
      put: async () => {
        puts += 1;
        return {};
      },
      get: async () => null,
    } as unknown as R2Bucket;
    const governed = governR2(bucket, 'user:1');
    for (let index = 0; index < GOVERNANCE_POLICIES['r2.upload'].limit; index += 1) {
      await governed.put('key', 'value');
    }
    expect(puts).toBe(GOVERNANCE_POLICIES['r2.upload'].limit);
    expect(() => governed.put('key', 'value')).toThrow(GovernanceError);
    expect(puts).toBe(GOVERNANCE_POLICIES['r2.upload'].limit);
  });

  test('最近浏览后台写入超限静默丢弃，不抛错且不影响其他文档', () => {
    expect(governance.consume('recentView.write', '1:doc-a', 1, 1000).allowed).toBe(true);
    expect(governance.consume('recentView.write', '1:doc-a', 1, 2000)).toMatchObject({
      allowed: false,
      resource: 'd1.write',
      reason: 'rate_limited',
    });
    expect(governance.consume('recentView.write', '1:doc-b', 1, 2000).allowed).toBe(true);
  });
});
