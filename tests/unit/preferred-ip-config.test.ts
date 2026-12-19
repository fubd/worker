// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const CONFIG = {
  enabled: true,
  primaryHost: 'api-cn.deephos.com',
  fallbackHost: 'api.deephos.com',
  activeIps: ['104.20.23.154'],
  candidates: ['104.20.23.154', '104.26.4.8'],
  updatedAt: '2026-12-19T00:00:00.000Z',
  lastEvalAt: '2026-12-19T00:00:00.000Z',
  circuitOpen: false,
};

describe('preferred ip config client', () => {
  beforeEach(() => {
    vi.resetModules();
    sessionStorage.clear();
    document.head.innerHTML = '';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches config once, caches it, preconnects primary host and exposes candidates', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(CONFIG), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const module = await import('../../src/client/preferred-ip-config');
    const config = await module.prefetchPreferredIpConfig();

    expect(config?.candidates).toEqual(['104.20.23.154', '104.26.4.8']);
    expect(module.getPreferredCollaborationHost()).toBe('api-cn.deephos.com');
    expect(module.candidateProbeHost('104.26.4.8')).toBe('c-104-26-4-8.deephos.com');
    expect(
      document.head.querySelector('link[data-deephos-preconnect="api-cn.deephos.com"]'),
    ).not.toBeNull();
    expect(sessionStorage.getItem('deephos:preferred-ip-config:v1')).toContain(
      'api-cn.deephos.com',
    );

    await module.prefetchPreferredIpConfig();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to the official host when the circuit breaker is open', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ...CONFIG, enabled: false, circuitOpen: true }), {
          status: 200,
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const module = await import('../../src/client/preferred-ip-config');
    const config = await module.prefetchPreferredIpConfig();

    expect(config?.circuitOpen).toBe(true);
    expect(module.getPreferredCollaborationHost()).toBeNull();
  });
});
