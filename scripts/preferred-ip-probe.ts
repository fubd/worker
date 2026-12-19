/**
 * Cloudflare 优选 IP 探针：从中国网络测量候选 IP，并上报到 Worker。
 *
 * 用法：
 *   PREFERRED_IP_PROBE_TOKEN=... bun run scripts/preferred-ip-probe.ts
 *   PREFERRED_IP_PROBE_TOKEN=... bun run scripts/preferred-ip-probe.ts --evaluate
 *
 * 环境变量：
 *   DEEPHOS_ORIGIN             默认 https://api.deephos.com
 *   PREFERRED_IP_PROBE_ID      探针标识，默认取主机名
 *   PREFERRED_IP_PROBE_ATTEMPTS 每个 IP 的尝试次数，默认 1
 *   GLOBALPING_PROBE       1 时额外用 Globalping 中国节点辅助采样（默认开启，0 关闭）
 */
import { randomBytes } from 'node:crypto';
import https from 'node:https';
import type { LookupAddress, LookupOptions } from 'node:dns';
import type { Socket } from 'node:net';
import os from 'node:os';

const origin = (process.env.DEEPHOS_ORIGIN ?? 'https://api.deephos.com').replace(/\/$/, '');
const probeToken = process.env.PREFERRED_IP_PROBE_TOKEN?.trim();
if (!probeToken) throw new Error('缺少 PREFERRED_IP_PROBE_TOKEN');
const probeId = (process.env.PREFERRED_IP_PROBE_ID ?? `probe-${os.hostname()}`).slice(0, 64);
const attempts = Math.min(
  Math.max(Number(process.env.PREFERRED_IP_PROBE_ATTEMPTS ?? 1) || 1, 1),
  3,
);
const probeHost = 'api.deephos.com';
const timeoutMs = 5_000;

interface ProbeResult {
  ip: string;
  ok: boolean;
  connectMs: number | null;
  tlsMs: number | null;
  ttfbMs: number | null;
  wsOpenMs: number | null;
  syncMs: number | null;
  downloadMs?: number | null;
  error: string | null;
}

interface WsProbeResult {
  ok: boolean;
  wsOpenMs: number | null;
  syncMs: number | null;
  error: string | null;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

async function fetchWithRetry(
  input: string,
  init: RequestInit = {},
  attempts = 3,
): Promise<Response> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(input, { ...init, signal: AbortSignal.timeout(15_000) });
      if (response.ok || response.status < 500 || attempt === attempts) return response;
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
  }
  throw lastError instanceof Error ? lastError : new Error('请求失败');
}

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

export function lookupForIp(ip: string) {
  function lookup(hostname: string, callback: LookupCallback): void;
  function lookup(hostname: string, options: LookupOptions, callback: LookupCallback): void;
  function lookup(
    hostname: string,
    options: LookupOptions | LookupCallback,
    callback?: LookupCallback,
  ): void {
    const opts = typeof options === 'function' ? {} : options;
    const cb = typeof options === 'function' ? options : callback!;
    if (opts.all) cb(null, [{ address: ip, family: 4 }]);
    else cb(null, ip, 4);
  }
  return lookup;
}

function maskedTextFrame(text: string): Buffer {
  const payload = Buffer.from(text);
  const mask = randomBytes(4);
  const masked = Buffer.alloc(payload.length);
  for (let index = 0; index < payload.length; index += 1) {
    masked[index] = payload[index]! ^ mask[index % 4]!;
  }
  return Buffer.concat([Buffer.from([0x81, 0x80 | payload.length]), mask, masked]);
}

