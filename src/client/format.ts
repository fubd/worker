type DateInput = Date | number | string;

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function toDate(value: DateInput): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dateFormatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify(options);
  const cached = formatterCache.get(key);
  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat('zh-CN', options);
  formatterCache.set(key, formatter);
  return formatter;
}

export function formatDate(
  value: DateInput,
  options: Intl.DateTimeFormatOptions,
  fallback = '',
): string {
  const date = toDate(value);
  return date ? dateFormatter(options).format(date) : fallback;
}

export function formatElapsedTime(value: DateInput, now = Date.now()): string | null {
  const date = toDate(value);
  if (!date) return null;

  const elapsed = Math.max(0, now - date.getTime());
  if (elapsed < 60_000) return '刚刚';
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)} 分钟前`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)} 小时前`;
  return null;
}

export function isSameLocalDay(value: DateInput, reference: DateInput = new Date()): boolean {
  const date = toDate(value);
  const target = toDate(reference);
  return (
    date !== null &&
    target !== null &&
    date.getFullYear() === target.getFullYear() &&
    date.getMonth() === target.getMonth() &&
    date.getDate() === target.getDate()
  );
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.floor(bytes)} B`;

  const units = ['KB', 'MB', 'GB'] as const;
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const decimals = value >= 10 ? 0 : 1;
  return `${value.toFixed(decimals).replace(/\.0$/, '')} ${units[unitIndex]}`;
}
