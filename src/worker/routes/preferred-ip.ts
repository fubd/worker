import { Hono } from 'hono';

import { preferredIpReportRateLimit } from '../rate-limit';

import {
  evaluatePreferredIps,
  getPreferredIpClientReportSummary,
  parsePreferredIpClientReport,
  parseProbeBatch,
  readPreferredIpState,
  recordPreferredIpClientReport,
  recordProbeResults,
} from '../preferred-ip';
import { loadPreferredIpConfigBody } from '../preferred-ip-config';
import type { AppEnv } from '../types';

function probeTokenFromRequest(request: Request): string {
  const authorization = request.headers.get('authorization') ?? '';
  if (authorization.toLowerCase().startsWith('bearer ')) {
    return authorization.slice(7).trim();
  }
  return request.headers.get('x-probe-token')?.trim() ?? '';
}

function tokenMatches(actual: string, expected: string | undefined): boolean {
  if (!expected || !actual) return false;
  const actualBytes = new TextEncoder().encode(actual);
  const expectedBytes = new TextEncoder().encode(expected);
  if (actualBytes.length !== expectedBytes.length) return false;
  let difference = 0;
  for (let index = 0; index < actualBytes.length; index += 1) {
    difference |= actualBytes[index]! ^ expectedBytes[index]!;
  }
  return difference === 0;
}

function requireProbeToken(c: { env: AppEnv['Bindings']; req: { raw: Request } }): boolean {
  return tokenMatches(probeTokenFromRequest(c.req.raw), c.env.PREFERRED_IP_PROBE_TOKEN);
}

export const preferredIpRoutes = new Hono<AppEnv>()
  .get('/config', async (c) => {
    const body = await loadPreferredIpConfigBody(c.env);
    c.header('Cache-Control', 'public, max-age=15, stale-while-revalidate=15');
    c.header('CDN-Cache-Control', 'public, max-age=15');
    return c.body(body, 200, { 'content-type': 'application/json; charset=UTF-8' });
  })
  .get('/candidates', async (c) => {
    const rows = await c.env.DB.prepare(
      'SELECT ip, note FROM preferred_ip_candidates WHERE enabled = 1 ORDER BY ip',
    ).all<{ ip: string; note: string | null }>();
    return c.json({ items: rows.results ?? [] });
  })
  .get('/state', async (c) => {
    if (!requireProbeToken(c)) return c.json({ error: '没有权限' }, 401);
    return c.json(await readPreferredIpState(c.env.DB));
  })
  .get('/rum', async (c) => {
    if (!requireProbeToken(c)) return c.json({ error: '没有权限' }, 401);
    return c.json({ items: await getPreferredIpClientReportSummary(c.env) });
  })
  .post('/report', preferredIpReportRateLimit, async (c) => {
    const body = await c.req.json().catch(() => null);
    const report = parsePreferredIpClientReport(body);
    if (!report) return c.json({ error: '上报格式不正确' }, 400);
    const cf = (c.req.raw as Request & { cf?: { country?: string; colo?: string } }).cf;
    await recordPreferredIpClientReport(c.env, report, {
      country: cf?.country ?? null,
      colo: cf?.colo ?? null,
    });
    return c.json({ ok: true });
  })
  .post('/probe', async (c) => {
    if (!requireProbeToken(c)) return c.json({ error: '没有权限' }, 401);
    const body = await c.req.json().catch(() => null);
    const batch = parseProbeBatch(body);
    if (!batch) return c.json({ error: '探测结果格式不正确' }, 400);
    const result = await recordProbeResults(c.env, batch);
    return c.json({ ok: true, ...result });
  })

  .get('/ws-probe', (c) => {
    if (!requireProbeToken(c)) return c.json({ error: '没有权限' }, 401);
    if ((c.req.header('upgrade') ?? '').toLowerCase() !== 'websocket') {
      return c.json({ error: '需要 WebSocket 升级' }, 426);
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();
    server.send('ready');
    server.addEventListener('message', (event) => {
      if (event.data === 'ping') server.send('pong');
    });
    server.addEventListener('close', () => {
      try {
        server.close();
      } catch {
        // 连接已经关闭。
      }
    });
    return new Response(null, { status: 101, webSocket: client });
  })
  .post('/evaluate', async (c) => {
    if (!requireProbeToken(c)) return c.json({ error: '没有权限' }, 401);
    const result = await evaluatePreferredIps(c.env);
    return c.json({ ok: true, ...result });
  });
