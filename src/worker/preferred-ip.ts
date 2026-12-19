import type { Env } from './types';

export const PREFERRED_IP_HOST = 'api-cn.deephos.com';
export const PREFERRED_IP_FALLBACK_HOST = 'api.deephos.com';
export const PREFERRED_IP_MAX_ACTIVE = 2;
export const PREFERRED_IP_MIN_SAMPLES = 3;
export const PREFERRED_IP_MIN_SUCCESS_RATE = 0.8;
export const PREFERRED_IP_SWITCH_IMPROVEMENT = 0.9;
export const PREFERRED_IP_SWITCH_CONFIRMATIONS = 2;
export const PREFERRED_IP_SAMPLE_WINDOW_MINUTES = 30;
export const PREFERRED_IP_FAILURE_PENALTY_MS = 2_000;
export const PREFERRED_IP_STATE_KEY = 'active';

export function preferredIpCandidateHost(ip: string): string {
  return `c-${ip.replaceAll('.', '-')}.deephos.com`;
}

export interface PreferredIpSample {
  ip: string;
  probe_id?: string;
  ok: number;
  connect_ms: number | null;
  tls_ms: number | null;
  ttfb_ms: number | null;
  ws_open_ms: number | null;
  sync_ms: number | null;
  colo: string | null;
  measured_at: string;
}

export interface PreferredIpStats {
  ip: string;
  samples: number;
  successes: number;
  successRate: number;
  medianTtfbMs: number | null;
  medianWsOpenMs: number | null;
  probeCount: number;
  score: number | null;
}

export interface PreferredIpPending {
  activeIps: string[];
  count: number;
}

export interface PreferredIpState {
  activeIps: string[];
  updatedAt: string;
  lastEvalAt?: string;
  lastSwitchAt?: string;
  lastDnsSyncAt?: string;
  pending?: PreferredIpPending | null;
  lastError?: string | null;
}

export interface PreferredIpEvaluation {
  activeIps: string[];
  previousActiveIps: string[];
  switched: boolean;
  stats: PreferredIpStats[];
  pending: PreferredIpPending | null;
  error: string | null;
  lastEvalAt: string;
}

export interface ProbeResultInput {
  ip: string;
  ok: boolean;
  connectMs?: number | null;
  tlsMs?: number | null;
  ttfbMs?: number | null;
  wsOpenMs?: number | null;
  syncMs?: number | null;
  colo?: string | null;
  error?: string | null;
}

export interface ProbeBatchInput {
  probeId: string;
  results: ProbeResultInput[];
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!;
}

export function sameIpSet(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const leftSorted = [...left].sort();
  const rightSorted = [...right].sort();
  return leftSorted.every((ip, index) => ip === rightSorted[index]);
}

export function summarizeSamples(
  candidateIps: string[],
  samples: PreferredIpSample[],
): PreferredIpStats[] {
  const byIp = new Map<string, PreferredIpSample[]>();
  for (const sample of samples) {
    const rows = byIp.get(sample.ip);
    if (rows) rows.push(sample);
    else byIp.set(sample.ip, [sample]);
  }

  return candidateIps.map((ip) => {
    const rows = byIp.get(ip) ?? [];
    const successes = rows.filter((row) => row.ok === 1).length;
    const successRate = rows.length === 0 ? 0 : successes / rows.length;
    const ttfbValues = rows.flatMap((row) =>
      row.ok === 1 && typeof row.ttfb_ms === 'number' ? [row.ttfb_ms] : [],
    );
    const wsValues = rows.flatMap((row) =>
      row.ok === 1 && typeof row.ws_open_ms === 'number' ? [row.ws_open_ms] : [],
    );
    const medianTtfbMs = median(ttfbValues);
    // 只有攒够最小样本数才用 WS 握手数据评分，避免单次样本造成抖动。
    const medianWsOpenMs = wsValues.length >= PREFERRED_IP_MIN_SAMPLES ? median(wsValues) : null;
    const primaryMs = medianWsOpenMs ?? medianTtfbMs;
    const score =
      primaryMs === null ? null : primaryMs + (1 - successRate) * PREFERRED_IP_FAILURE_PENALTY_MS;
    const probeCount = new Set(
      rows
        .map((row) => row.probe_id)
        .filter((probeId): probeId is string => Boolean(probeId) && probeId !== 'rum'),
    ).size;
    return {
      ip,
      samples: rows.length,
      successes,
      successRate,
      medianTtfbMs,
      medianWsOpenMs,
      probeCount,
      score,
    };
  });
}

