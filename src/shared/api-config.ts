/**
 * Production traffic is same-origin on deephos.com and is served by the
 * Cloudflare Worker. The upstream origin remains for operational scripts and
 * the fallback WebSocket host when preferred-IP is disabled.
 */
export const API_UPSTREAM_ORIGIN = 'https://api.deephos.com';
const API_PREFIX = '/api';

export function apiPath(path: string): string {
  return `${API_PREFIX}${path.startsWith('/') ? path : `/${path}`}`;
}
