/**
 * Cloudflare 直接终止公网请求，cf-connecting-ip 由边缘写入且访客无法伪造。
 * 旧的 x-real-ip / x-forwarded-for 只来自已移除的 Vercel 反代，不能作为首选，
 * 否则客户端可以自带这两个头绕过按 IP 的限流。
 */
export function clientIpFromHeaders(headers: Headers): string {
  return headers.get('cf-connecting-ip')?.trim() || 'unknown';
}