export function choosePreferredIps(
  stats: PreferredIpStats[],
  state: PreferredIpState,
): { activeIps: string[]; pending: PreferredIpPending | null } {
  const qualified = stats
    .filter(
      (stat) =>
        stat.samples >= PREFERRED_IP_MIN_SAMPLES &&
        stat.successRate >= PREFERRED_IP_MIN_SUCCESS_RATE &&
        stat.score !== null,
    )
    .sort(
      (left, right) =>
        (left.score ?? Number.POSITIVE_INFINITY) - (right.score ?? Number.POSITIVE_INFINITY),
    );
  const target = qualified.slice(0, PREFERRED_IP_MAX_ACTIVE).map((stat) => stat.ip);

  if (target.length === 0) {
    return { activeIps: state.activeIps, pending: null };
  }
  if (sameIpSet(state.activeIps, target)) {
    return { activeIps: state.activeIps, pending: null };
  }

  const currentStats = state.activeIps.map((ip) => stats.find((stat) => stat.ip === ip));
  const currentBad =
    state.activeIps.length === 0 ||
    currentStats.some(
      (stat) => !stat || stat.samples < PREFERRED_IP_MIN_SAMPLES || stat.successRate < 0.5,
    );
  if (currentBad) {
    return { activeIps: target, pending: null };
  }

  const currentUnqualified = currentStats.some(
    (stat) =>
      !stat ||
      stat.samples < PREFERRED_IP_MIN_SAMPLES ||
      stat.successRate < PREFERRED_IP_MIN_SUCCESS_RATE,
  );
  // 只有两个以上候选都足以替换当前集合时才做迟滞比较，否则按目标集合直接确认。
  if (!currentUnqualified && state.activeIps.length >= PREFERRED_IP_MAX_ACTIVE) {
    const activeSet = new Set(state.activeIps);
    const newTargetStats = qualified.filter(
      (stat) => target.includes(stat.ip) && !activeSet.has(stat.ip),
    );
    const weakestCurrentScore = Math.max(
      ...currentStats.map((stat) => stat?.score ?? Number.POSITIVE_INFINITY),
    );
    const bestNewScore = Math.min(
      ...newTargetStats.map((stat) => stat.score ?? Number.POSITIVE_INFINITY),
    );
    if (bestNewScore >= weakestCurrentScore * PREFERRED_IP_SWITCH_IMPROVEMENT) {
      return { activeIps: state.activeIps, pending: null };
    }
  }

  if (state.pending && sameIpSet(state.pending.activeIps, target)) {
    const count = state.pending.count + 1;
    if (count >= PREFERRED_IP_SWITCH_CONFIRMATIONS) {
      return { activeIps: target, pending: null };
    }
    return { activeIps: state.activeIps, pending: { activeIps: target, count } };
  }

  return { activeIps: state.activeIps, pending: { activeIps: target, count: 1 } };
}

export async function readPreferredIpState(db: D1Database): Promise<PreferredIpState> {
  const row = await db
    .prepare('SELECT value FROM preferred_ip_state WHERE key = ?')
    .bind(PREFERRED_IP_STATE_KEY)
    .first<{ value: string }>();
  if (row) {
    try {
      const parsed = JSON.parse(row.value) as PreferredIpState;
      if (
        Array.isArray(parsed.activeIps) &&
        parsed.activeIps.every((ip) => typeof ip === 'string')
      ) {
        return parsed;
      }
    } catch {
      // 损坏的状态视为空状态，后续会按探测结果重新选择。
    }
  }
  return { activeIps: [], updatedAt: new Date(0).toISOString() };
}

