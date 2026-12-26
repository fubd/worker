/** 资源治理相关错误：统一映射为 429/503，不把内部细节暴露给客户端。 */
export class GovernanceError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryAfterSeconds: number;

  constructor(code: string, message: string, status: number, retryAfterSeconds = 0) {
    super(message);
    this.name = 'GovernanceError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** D1 免费套餐每天有行写入额度（UTC 零点重置）。 */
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
  return Math.max(1, Math.ceil((nextMidnightUtc.getTime() - now) / 1_000));
}