function probeWebSocket(ip: string): Promise<WsProbeResult> {
  return new Promise((resolve) => {
    const started = performance.now();
    let openedAt = 0;
    let settled = false;
    let buffer = Buffer.alloc(0);
    let socket: Socket | null = null;
    const agent = new https.Agent({ keepAlive: false, lookup: lookupForIp(ip) });

    const finish = (result: WsProbeResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket?.destroy();
      } catch {
        // 已经关闭。
      }
      try {
        request.destroy();
      } catch {
        // 已经关闭。
      }
      resolve(result);
    };

    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          wsOpenMs: openedAt ? round(openedAt - started) : null,
          syncMs: null,
          error: 'ws timeout',
        }),
      timeoutMs + 1_000,
    );

    const consume = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (buffer.length < 2) return;
        const opcode = buffer[0]! & 0x0f;
        let length = buffer[1]! & 0x7f;
        let offset = 2;
        if (length === 126) {
          if (buffer.length < 4) return;
          length = buffer.readUInt16BE(2);
          offset = 4;
        } else if (length === 127) {
          if (buffer.length < 10) return;
          const bigLength = buffer.readBigUInt64BE(2);
          if (bigLength > BigInt(1024 * 1024)) {
            finish({ ok: false, wsOpenMs: null, syncMs: null, error: 'ws frame too large' });
            return;
          }
          length = Number(bigLength);
          offset = 10;
        }
        if (buffer.length < offset + length) return;
        const payload = buffer.subarray(offset, offset + length).toString('utf8');
        buffer = buffer.subarray(offset + length);
        if (opcode === 0x1 && payload === 'pong') {
          finish({
            ok: true,
            wsOpenMs: round(openedAt - started),
            syncMs: round(performance.now() - openedAt),
            error: null,
          });
          return;
        }
        if (opcode === 0x8) {
          finish({
            ok: false,
            wsOpenMs: openedAt ? round(openedAt - started) : null,
            syncMs: null,
            error: 'ws closed',
          });
          return;
        }
      }
    };

    const request = https.request({
      hostname: probeHost,
      servername: probeHost,
      port: 443,
      path: '/api/preferred-ip/ws-probe',
      method: 'GET',
      agent,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
        'Sec-WebSocket-Version': '13',
        'x-probe-token': probeToken,
      },
      timeout: timeoutMs,
    });

    request.on('upgrade', (response, upgradedSocket, head) => {
      if (response.statusCode !== 101) {
        finish({ ok: false, wsOpenMs: null, syncMs: null, error: `status ${response.statusCode}` });
        return;
      }
      openedAt = performance.now();
      socket = upgradedSocket;
      socket.on('data', consume);
      socket.on('error', (error) => {
        finish({
          ok: false,
          wsOpenMs: openedAt ? round(openedAt - started) : null,
          syncMs: null,
          error: error.message.slice(0, 120),
        });
      });
      socket.on('close', () => {
        if (!settled) {
          finish({
            ok: false,
            wsOpenMs: openedAt ? round(openedAt - started) : null,
            syncMs: null,
            error: 'ws closed',
          });
        }
      });
      if (head.length > 0) consume(head);
      socket.write(maskedTextFrame('ping'));
    });
    request.on('response', (response) => {
      finish({ ok: false, wsOpenMs: null, syncMs: null, error: `status ${response.statusCode}` });
      response.resume();
    });
    request.on('error', (error) => {
      finish({
        ok: false,
        wsOpenMs: openedAt ? round(openedAt - started) : null,
        syncMs: null,
        error: error.message.slice(0, 120),
      });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.end();
  });
}

function probeDownload(
  ip: string,
): Promise<{ ok: boolean; downloadMs: number | null; error: string | null }> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: { ok: boolean; downloadMs: number | null; error: string | null }) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const agent = new https.Agent({
      keepAlive: false,
      lookup: (_hostname, options, callback) => {
        if (typeof options === 'function') {
          callback = options;
          options = {};
        }
        if (options.all) callback(null, [{ address: ip, family: 4 }]);
        else callback(null, ip, 4);
      },
    });
    // 固定 128KB 左右的编辑器 vendor chunk：测量 TTFB 看不到的下载吞吐差异。
    const request = https.request(
      {
        hostname: 'deephos.com',
        servername: 'deephos.com',
        port: 443,
        path: '/static/js/async/document-editor-vendor.23a29230.mjs',
        method: 'GET',
        agent,
        headers: {
          accept: 'text/javascript',
          'accept-encoding': 'br',
          'cache-control': 'no-cache',
          host: 'deephos.com',
        },
        timeout: timeoutMs,
      },
      (response) => {
        const startedAt = performance.now();
        let received = 0;
        response.on('data', (chunk: Buffer) => {
          received += chunk.length;
        });
        response.on('end', () => {
          const ok = response.statusCode === 200 && received >= 20_000;
          finish({
            ok,
            downloadMs: ok ? round(performance.now() - startedAt) : null,
            error: ok ? null : `status ${response.statusCode ?? 0} size ${received}`,
          });
        });
        response.on('error', (error) =>
          finish({ ok: false, downloadMs: null, error: error.message.slice(0, 120) }),
        );
      },
    );
    request.on('timeout', () => request.destroy(new Error('download timeout')));
    request.on('error', (error) => {
      finish({ ok: false, downloadMs: null, error: error.message.slice(0, 120) });
    });
    request.end();
  });
}

