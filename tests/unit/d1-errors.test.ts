import { describe, expect, test } from 'bun:test';

import { shouldRecordRecentView } from '../../src/worker/db/documents/queries';
import { isD1DailyWriteLimitError, secondsUntilD1WriteReset } from '../../src/worker/d1-errors';
import { claimRecentViewWrite, resetRecentViewWriteThrottle } from '../../src/worker/recent-views';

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

describe('最近浏览写入节流', () => {
  test('首次打开或超过 60 秒才记录，短时间内重复打开/刷新跳过写入', () => {
    const now = Date.parse('2026-12-26T10:00:00.000Z');
    expect(shouldRecordRecentView(null, now)).toBe(true);
    expect(shouldRecordRecentView('2026-12-26T09:59:30.000Z', now)).toBe(false);
    expect(shouldRecordRecentView('2026-12-26T09:59:00.000Z', now)).toBe(true);
    expect(shouldRecordRecentView('invalid', now)).toBe(true);
  });
});

describe('最近浏览写入 isolate 熔断', () => {
  test('同一文档冷却窗口内只允许一次写入尝试，不同文档互不影响', () => {
    resetRecentViewWriteThrottle();
    const now = Date.parse('2026-12-26T10:00:00.000Z');
    expect(claimRecentViewWrite(1, 'doc-a', now)).toBe(true);
    expect(claimRecentViewWrite(1, 'doc-a', now + 10_000)).toBe(false);
    expect(claimRecentViewWrite(1, 'doc-b', now + 10_000)).toBe(true);
    expect(claimRecentViewWrite(2, 'doc-a', now + 10_000)).toBe(true);
    expect(claimRecentViewWrite(1, 'doc-a', now + 60_000)).toBe(true);
    resetRecentViewWriteThrottle();
  });
});
