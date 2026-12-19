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
  /** 主站（页面 + /api）是否也应该跳转到优选入口，默认 false。 */
  usePreferredSiteHost?: boolean;
  /** 主站优选入口 host，如 www-cn.deephos.com。 */
  siteHost?: string;
}

const CACHE_KEY = 'deephos:preferred-ip-config:v1';
const CACHE_TTL_MS = 5 * 60_000;
const SAMPLE_FLAG_KEY = 'deephos:preferred-ip-force-sample';
const SITE_REDIRECT_FLAG_KEY = 'deephos:site-host-redirect';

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
    usePreferredSiteHost: record.usePreferredSiteHost === true,
    siteHost: typeof record.siteHost === 'string' ? record.siteHost : undefined,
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
  if (config?.siteHost) preconnect(config.siteHost);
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

export function getPreferredSiteHost(): string | null {
  ensureCacheChecked();
  const config = cachedConfig;
  if (
    !config?.enabled ||
    !config.usePreferredSiteHost ||
    !config.siteHost ||
    config.activeIps.length === 0
  ) {
    return null;
  }
  return config.siteHost;
}

/**
 * 主站（页面、静态资源和同源 /api）也可以跳转到优选入口子域。
 * 只在当前访问的是主域名、配置明确启用且未处于回退状态时执行；
 * 跳转前写入 sessionStorage 标记，避免配置未及时更新造成循环跳转。
 */
export function maybeRedirectToPreferredSiteHost(): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.sessionStorage.getItem(SITE_REDIRECT_FLAG_KEY) === '1') return;
    if (window.location.protocol !== 'https:') return;
    if (window.location.hostname !== 'deephos.com') return;
    const config = cachedConfig;
    if (
      !config?.enabled ||
      !config.usePreferredSiteHost ||
      !config.siteHost ||
      config.activeIps.length === 0
    ) {
      return;
    }
    const target = new URL(window.location.href);
    if (target.hostname === config.siteHost) return;
    target.hostname = config.siteHost;
    window.sessionStorage.setItem(SITE_REDIRECT_FLAG_KEY, '1');
    window.location.replace(target.toString());
  } catch {
    // 地址栏或 storage 不可用时保持当前主域访问。
  }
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
  ip?: string | null;
  error?: string | null;
}

export function reportPreferredIpResult(report: PreferredIpClientReportInput): void {
  if (typeof window === 'undefined') return;
  const hostAllowed =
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
        error: report.error?.slice(0, 120) ?? null,
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // RUM 上报失败不能影响协作。
  }
}
