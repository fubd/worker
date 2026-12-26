import { describe, expect, test } from 'bun:test';

import {
  isD1DailyWriteLimitError,
  secondsUntilD1WriteReset,
} from '../../src/worker/governance/errors';
import { governance } from '../../src/worker/governance/governor';

describe('D1 写入额度错误识别', () => {
  test('识别 D1 每日行写入额度耗尽错误', () => {
    expect(
      isD1DailyWriteLimitError(
        new Error(
          "D1_ERROR: Your account has exceeded D1's free tier daily row write limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue.",
        ),
      ),
    ).toBe(true);
    expect(isD1DailyWriteLimitError(new Error('SQLITE_ERROR: no such table'))).toBe(false);
    expect(isD1DailyWriteLimitError('network timeout')).toBe(false);
  });

  test('计算距离 UTC 零点（北京时间 08:00）的重试秒数', () => {
    expect(secondsUntilD1WriteReset(Date.UTC(2026, 11, 26, 10, 0, 0))).toBe(14 * 60 * 60);
  });
});

describe('统一治理器 recentView.write', () => {
  test('同一文档冷却窗口内只允许一次后台写入尝试，不同文档/用户互不影响', () => {
    governance.reset();
    const now = Date.parse('2026-12-26T10:00:00.000Z');
    const consume = (subject: string, time: number) =>
      governance.consume('recentView.write', subject, 1, time);
    expect(consume('1:doc-a', now).allowed).toBe(true);
    expect(consume('1:doc-a', now + 10_000).allowed).toBe(false);
    expect(consume('1:doc-b', now + 10_000).allowed).toBe(true);
    expect(consume('2:doc-a', now + 10_000).allowed).toBe(true);
    expect(consume('1:doc-a', now + 71_000).allowed).toBe(true);
    governance.reset();
  });
});
