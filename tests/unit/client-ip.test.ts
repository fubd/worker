import { describe, expect, test } from 'bun:test';

import { clientIpFromHeaders } from '../../src/worker/client-ip';

describe('client ip', () => {
  test('ignores forged proxy headers when Cloudflare provides the peer ip', () => {
    const headers = new Headers({
      'cf-connecting-ip': '198.51.100.4',
      'x-real-ip': '203.0.113.7',
      'x-forwarded-for': '203.0.113.7',
    });
    expect(clientIpFromHeaders(headers)).toBe('198.51.100.4');
  });

  test('returns unknown without a Cloudflare peer header', () => {
    const headers = new Headers({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '203.0.113.7' });
    expect(clientIpFromHeaders(headers)).toBe('unknown');
  });

  test('ignores empty values', () => {
    expect(clientIpFromHeaders(new Headers({ 'cf-connecting-ip': ' ' }))).toBe('unknown');
  });
});
