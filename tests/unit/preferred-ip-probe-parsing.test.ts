import { describe, expect, test } from 'bun:test';

// 探针脚本顶层会读取 token 并发起主流程，不能直接 import；这里用源码抽取校验纯解析函数的约定。
import { readFileSync } from 'node:fs';

const source = readFileSync('scripts/preferred-ip-probe.ts', 'utf8');

describe('preferred ip probe script invariants', () => {
  test('Globalping measurement has finite timeout and never blocks the main probe', () => {
    expect(source).toContain('GLOBALPING_TIMEOUT_MS = 25_000');
    expect(source).toContain('AbortSignal.timeout(10_000)');
    expect(source).toContain('[globalping] skipped:');
    expect(source).toContain('if (process.env.GLOBALPING_PROBE !== "0")'.replaceAll('"', "'"));
  });

  test('probe sends the probe id and authorization header to both upload paths', () => {
    expect((source.match(/x-probe-token/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(source).toContain('probeId');
    expect(source).toContain('origin}/api/preferred-ip/probe');
  });

  test('Globalping probe ids stay within the worker 64 char limit', () => {
    expect(source).toContain('.slice(0, 64)');
  });
});

describe('preferred ip probe efficiency invariants', () => {
  test('runs health checks concurrently but keeps WS/download serialized per IP', () => {
    expect(source).toContain('Promise.all(ips.map((ip) => probeIp(ip)))');
    expect(source).toContain('await probeDownload(httpResult.ip)');
    expect(source.indexOf('await probeWebSocket(httpResult.ip)')).toBeGreaterThan(-1);
  });

  test('bounds Globalping work with concurrency 2 and total budget', () => {
    expect(source).toContain('GLOBALPING_BUDGET_MS');
    expect(source).toContain('Promise.all([worker(), worker()])');
  });
});