async function writePreferredIpState(db: D1Database, state: PreferredIpState): Promise<void> {
  await db
    .prepare(
      `INSERT INTO preferred_ip_state (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(PREFERRED_IP_STATE_KEY, JSON.stringify(state), new Date().toISOString())
    .run();
}

interface CloudflareDnsRecord {
  id: string;
  content: string;
}

interface CloudflareApiResult<T> {
  success: boolean;
  result?: T;
  errors?: Array<{ message?: string }>;
}

async function cloudflareApi<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const body = (await response.json().catch(() => null)) as CloudflareApiResult<T> | null;
  if (!response.ok || !body?.success) {
    const message = body?.errors?.[0]?.message ?? `Cloudflare API ${response.status}`;
    throw new Error(message);
  }
  return body.result as T;
}

export async function syncPreferredIpDns(env: Env, activeIps: string[]): Promise<void> {
  const token = env.CF_DNS_API_TOKEN;
  const zoneId = env.CF_ZONE_ID;
  if (!token || !zoneId) throw new Error('优选 IP DNS 配置缺失');

  const base = `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records`;
  const records = await cloudflareApi<CloudflareDnsRecord[]>(
    token,
    `${base}?type=A&name=${encodeURIComponent(PREFERRED_IP_HOST)}`,
  );
  const existing = records ?? [];
  const existingIps = new Set(existing.map((record) => record.content));
  const desiredIps = new Set(activeIps);

  for (const ip of desiredIps) {
    if (existingIps.has(ip)) continue;
    await cloudflareApi<CloudflareDnsRecord>(token, base, {
      method: 'POST',
      body: JSON.stringify({
        type: 'A',
        name: PREFERRED_IP_HOST,
        content: ip,
        ttl: 60,
        proxied: false,
        comment: 'deephos preferred-ip selector',
      }),
    });
  }

  for (const record of existing) {
    if (desiredIps.has(record.content)) continue;
    await cloudflareApi<{ id: string }>(token, `${base}/${record.id}`, { method: 'DELETE' });
  }
}

export async function evaluatePreferredIps(env: Env): Promise<PreferredIpEvaluation> {
  const db = env.DB;
  const now = new Date();
  const nowIso = now.toISOString();
  const candidates = await db
    .prepare('SELECT ip FROM preferred_ip_candidates WHERE enabled = 1')
    .all<{ ip: string }>();
  const candidateIps = (candidates.results ?? []).map((row) => row.ip);
  const since = new Date(now.getTime() - PREFERRED_IP_SAMPLE_WINDOW_MINUTES * 60_000).toISOString();
  const samples = await db
    .prepare(
      `SELECT ip, probe_id, ok, connect_ms, tls_ms, ttfb_ms, ws_open_ms, sync_ms, colo, measured_at
       FROM preferred_ip_samples
       WHERE measured_at >= ?
       ORDER BY measured_at DESC
       LIMIT 5000`,
    )
    .bind(since)
    .all<PreferredIpSample>();
  const rumRows = await db
    .prepare(
      `SELECT ip, ok, ttfb_ms, created_at
       FROM preferred_ip_client_reports
       WHERE ip IS NOT NULL AND created_at >= ?
       ORDER BY created_at DESC
       LIMIT 2000`,
    )
    .bind(since)
    .all<{ ip: string; ok: number; ttfb_ms: number | null; created_at: string }>();
  const rumSamples: PreferredIpSample[] = (rumRows.results ?? []).map((row) => ({
    ip: row.ip,
    probe_id: 'rum',
    ok: row.ok,
    connect_ms: null,
    tls_ms: null,
    ttfb_ms: row.ttfb_ms,
    ws_open_ms: null,
    sync_ms: null,
    colo: null,
    measured_at: row.created_at,
  }));
  const stats = summarizeSamples(candidateIps, [...(samples.results ?? []), ...rumSamples]);
  const state = await readPreferredIpState(db);
  const decision = choosePreferredIps(stats, state);
  const previousActiveIps = state.activeIps;
  let activeIps = state.activeIps;
  let switched = false;
  let error: string | null = null;

  if (!sameIpSet(previousActiveIps, decision.activeIps) && decision.activeIps.length > 0) {
    try {
      await syncPreferredIpDns(env, decision.activeIps);
      await syncPreferredSiteHostDns(env, decision.activeIps);
      activeIps = decision.activeIps;
      switched = true;
    } catch (caught) {
      error = caught instanceof Error ? caught.message : 'DNS 同步失败';
    }
  } else if (activeIps.length > 0) {
    // 配置启用站点优选入口后，首次评估也需要把现有 active IP 写入站点子域。
    try {
      await syncPreferredSiteHostDns(env, activeIps);
    } catch (caught) {
      error = caught instanceof Error ? caught.message : '站点优选 DNS 同步失败';
    }
  }

  const nextState: PreferredIpState = {
    ...state,
    activeIps,
    updatedAt: switched ? nowIso : state.updatedAt,
    lastEvalAt: nowIso,
    pending: decision.pending,
    lastError: error,
    lastDnsSyncAt: switched ? nowIso : state.lastDnsSyncAt,
    lastSwitchAt: switched ? nowIso : state.lastSwitchAt,
  };
  await writePreferredIpState(db, nextState);

  await db
    .prepare('DELETE FROM preferred_ip_samples WHERE measured_at < ?')
    .bind(new Date(now.getTime() - 7 * 86_400_000).toISOString())
    .run();
  await db
    .prepare('DELETE FROM preferred_ip_client_reports WHERE created_at < ?')
    .bind(new Date(now.getTime() - 7 * 86_400_000).toISOString())
    .run();

  return {
    activeIps,
    previousActiveIps,
    switched,
    stats,
    pending: decision.pending,
    error,
    lastEvalAt: nowIso,
  };
}

function toFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 120_000
    ? value
    : null;
}

function toStringOrNull(value: unknown, maxLength: number): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, maxLength) : null;
}

export function parseProbeBatch(body: unknown): ProbeBatchInput | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  const results = record.results;
  if (!Array.isArray(results) || results.length === 0 || results.length > 100) return null;
  const probeId = toStringOrNull(record.probeId, 64) ?? 'unknown';
  const parsedResults: ProbeResultInput[] = [];
  for (const item of results) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const ip = typeof row.ip === 'string' ? row.ip.trim() : '';
    if (!ip || ip.length > 64) continue;
    parsedResults.push({
      ip,
      ok: row.ok === true || row.ok === 1,
      connectMs: toFiniteNumber(row.connectMs),
      tlsMs: toFiniteNumber(row.tlsMs),
      ttfbMs: toFiniteNumber(row.ttfbMs),
      wsOpenMs: toFiniteNumber(row.wsOpenMs),
      syncMs: toFiniteNumber(row.syncMs),
      colo: toStringOrNull(row.colo, 16),
      error: toStringOrNull(row.error, 200),
    });
  }
  return parsedResults.length > 0 ? { probeId, results: parsedResults } : null;
}

export async function recordProbeResults(
  env: Env,
  batch: ProbeBatchInput,
): Promise<{ accepted: number; ignored: number }> {
  const candidates = await env.DB.prepare(
    'SELECT ip FROM preferred_ip_candidates WHERE enabled = 1',
  ).all<{ ip: string }>();
  const allowed = new Set((candidates.results ?? []).map((row) => row.ip));
  const nowIso = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  let ignored = 0;

  for (const result of batch.results) {
    if (!allowed.has(result.ip)) {
      ignored += 1;
      continue;
    }
    statements.push(
      env.DB.prepare(
        `INSERT INTO preferred_ip_samples
           (ip, probe_id, measured_at, ok, connect_ms, tls_ms, ttfb_ms, ws_open_ms, sync_ms, colo, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        result.ip,
        batch.probeId,
        nowIso,
        result.ok ? 1 : 0,
        result.connectMs ?? null,
        result.tlsMs ?? null,
        result.ttfbMs ?? null,
        result.wsOpenMs ?? null,
        result.syncMs ?? null,
        result.colo ?? null,
        result.error ?? null,
      ),
    );
  }

  if (statements.length > 0) await env.DB.batch(statements);
  return { accepted: statements.length, ignored };
}

