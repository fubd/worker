/**
 * 优选 IP 配置的前端缓存：在应用启动时预取，协作会话开始时直接读取。
 * 使用 sessionStorage 缓存 5 分钟（与 Worker 的评估周期一致）。
 */
export interface PreferredIpConfig {
  enabled: boolean;
  primaryHost: string;
  fallbackHost: string;
  activeIps: string[];
  candidates: string[];
  updatedAt: string | null;
  lastEvalAt: string | null;
  circuitOpen?: boolean;
}

const CACHE_KEY = 'deephos:preferred-ip-config:v1';
const CACHE_TTL_MS = 5 * 60_000;
const SAMPLE_FLAG_KEY = 'deephos:preferred-ip-force-sample';

let cachedConfig: PreferredIpConfig | null = null;
let cacheChecked = false;
let inFlight: Promise<PreferredIpConfig | null> | null = null;
let candidateSampleScheduled = false;

function parsePreferredIpConfig(value: unknown): PreferredIpConfig | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.enabled !== 'boolean' ||
    typeof record.primaryHost !== 'string' ||
    record.primaryHost.length === 0 ||
    record.primaryHost.length >= 200 ||
    typeof record.fallbackHost !== 'string' ||
    !Array.isArray(record.activeIps) ||
    !record.activeIps.every((ip) => typeof ip === 'string')
  ) {
    return null;
  }
  return {
    enabled: record.enabled,
    primaryHost: record.primaryHost,
    fallbackHost: record.fallbackHost,
    activeIps: record.activeIps,
    candidates: Array.isArray(record.candidates)
      ? record.candidates.filter((ip): ip is string => typeof ip === 'string')
      : [],
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : null,
    lastEvalAt: typeof record.lastEvalAt === 'string' ? record.lastEvalAt : null,
    circuitOpen: record.circuitOpen === true,
  };
}

function readSessionCache(): PreferredIpConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: unknown; config?: unknown };
    if (typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > CACHE_TTL_MS) {
      return null;
    }
    return parsePreferredIpConfig(parsed.config);
  } catch {
    return null;
  }
}

function writeSessionCache(config: PreferredIpConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), config }));
  } catch {
    // 无痕模式或存储已满时忽略，下次继续走网络请求。
  }
}

function preconnect(host: string): void {
  if (typeof document === 'undefined' || !host) return;
  try {
    if (document.head.querySelector(`link[data-deephos-preconnect="${host}"]`)) return;
    const link = document.createElement('link');
    link.rel = 'preconnect';
    link.href = `https://${host}`;
    link.crossOrigin = 'anonymous';
    link.dataset.deephosPreconnect = host;
    document.head.appendChild(link);
  } catch {
    // preconnect 只是提前建连的优化，失败不影响功能。
  }
}

function rememberConfig(config: PreferredIpConfig | null): void {
  cachedConfig = config;
  cacheChecked = true;
  if (config?.enabled && config.activeIps.length > 0) preconnect(config.primaryHost);
}

function ensureCacheChecked(): void {
  if (cacheChecked) return;
  const cached = readSessionCache();
  if (cached) rememberConfig(cached);
  else cacheChecked = true;
}

export function getPreferredCollaborationHost(): string | null {
  ensureCacheChecked();
  const config = cachedConfig;
  if (!config?.enabled || config.activeIps.length === 0) return null;
  return config.primaryHost;
}