function probeIp(ip: string): Promise<ProbeResult> {
  return new Promise((resolve) => {
    const started = performance.now();
    let connectMs: number | null = null;
    let tlsMs: number | null = null;
    let settled = false;
    const finish = (result: ProbeResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const agent = new https.Agent({
      keepAlive: false,
      lookup: (hostname, options, callback) => {
        if (typeof options === 'function') {
          callback = options;
          options = {};
        }
        if (options.all) callback(null, [{ address: ip, family: 4 }]);
        else callback(null, ip, 4);
      },
    });
    const request = https.request(
      {
        hostname: probeHost,
        servername: probeHost,
        port: 443,
        path: '/api/health',
        method: 'GET',
        headers: { accept: 'application/json' },
        timeout: timeoutMs,
        agent,
      },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          body += chunk;
        });
        response.on('end', () => {
          let ok = response.statusCode === 200;
          try {
            const parsed = JSON.parse(body) as { ok?: unknown };
            ok = ok && parsed.ok === true;
          } catch {
            ok = false;
          }
          finish({
            ip,
            ok,
            connectMs,
            tlsMs,
            ttfbMs: round(performance.now() - started),
            wsOpenMs: null,
            syncMs: null,
            error: ok ? null : `status ${response.statusCode ?? 0}`,
          });
        });
      },
    );
    request.on('socket', (socket) => {
      socket.once('connect', () => {
        connectMs = round(performance.now() - started);
      });
      socket.once('secureConnect', () => {
        tlsMs = round(performance.now() - started);
      });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', (error) => {
      finish({
        ip,
        ok: false,
        connectMs,
        tlsMs,
        ttfbMs: null,
        wsOpenMs: null,
        syncMs: null,
        error: error.message.slice(0, 120),
      });
    });
    request.end();
  });
}

interface GlobalpingResult {
  probe?: { country?: string; city?: string; asn?: number; network?: string };
  result?: {
    status?: string;
    resolvedAddress?: string;
    timings?: { total?: number; firstByte?: number; tls?: number; tcp?: number };
    error?: string;
    statusCode?: number;
  };
}

const GLOBALPING_API = 'https://api.globalping.io/v1/measurements';
const GLOBALPING_TIMEOUT_MS = 25_000;

async function fetchGlobalpingMeasurement(
  candidateIp: string,
  limit: number,
): Promise<GlobalpingResult[]> {
  const target = `c-${candidateIp.replaceAll('.', '-')}.deephos.com`;
  const createResponse = await fetchWithRetry(
    GLOBALPING_API,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        type: 'http',
        target,
        locations: [{ country: 'CN', limit }],
        measurementOptions: { request: { method: 'GET', path: '/api/health' } },
      }),
    },
    2,
  );
  if (!createResponse.ok) throw new Error(`globalping create ${createResponse.status}`);
  const created = (await createResponse.json()) as { id?: string };
  if (!created.id) throw new Error('globalping create returned no id');
  const deadline = Date.now() + GLOBALPING_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    // 单次 poll 也可能超时或被限流；这里必须捕获，不能让辅助采样让整轮探针在 evaluate 前崩溃。
    try {
      const response = await fetch(`${GLOBALPING_API}/${created.id}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) continue;
      const measurement = (await response.json()) as {
        status?: string;
        results?: GlobalpingResult[];
      };
      if (measurement.status === 'finished') return measurement.results ?? [];
    } catch {
      continue;
    }
  }
  throw new Error('globalping measurement timeout');
}

/** 可选的 Globalping 中国节点辅助采样；失败不影响本机探针结果。 */
async function collectGlobalpingResults(
  ips: string[],
): Promise<Array<{ probeId: string; results: ProbeResult[] }>> {
  const batches: Array<{ probeId: string; results: ProbeResult[] }> = [];
  const budgetMs = Number(process.env.GLOBALPING_BUDGET_MS ?? 60_000) || 60_000;
  const deadline = Date.now() + budgetMs;

  // 候选并发上限 2，既缩短总等待，也给免费 Globalping API 留出限流余量。
  const runOne = async (ip: string) => {
    if (Date.now() >= deadline) return;
    let nodes: GlobalpingResult[];
    try {
      nodes = await fetchGlobalpingMeasurement(ip, 2);
    } catch (error) {
      console.error(
        `[globalping] ${ip} failed:`,
        error instanceof Error ? error.message : String(error),
      );
      return;
    }
    for (const node of nodes) {
      const probe = node.probe ?? {};
      const result = node.result ?? {};
      const timings = result.timings ?? {};
      const probeId = `globalping-${String(probe.country ?? 'xx').toLowerCase()}-${String(
        probe.city ?? 'unknown',
      )
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')}-${String(probe.asn ?? 'na')}`.slice(0, 64);
      const ok = result.status === 'finished' && typeof timings.firstByte === 'number';
      const probeResult: ProbeResult = {
        ip,
        ok,
        connectMs: typeof timings.tcp === 'number' ? round(timings.tcp) : null,
        tlsMs: typeof timings.tls === 'number' ? round(timings.tls) : null,
        ttfbMs: typeof timings.firstByte === 'number' ? round(timings.firstByte) : null,
        wsOpenMs: null,
        syncMs: null,
        error: ok ? null : (result.error ?? `status ${result.status ?? 'unknown'}`).slice(0, 120),
      };
      let batch = batches.find((item) => item.results[0]?.ip === ip && item.probeId === probeId);
      if (!batch) {
        batch = { probeId, results: [] };
        batches.push(batch);
      }
      batch.results.push(probeResult);
    }
  };

  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const index = cursor++;
      if (index >= ips.length || Date.now() >= deadline) return;
      await runOne(ips[index]!);
      if (cursor < ips.length && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  };
  await Promise.all([worker(), worker()]);
  return batches;
}

