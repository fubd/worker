import { describe, expect, test } from 'bun:test';

import { clientIpFromHeaders } from '../../src/worker/client-ip';

describe('client ip', () => {
  test('prefers the visitor ip forwarded by the site proxy', () => {
    const headers = new Headers({
      'cf-connecting-ip': '76.76.21.21',
      'x-real-ip': '203.0.113.7',
      'x-forwarded-for': '203.0.113.7',
    });
    expect(clientIpFromHeaders(headers)).toBe('203.0.113.7');
  });

  test('reads the first hop when only x-forwarded-for is forwarded', () => {
    const headers = new Headers({
      'cf-connecting-ip': '76.76.21.21',
      'x-forwarded-for': ' 198.51.100.4 , 10.0.0.1',
    });
    expect(clientIpFromHeaders(headers)).toBe('198.51.100.4');
  });

  test('falls back to the direct peer for requests that bypass the proxy', () => {
    expect(clientIpFromHeaders(new Headers({ 'cf-connecting-ip': '192.0.2.9' }))).toBe('192.0.2.9');
  });

  test('ignores empty proxy values', () => {
    const headers = new Headers({
      'x-real-ip': ' ',
      'x-forwarded-for': ',',
      'cf-connecting-ip': '192.0.2.9',
    });
    expect(clientIpFromHeaders(headers)).toBe('192.0.2.9');
  });

  test('returns unknown when no ip header exists', () => {
    expect(clientIpFromHeaders(new Headers())).toBe('unknown');
  });
});