export interface PreferredIpClientReport {
  host: string;
  ip: string | null;
  ok: boolean;
  wsOpenMs: number | null;
  syncMs: number | null;
  ttfbMs: number | null;
  error: string | null;
}

export function parsePreferredIpClientReport(body: unknown): PreferredIpClientReport | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  const host = typeof record.host === 'string' ? record.host.trim() : '';
  const hostIsKnown = host === PREFERRED_IP_HOST || host === PREFERRED_IP_FALLBACK_HOST;
  const ip = typeof record.ip === 'string' ? record.ip.trim() : '';
  const hostIsCandidate = ip.length > 0 && ip.length <= 64 && host === preferredIpCandidateHost(ip);
  if (!hostIsKnown && !hostIsCandidate) return null;
  return {
    host,
    ip: hostIsCandidate ? ip : null,
    ok: record.ok === true || record.ok === 1,
    wsOpenMs: toFiniteNumber(record.wsOpenMs),
    syncMs: toFiniteNumber(record.syncMs),
    ttfbMs: toFiniteNumber(record.ttfbMs),
    error: toStringOrNull(record.error, 120),
  };
}

export async function recordPreferredIpClientReport(
  env: Env,
  report: PreferredIpClientReport,
  context: { country: string | null; colo: string | null },
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO preferred_ip_client_reports
       (host, ip, country, colo, ok, ws_open_ms, sync_ms, ttfb_ms, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      report.host,
      report.ip,
      context.country,
      context.colo,
      report.ok ? 1 : 0,
      report.wsOpenMs,
      report.syncMs,
      report.ttfbMs,
      report.error,
    )
    .run();
}