export function prefetchPreferredIpConfig(): Promise<PreferredIpConfig | null> {
  if (inFlight) return inFlight;
  ensureCacheChecked();
  if (cachedConfig) return Promise.resolve(cachedConfig);

  inFlight = fetch('/api/preferred-ip/config', {
    headers: { accept: 'application/json' },
    cache: 'no-store',
  })
    .then((response) => (response.ok ? (response.json() as Promise<unknown>) : null))
    .then((data) => {
      const config = parsePreferredIpConfig(data);
      if (!config) return null;
      rememberConfig(config);
      writeSessionCache(config);
      return config;
    })
    .catch(() => null)
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

export function candidateProbeHost(ip: string): string {
  return `c-${ip.replaceAll('.', '-')}.deephos.com`;
}

function shouldForceCandidateSample(): boolean {
  try {
    return window.localStorage.getItem(SAMPLE_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * 真实用户 RUM 2.0：每个页面加载有 20% 概率随机测一个候选 IP 子域。
 * 可用 localStorage['deephos:preferred-ip-force-sample']='1' 强制采样（验证用）。
 */
export function maybeSamplePreferredIpCandidate(): void {
  if (typeof window === 'undefined' || candidateSampleScheduled) return;
  const config = cachedConfig;
  if (!config || !config.enabled || config.candidates.length === 0) return;
  if (!shouldForceCandidateSample() && Math.random() >= 0.2) return;
  candidateSampleScheduled = true;

  const run = () => {
    const current = cachedConfig;
    if (!current || !current.enabled || current.candidates.length === 0) return;
    const ip = current.candidates[Math.floor(Math.random() * current.candidates.length)]!;
    const host = candidateProbeHost(ip);
    const started = performance.now();
    void fetch(`https://${host}/api/health`, {
      mode: 'cors',
      cache: 'no-store',
      credentials: 'omit',
    })
      .then(async (response) => {
        const ttfbMs = Math.round((performance.now() - started) * 10) / 10;
        let ok = response.ok;
        if (ok) {
          try {
            const body = (await response.json()) as { ok?: unknown };
            ok = body.ok === true;
          } catch {
            ok = false;
          }
        }
        reportPreferredIpResult({
          host,
          ip,
          ok,
          ttfbMs,
          wsOpenMs: null,
          syncMs: null,
        });
      })
      .catch(() => {
        reportPreferredIpResult({
          host,
          ip,
          ok: false,
          ttfbMs: null,
          wsOpenMs: null,
          syncMs: null,
        });
      });
  };

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: 3_000 });
  } else {
    window.setTimeout(run, 1_200);
  }
}

export interface PreferredIpClientReportInput {
  host: string;
  ok: boolean;
  wsOpenMs: number | null;
  syncMs: number | null;
  ttfbMs?: number | null;
  durationMs?: number | null;
  status?: number | null;
  apiMethod?: string | null;
  apiPath?: string | null;
  bytes?: number | null;
  ip?: string | null;
  error?: string | null;
}

let apiRumCount = 0;
const API_RUM_MAX_PER_PAGE = 8;

/** 真实用户 API 请求采样：约 8% 请求、每页最多 8 条，仅上报不含正文的时序元数据。 */
export function maybeReportApiRum(
  path: string,
  method: string,
  timing: { ttfbMs: number | null; durationMs: number; status: number; bytes: number | null },
): void {
  if (typeof window === 'undefined' || apiRumCount >= API_RUM_MAX_PER_PAGE) return;
  if (!path.startsWith('/api/') || path.startsWith('/api/preferred-ip/')) return;
  if (!shouldForceCandidateSample() && Math.random() >= 0.08) return;
  apiRumCount += 1;
  const cleanPath = path
    .split('?')[0]!
    .replace(/[0-9A-Za-z]{24}/g, ':id')
    .slice(0, 200);
  reportPreferredIpResult({
    host: 'deephos.com',
    ok: timing.status < 500,
    wsOpenMs: null,
    syncMs: null,
    ttfbMs: timing.ttfbMs,
    durationMs: timing.durationMs,
    status: timing.status,
    apiMethod: method.toUpperCase(),
    apiPath: cleanPath,
    bytes: timing.bytes,
    error: timing.status >= 500 ? `status ${timing.status}` : null,
  });
}

export function reportPreferredIpResult(report: PreferredIpClientReportInput): void {
  if (typeof window === 'undefined') return;
  const hostAllowed =
    report.host === 'deephos.com' ||
    report.host === 'api-cn.deephos.com' ||
    report.host === 'api.deephos.com' ||
    (Boolean(report.ip) && report.host === candidateProbeHost(report.ip ?? ''));
  if (!hostAllowed) return;
  try {
    void fetch('/api/preferred-ip/report', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        host: report.host,
        ip: report.ip ?? null,
        ok: report.ok,
        wsOpenMs: report.wsOpenMs,
        syncMs: report.syncMs,
        ttfbMs: report.ttfbMs ?? null,
        durationMs: report.durationMs ?? null,
        status: report.status ?? null,
        apiMethod: report.apiMethod ?? null,
        apiPath: report.apiPath ?? null,
        bytes: report.bytes ?? null,
        error: report.error?.slice(0, 120) ?? null,
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // RUM 上报失败不能影响协作。
  }
}