interface CandidateResponse {
  items?: Array<{ ip?: unknown }>;
}

const candidatesResponse = await fetchWithRetry(`${origin}/api/preferred-ip/candidates`, {
  headers: { accept: 'application/json' },
});
if (!candidatesResponse.ok) {
  throw new Error(`读取候选 IP 失败：HTTP ${candidatesResponse.status}`);
}
const candidatesJson = (await candidatesResponse.json()) as CandidateResponse;
const ips = (candidatesJson.items ?? [])
  .map((item) => (typeof item.ip === 'string' ? item.ip : null))
  .filter((ip): ip is string => Boolean(ip));

if (ips.length === 0) throw new Error('没有可探测的候选 IP');

/**
 * 本地探针分阶段执行：
 * 1) 所有候选健康检查并行（5KB JSON，不互相抢带宽）；
 * 2) 每个 IP 的 WS 与 128KB 下载测速仍逐 IP 串行，避免并发下载共用出口带宽导致 downloadMs 虚高、选错 IP。
 * 健康检查失败直接得到实败样本（保留 timeout 语义），不进入后续阶段。
 */
const results: ProbeResult[] = [];
for (let attempt = 0; attempt < attempts; attempt += 1) {
  const httpResults = await Promise.all(ips.map((ip) => probeIp(ip)));
  for (let index = 0; index < ips.length; index += 1) {
    const httpResult = httpResults[index]!;
    const wsResult = httpResult.ok
      ? await probeWebSocket(httpResult.ip)
      : { ok: false, wsOpenMs: null, syncMs: null, error: null };
    const downloadResult =
      httpResult.ok && wsResult.ok
        ? await probeDownload(httpResult.ip)
        : { ok: false, downloadMs: null, error: null };
    results.push({
      ...httpResult,
      ok: httpResult.ok && wsResult.ok && downloadResult.ok,
      wsOpenMs: wsResult.wsOpenMs,
      syncMs: wsResult.syncMs,
      downloadMs: downloadResult.downloadMs,
      error: httpResult.error ?? wsResult.error ?? downloadResult.error ?? null,
    });
    if (index + 1 < ips.length) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, 300));
}

for (const result of results) {
  console.log(
    JSON.stringify({
      ip: result.ip,
      ok: result.ok,
      connectMs: result.connectMs,
      tlsMs: result.tlsMs,
      ttfbMs: result.ttfbMs,
      wsOpenMs: result.wsOpenMs,
      syncMs: result.syncMs,
      downloadMs: result.downloadMs,
      error: result.error,
    }),
  );
}

const probeResponse = await fetchWithRetry(`${origin}/api/preferred-ip/probe`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-probe-token': probeToken },
  body: JSON.stringify({ probeId, results }),
});
console.log('probe', probeResponse.status, await probeResponse.text());

if (process.env.GLOBALPING_PROBE !== '0') {
  let globalpingBatches: Array<{ probeId: string; results: ProbeResult[] }> = [];
  try {
    globalpingBatches = await collectGlobalpingResults(ips);
  } catch (error) {
    console.error('[globalping] skipped:', error instanceof Error ? error.message : String(error));
  }
  for (const batch of globalpingBatches) {
    if (batch.results.length === 0) continue;
    try {
      const response = await fetchWithRetry(`${origin}/api/preferred-ip/probe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-probe-token': probeToken },
        body: JSON.stringify(batch),
      });
      console.log('globalping probe', batch.probeId, response.status);
    } catch (error) {
      console.error(
        '[globalping] upload failed:',
        error instanceof Error ? error.message : String(error),
      );
    }
  }
}

if (process.argv.includes('--evaluate')) {
  const evaluateResponse = await fetchWithRetry(`${origin}/api/preferred-ip/evaluate`, {
    method: 'POST',
    headers: { 'x-probe-token': probeToken },
  });
  console.log('evaluate', evaluateResponse.status, await evaluateResponse.text());
}

process.exit(0);