export interface PreferredIpClientReportSummary {
  host: string;
  ip: string | null;
  samples: number;
  successes: number;
  okRate: number;
  medianWsOpenMs: number | null;
  medianSyncMs: number | null;
  medianTtfbMs: number | null;
}

export async function getPreferredIpClientReportSummary(
  env: Env,
  windowMinutes = 30,
): Promise<PreferredIpClientReportSummary[]> {
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString();
  const result = await env.DB.prepare(
    `SELECT host, ip, ok, ws_open_ms, sync_ms, ttfb_ms
     FROM preferred_ip_client_reports
     WHERE created_at >= ?
     ORDER BY created_at DESC
     LIMIT 2000`,
  )
    .bind(since)
    .all<{
      host: string;
      ip: string | null;
      ok: number;
      ws_open_ms: number | null;
      sync_ms: number | null;
      ttfb_ms: number | null;
    }>();
  const rowsByHost = new Map<string, typeof result.results>();
  for (const row of result.results ?? []) {
    const rows = rowsByHost.get(row.host);
    if (rows) rows.push(row);
    else rowsByHost.set(row.host, [row]);
  }
  return [...rowsByHost.entries()].map(([host, rows]) => {
    const successes = rows.filter((row) => row.ok === 1).length;
    return {
      host,
      ip: rows.find((row) => row.ip)?.ip ?? null,
      samples: rows.length,
      successes,
      okRate: rows.length === 0 ? 0 : successes / rows.length,
      medianWsOpenMs: median(
        rows.flatMap((row) => (typeof row.ws_open_ms === 'number' ? [row.ws_open_ms] : [])),
      ),
      medianSyncMs: median(
        rows.flatMap((row) => (typeof row.sync_ms === 'number' ? [row.sync_ms] : [])),
      ),
      medianTtfbMs: median(
        rows.flatMap((row) => (typeof row.ttfb_ms === 'number' ? [row.ttfb_ms] : [])),
      ),
    };
  });
}

export const PREFERRED_IP_SITE_HOST = 'www-cn.deephos.com';

export interface PreferredIpSiteHostOptions {
  enabled: boolean;
  siteHost: string;
  siteIps: string[];
}

/**
 * 读取主站优选入口：复用 api-cn 的 active 优选 IP，但独立受开关和熔断控制。
 * 入口子域需由运维预先创建为指向 active 优选 IP 的 DNS-only 记录。
 */
export async function readPreferredIpSiteHostOptions(
  env: Env,
): Promise<PreferredIpSiteHostOptions> {
  const state = await readPreferredIpState(env.DB);
  const rum = await getPreferredIpClientReportSummary(env, 10);
  const siteHealth = rum.find((item) => item.host === PREFERRED_IP_HOST && item.ip === null);
  const circuitOpen = Boolean(siteHealth && siteHealth.samples >= 5 && siteHealth.okRate < 0.5);
  const enabled = env.PREFERRED_IP_SITE_HOST === '1' && !circuitOpen && state.activeIps.length > 0;
  return { enabled, siteHost: PREFERRED_IP_SITE_HOST, siteIps: state.activeIps };
}

export async function syncPreferredSiteHostDns(env: Env, activeIps: string[]): Promise<void> {
  if (env.PREFERRED_IP_SITE_HOST !== '1') return;
  const token = env.CF_DNS_API_TOKEN;
  const zoneId = env.CF_ZONE_ID;
  if (!token || !zoneId) return;
  const host = PREFERRED_IP_SITE_HOST;
  const base = `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records`;
  const records = await cloudflareApi<CloudflareDnsRecord[]>(
    token,
    `${base}?type=A&name=${encodeURIComponent(host)}`,
  );
  const existing = records ?? [];
  const existingIps = new Set(existing.map((record) => record.content));
  const desiredIps = new Set(activeIps);
  for (const ip of desiredIps) {
    if (existingIps.has(ip)) continue;
    await cloudflareApi<CloudflareDnsRecord>(token, base, {
      method: 'POST',
      body: JSON.stringify({
        type: 'A',
        name: host,
        content: ip,
        ttl: 60,
        proxied: false,
        comment: 'deephos preferred-ip site host',
      }),
    });
  }
  for (const record of existing) {
    if (desiredIps.has(record.content)) continue;
    await cloudflareApi<{ id: string }>(token, `${base}/${record.id}`, { method: 'DELETE' });
  }
}
