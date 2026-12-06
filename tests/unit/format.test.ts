import { describe, expect, test } from 'bun:test';

import {
  formatBytes,
  formatDate,
  formatElapsedTime,
  isSameLocalDay,
} from '../../src/client/format';

describe('客户端格式化工具', () => {
  test('统一输出文件大小', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(12 * 1024 * 1024)).toBe('12 MB');
  });

  test('无效日期使用调用方提供的回退文案', () => {
    expect(formatDate('not-a-date', { month: 'numeric', day: 'numeric' }, '未知时间')).toBe(
      '未知时间',
    );
  });

  test('相对时间只处理最近一天', () => {
    const now = Date.UTC(2026, 11, 6, 12, 0, 0);
    expect(formatElapsedTime(now - 30_000, now)).toBe('刚刚');
    expect(formatElapsedTime(now - 5 * 60_000, now)).toBe('5 分钟前');
    expect(formatElapsedTime(now - 3 * 3_600_000, now)).toBe('3 小时前');
    expect(formatElapsedTime(now - 25 * 3_600_000, now)).toBeNull();
  });

  test('按本地自然日比较日期', () => {
    expect(isSameLocalDay(new Date(2026, 11, 6, 1), new Date(2026, 11, 6, 23))).toBe(true);
    expect(isSameLocalDay(new Date(2026, 11, 5, 23), new Date(2026, 11, 6, 1))).toBe(false);
  });
});
