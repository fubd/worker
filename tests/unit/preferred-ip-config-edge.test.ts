import { beforeEach, describe, expect, test } from 'bun:test';

import {
  loadPreferredIpConfigBody,
  parsePreferredIpConfigPayload,
  preferredSiteHostForConfig,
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
  return { env: { DB: db, PREFERRED_IP_SITE_HOST: '1' } as never, reads: () => reads };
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

  test('parses payload and resolves preferred site host', () => {
    const config = parsePreferredIpConfigPayload(
      JSON.stringify({
        enabled: true,
        activeIps: ['1.1.1.1'],
        usePreferredSiteHost: true,
        siteHost: 'www-cn.deephos.com',
      }),
    );
    expect(preferredSiteHostForConfig(config)).toBe('www-cn.deephos.com');
  });
});
