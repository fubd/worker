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
 */
import { randomBytes } from 'node:crypto';
import https from 'node:https';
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

function lookupForIp(ip: string) {
  return (hostname: string, options: unknown, callback: Function) => {
    let opts = options;
    let cb = callback;
    if (typeof opts === 'function') {
      cb = opts as Function;
      opts = {};
    }
    const all = Boolean((opts as { all?: boolean } | null)?.all);
    if (all) cb(null, [{ address: ip, family: 4 }]);
    else cb(null, ip, 4);
  };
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

const results: ProbeResult[] = [];
for (const ip of ips) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const httpResult = await probeIp(ip);
    const wsResult = httpResult.ok
      ? await probeWebSocket(ip)
      : { ok: false, wsOpenMs: null, syncMs: null, error: null };
    results.push({
      ...httpResult,
      ok: httpResult.ok && wsResult.ok,
      wsOpenMs: wsResult.wsOpenMs,
      syncMs: wsResult.syncMs,
      error: httpResult.error ?? wsResult.error ?? null,
    });
    if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, 100));
  }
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

if (process.argv.includes('--evaluate')) {
  const evaluateResponse = await fetchWithRetry(`${origin}/api/preferred-ip/evaluate`, {
    method: 'POST',
    headers: { 'x-probe-token': probeToken },
  });
  console.log('evaluate', evaluateResponse.status, await evaluateResponse.text());
}

process.exit(0);
