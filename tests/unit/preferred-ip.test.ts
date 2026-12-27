import { describe, expect, test } from 'bun:test';

import {
  choosePreferredIps,
  evaluatePreferredIps,
  sameIpSet,
  summarizeSamples,
  type PreferredIpSample,
  type PreferredIpState,
  type PreferredIpStats,
} from '../../src/worker/preferred-ip';

function sample(ip: string, ok: boolean, ttfb: number | null): PreferredIpSample {
  return {
    ip,
    probe_id: 'test-probe',
    ok: ok ? 1 : 0,
    connect_ms: null,
    tls_ms: null,
    ttfb_ms: ttfb,
    ws_open_ms: null,
    sync_ms: null,
    colo: null,
    measured_at: '2026-12-19T00:00:00.000Z',
  };
}

function stats(ip: string, score: number, successRate = 1, samples = 3): PreferredIpStats {
  return {
    ip,
    samples,
    successes: Math.round(samples * successRate),
    successRate,
    medianTtfbMs: score,
    medianWsOpenMs: null,
    probeCount: 1,
    score,
  };
}

function state(activeIps: string[], pending: PreferredIpState['pending'] = null): PreferredIpState {
  return { activeIps, updatedAt: '2026-12-19T00:00:00.000Z', pending };
}

describe('preferred ip scoring', () => {
  test('uses median TTFB and penalizes failed samples', () => {
    const result = summarizeSamples(
      ['a'],
      [sample('a', true, 100), sample('a', true, 200), sample('a', false, null)],
    )[0]!;
    expect(result.samples).toBe(3);
    expect(result.successRate).toBeCloseTo(2 / 3);
    expect(result.medianTtfbMs).toBe(150);
    expect(result.score).toBeGreaterThan(150);
  });

  test('prefers WS handshake median when available', () => {
    const rows: PreferredIpSample[] = [
      { ...sample('a', true, 100), ws_open_ms: 900 },
      { ...sample('a', true, 100), ws_open_ms: 1000 },
      { ...sample('a', true, 100), ws_open_ms: 1100 },
    ];
    const result = summarizeSamples(['a'], rows)[0]!;
    expect(result.medianWsOpenMs).toBe(1000);
    expect(result.p95TtfbMs).toBe(100);
    expect(result.score).toBeCloseTo(1000 * 0.7 + 100 * 0.3, 3);
    expect(result.probeCount).toBe(1);
  });

  test('ignores WS medians until the minimum WS sample count is reached', () => {
    const rows: PreferredIpSample[] = [
      { ...sample('a', true, 100), ws_open_ms: 900 },
      { ...sample('a', true, 100), ws_open_ms: 1000 },
    ];
    const result = summarizeSamples(['a'], rows)[0]!;
    expect(result.medianWsOpenMs).toBeNull();
    expect(result.score).toBe(100);
  });

  test('ignores unknown candidates and requires enough samples', () => {
    const result = summarizeSamples(['a', 'b'], [sample('a', true, 100), sample('c', true, 50)]);
    expect(result.map((item) => item.ip)).toEqual(['a', 'b']);
    expect(result[1]!.samples).toBe(0);
    expect(result[1]!.score).toBeNull();
  });

  test('sameIpSet ignores order', () => {
    expect(sameIpSet(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameIpSet(['a'], ['a', 'b'])).toBe(false);
  });
});

describe('preferred ip selection', () => {
  test('switches immediately from an empty state to the best two', () => {
    const result = choosePreferredIps(
      [stats('a', 500), stats('b', 800), stats('c', 1000)],
      state([]),
    );
    expect(result.activeIps).toEqual(['a', 'b']);
  });

  test('keeps current IPs when no candidate has enough fresh data', () => {
    const result = choosePreferredIps([stats('a', 100, 0.5)], state(['old']));
    expect(result.activeIps).toEqual(['old']);
  });

  test('requires two confirmations before switching to a much better IP', () => {
    const current = state(['old']);
    const first = choosePreferredIps([stats('new', 100), stats('old', 500)], current);
    expect(first.activeIps).toEqual(['old']);
    expect(first.pending?.count).toBe(1);

    const second = choosePreferredIps([stats('new', 100), stats('old', 500)], {
      ...current,
      pending: first.pending,
    });
    expect(second.activeIps).toEqual(['new', 'old']);
    expect(second.pending).toBeNull();
  });

  test('does not replace the weaker active IP for a marginal improvement', () => {
    const result = choosePreferredIps(
      [stats('best', 600), stats('old-weak', 800), stats('new', 740)],
      state(['best', 'old-weak']),
    );
    expect(result.activeIps).toEqual(['best', 'old-weak']);
    expect(result.pending).toBeNull();
  });

  test('does not switch for a marginal improvement when both slots are filled', () => {
    const result = choosePreferredIps(
      [stats('new', 460), stats('old', 500), stats('other', 510)],
      state(['old', 'other']),
    );
    expect(result.activeIps).toEqual(['old', 'other']);
    expect(result.pending).toBeNull();
  });

  test('replaces a degraded current IP after confirmation even if the best is already active', () => {
    const current = state(['degraded', 'best']);
    const sampleStats = [stats('best', 100), stats('degraded', 500, 0.75), stats('next', 200)];
    const first = choosePreferredIps(sampleStats, current);
    expect(first.activeIps).toEqual(['degraded', 'best']);
    expect(first.pending?.activeIps).toEqual(['best', 'next']);

    const second = choosePreferredIps(sampleStats, { ...current, pending: first.pending });
    expect(second.activeIps).toEqual(['best', 'next']);
  });

  test('fills a missing slot when a single active IP is still healthy', () => {
    const sampleStats = [stats('hkg', 709), stats('den', 662)];
    const current = state(['den']);
    const first = choosePreferredIps(sampleStats, current);
    expect(first.activeIps).toEqual(['den']);
    expect(first.pending?.activeIps).toEqual(['den', 'hkg']);

    const second = choosePreferredIps(sampleStats, { ...current, pending: first.pending });
    expect(second.activeIps).toEqual(['den', 'hkg']);
  });

  test('replaces a failing current IP immediately', () => {
    const result = choosePreferredIps([stats('new', 100), stats('old', 500, 0.4)], state(['old']));
    expect(result.activeIps).toEqual(['new']);
  });

  test('clears pending when the better candidate is gone', () => {
    const result = choosePreferredIps(
      [stats('new', 460), stats('other', 510), stats('old', 500)],
      state(['old', 'other'], { activeIps: ['new', 'other'], count: 1 }),
    );
    expect(result.activeIps).toEqual(['old', 'other']);
    expect(result.pending).toBeNull();
  });
});

describe('preferred ip download throughput', () => {
  test('includes median download time in score only once minimum samples are available', () => {
    const rows: PreferredIpSample[] = [
      { ...sample('a', true, 500), download_ms: 800 },
      { ...sample('a', true, 500), download_ms: 1000 },
      { ...sample('a', true, 500), download_ms: 1200 },
    ];
    const result = summarizeSamples(['a'], rows)[0]!;
    expect(result.medianDownloadMs).toBe(1000);
    expect(result.p95DownloadMs).toBe(1200);
    expect(result.score).toBeCloseTo(500 * 0.6 + (1000 * 0.7 + 1200 * 0.3) * 0.4, 3);

    const few: PreferredIpSample[] = [
      { ...sample('b', true, 500), download_ms: 1000 },
      { ...sample('b', true, 500), download_ms: 1100 },
    ];
    expect(summarizeSamples(['b'], few)[0]!.score).toBe(500);
  });

  test('penalizes a slow download IP even when TTFB looks good', () => {
    const data = (ip: string, download: number) =>
      [0, 1, 2].map(() => ({ ...sample(ip, true, 100), download_ms: download }));
    const result = summarizeSamples(
      ['fast', 'slow'],
      [...data('fast', 900), ...data('slow', 3000)],
    );
    expect((result[0]!.score ?? Infinity) < (result[1]!.score ?? Infinity)).toBe(true);
  });
});

describe('preferred ip API RUM parsing', () => {
  test('accepts same-origin API timing metadata and rejects arbitrary hosts', async () => {
    const { parsePreferredIpClientReport } = await import('../../src/worker/preferred-ip');
    const report = parsePreferredIpClientReport({
      host: 'deephos.com',
      ok: true,
      wsOpenMs: null,
      syncMs: null,
      ttfbMs: 150,
      durationMs: 480,
      status: 200,
      apiMethod: 'PATCH',
      apiPath: '/api/documents/:id',
      bytes: 900,
    });
    expect(report).toMatchObject({
      host: 'deephos.com',
      durationMs: 480,
      status: 200,
      apiMethod: 'PATCH',
      apiPath: '/api/documents/:id',
      bytes: 900,
    });
    expect(parsePreferredIpClientReport({ host: 'evil.example', ok: true })).toBeNull();
  });

  test('RUM 上报不进入优选 IP 评分样本', async () => {
    const queries: string[] = [];
    const state = JSON.stringify({
      activeIps: ['a', 'b'],
      updatedAt: '2026-12-19T00:00:00.000Z',
    });
    const statement = (sql: string) => {
      queries.push(sql);
      const current = {
        bind: () => current,
        first: async () => (sql.includes('FROM preferred_ip_state') ? { value: state } : null),
        all: async () =>
          sql.includes('FROM preferred_ip_candidates')
            ? { results: [{ ip: 'a' }, { ip: 'b' }] }
            : { results: [] },
        run: async () => ({ success: true, meta: { changes: 0 } }),
      };
      return current;
    };
    const db = { prepare: statement };

    await evaluatePreferredIps({ DB: db } as never);

    expect(
      queries.some(
        (sql) => sql.includes('FROM preferred_ip_client_reports') && sql.includes('SELECT ip, ok'),
      ),
    ).toBe(false);
  });
});
