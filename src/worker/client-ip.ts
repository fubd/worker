/**
 * 站点请求经 Vercel 反代进来，此时 cf-connecting-ip 是 Vercel 的出口地址；
 * Vercel 会把访客 IP 放在 x-real-ip / x-forwarded-for 里转发过来。
 */
export function clientIpFromHeaders(headers: Headers): string {
  const forwardedByProxy = headers.get('x-real-ip')?.trim();
  if (forwardedByProxy) return forwardedByProxy;
  const forwardedChain = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwardedChain) return forwardedChain;
  return headers.get('cf-connecting-ip')?.trim() || 'unknown';
}
