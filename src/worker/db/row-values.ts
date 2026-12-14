export function toIso(value: string): string {
  if (/Z$|[+-]\d{2}:\d{2}$/.test(value)) return value;
  const normalized = value.includes('T') ? value : value.replace(' ', 'T');
  if (!normalized.includes('T')) return normalized;
  return /\.\d+$/.test(normalized) ? `${normalized}Z` : `${normalized}.000Z`;
}

export function parseJsonObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
