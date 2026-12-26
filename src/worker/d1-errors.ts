/**
 * D1 免费套餐每天有行写入额度（UTC 零点重置）。
 * 额度耗尽时所有写语句都会抛 D1_ERROR，需要返回明确的可操作提示而不是笼统的 500。
 */
export function isD1DailyWriteLimitError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : typeof (error as { message?: unknown } | null)?.message === 'string'
          ? (error as { message: string }).message
          : '';
  return /D1_ERROR/i.test(message) && /daily row write limit|exceeded D1/i.test(message);
}

/** 距离下一次 UTC 零点（北京时间 08:00）的秒数，用于 Retry-After。 */
export function secondsUntilD1WriteReset(now = Date.now()): number {
  const nextMidnightUtc = new Date(now);
  nextMidnightUtc.setUTCHours(24, 0, 0, 0);
  return Math.max(1, Math.ceil((nextMidnightUtc.getTime() - now) / 1000));
}
