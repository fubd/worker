import { beforeEach, describe, expect, test } from 'bun:test';

import {
  loadPreferredIpConfigBody,
  resetPreferredIpConfigMemoryCacheForTest,
} from '../../src/worker/preferred-ip-config';

function fakeEnv() {
  let reads = 0;
  const db = {
    prepare() {
      const statement = {
        all: async () => {
          reads += 1;
          return { results: [{ ip: '1.1.1.1' }, { ip: '2.2.2.2' }] };
        },
        first: async () => ({
          value: JSON.stringify({ activeIps: ['1.1.1.1'], updatedAt: 'x' }),
        }),
        bind: () => statement,
      };
      return statement;
    },
  };
  return { env: { DB: db, PREFERRED_IP_APEX_HOST: '1' } as never, reads: () => reads };
}

describe('preferred ip config edge cache', () => {
  beforeEach(() => resetPreferredIpConfigMemoryCacheForTest());

  test('uses Cloudflare cache when present and does not query D1', async () => {
    const { env, reads } = fakeEnv();
    let matches = 0;
    const cache = {
      match: async () => {
        matches += 1;
        return new Response('cached-config');
      },
      put: async () => {},
    } as never;
    const body = await loadPreferredIpConfigBody(env, cache);
    expect(body).toBe('cached-config');
    expect(matches).toBe(1);
    expect(reads()).toBe(0);
  });

  test('populates cache on miss', async () => {
    const { env, reads } = fakeEnv();
    let puts = 0;
    const cache = {
      match: async () => undefined,
      put: async () => {
        puts += 1;
      },
    } as never;
    const body = await loadPreferredIpConfigBody(env, cache);
    expect(JSON.parse(body).activeIps).toEqual(['1.1.1.1']);
    expect(puts).toBe(1);
    expect(reads()).toBeGreaterThan(0);
  });

  test('config no longer exposes site-host redirect fields', async () => {
    const { env } = fakeEnv();
    const body = JSON.parse(
      await loadPreferredIpConfigBody(env, {
        match: async () => undefined,
        put: async () => {},
      } as never),
    ) as Record<string, unknown>;
    expect('usePreferredSiteHost' in body).toBe(false);
    expect('siteHost' in body).toBe(false);
  });
});

describe('apex preferred-ip dns sync', () => {
  test('syncs only apex deephos.com DNS-only when apex flag is enabled', async () => {
    const originalFetch = globalThis.fetch;
    const { syncPreferredApexDns } = await import('../../src/worker/preferred-ip');
    const calls: Array<{ url: string; body?: unknown }> = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json({ success: true, result: [] });
    }) as typeof fetch;
    try {
      const env = {
        CF_DNS_API_TOKEN: 'test-token',
        CF_ZONE_ID: 'zone',
        PREFERRED_IP_APEX_HOST: '1',
      } as never;
      await syncPreferredApexDns(env, ['1.1.1.1']);
      const names = calls
        .filter((call) => call.url.includes('dns_records') && call.body)
        .map((call) => (call.body as { name: string }).name);
      expect(names).toEqual(['deephos.com']);
      const apex = calls.find(
        (call) => call.body && (call.body as { name: string }).name === 'deephos.com',
      );
      expect((apex?.body as { proxied: boolean }).proxied).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
