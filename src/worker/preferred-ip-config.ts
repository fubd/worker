import type { Env } from './types';
import {
  PREFERRED_IP_FALLBACK_HOST,
  PREFERRED_IP_HOST,
  PREFERRED_IP_SITE_HOST,
  getPreferredIpClientReportSummary,
  readPreferredIpState,
} from './preferred-ip';

export interface PreferredIpConfigPayload {
  enabled: boolean;
  primaryHost: string;
  fallbackHost: string;
  activeIps: string[];
  candidates: string[];
  updatedAt: string;
  lastEvalAt: string | null;
  circuitOpen: boolean;
  usePreferredSiteHost: boolean;
  siteHost: string;
}

const CONFIG_MEMORY_TTL_MS = 15_000;
const CONFIG_EDGE_TTL_SECONDS = 15;
// Cache API 的 key 用可解析的 URL；用 deploy 域名下的内部路径，避免和真实页面路径撞车。
const CONFIG_EDGE_URL = 'https://deephos.com/__cache/preferred-ip-config';

let memoryCache: { expiresAt: number; body: string } | null = null;

async function computeConfig(env: Env): Promise<string> {
  const [state, candidates, rum] = await Promise.all([
    readPreferredIpState(env.DB),
    env.DB.prepare('SELECT ip FROM preferred_ip_candidates WHERE enabled = 1 ORDER BY ip').all<{
      ip: string;
    }>(),
    getPreferredIpClientReportSummary(env, 10),
  ]);
  const primaryHealth = rum.find((item) => item.host === PREFERRED_IP_HOST && item.ip === null);
  // RUM 熔断：最近 10 分钟至少有 5 个真实用户样本且成功率低于 50% 时，
  // 前端直接回退官方 host，等待探针和下一次评估恢复。
  const circuitOpen = Boolean(
    primaryHealth && primaryHealth.samples >= 5 && primaryHealth.okRate < 0.5,
  );
  const siteEnabled =
    env.PREFERRED_IP_SITE_HOST === '1' && !circuitOpen && state.activeIps.length > 0;
  return JSON.stringify({
    enabled: !circuitOpen,
    primaryHost: PREFERRED_IP_HOST,
    fallbackHost: PREFERRED_IP_FALLBACK_HOST,
    activeIps: state.activeIps,
    candidates: (candidates.results ?? []).map((row) => row.ip),
    updatedAt: state.updatedAt,
    lastEvalAt: state.lastEvalAt ?? null,
    circuitOpen,
    usePreferredSiteHost: siteEnabled,
    siteHost: PREFERRED_IP_SITE_HOST,
  });
}

/**
 * 读取优选 IP 配置：进程内 15 秒缓存 + Cloudflare Cache API（按 colo 共享）。
 * 配置每 5 分钟才评估一次，15 秒的陈旧完全可接受，同时避免每个页面对 D1 的重复查询。
 */
export async function loadPreferredIpConfigBody(
  env: Env,
  cache?: Pick<Cache, 'match' | 'put'>,
): Promise<string> {
  const resolvedCache =
    cache ??
    (globalThis as { caches?: { default?: Pick<Cache, 'match' | 'put'> } }).caches?.default;
  const now = Date.now();
  if (memoryCache && memoryCache.expiresAt > now) return memoryCache.body;

  if (resolvedCache && typeof resolvedCache.match === 'function') {
    try {
      const hit = await resolvedCache.match(CONFIG_EDGE_URL);
      if (hit) {
        const body = await hit.text();
        memoryCache = { expiresAt: now + CONFIG_MEMORY_TTL_MS, body };
        return body;
      }
    } catch {
      // Cache API 不可用或异常时回退 D1 查询。
    }
  }

  const body = await computeConfig(env);
  memoryCache = { expiresAt: now + CONFIG_MEMORY_TTL_MS, body };

  if (resolvedCache && typeof resolvedCache.put === 'function') {
    try {
      await resolvedCache.put(
        CONFIG_EDGE_URL,
        new Response(body, {
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': `public, max-age=${CONFIG_EDGE_TTL_SECONDS}`,
          },
        }),
      );
      // 调试提示：只有 Cache API 真正可用时缓存才会跨请求共享。
    } catch {
      // 写入失败不影响响应。
    }
  }
  return body;
}

export interface PreferredIpConfigLite {
  enabled: boolean;
  activeIps: string[];
  usePreferredSiteHost: boolean;
  siteHost: string;
}

export function parsePreferredIpConfigPayload(body: string): PreferredIpConfigLite | null {
  try {
    const parsed = JSON.parse(body) as Partial<PreferredIpConfigPayload>;
    if (
      typeof parsed.enabled !== 'boolean' ||
      !Array.isArray(parsed.activeIps) ||
      !parsed.activeIps.every((ip) => typeof ip === 'string') ||
      typeof parsed.usePreferredSiteHost !== 'boolean' ||
      typeof parsed.siteHost !== 'string'
    ) {
      return null;
    }
    return {
      enabled: parsed.enabled,
      activeIps: parsed.activeIps,
      usePreferredSiteHost: parsed.usePreferredSiteHost,
      siteHost: parsed.siteHost,
    };
  } catch {
    return null;
  }
}

export function preferredSiteHostForConfig(config: PreferredIpConfigLite | null): string | null {
  if (!config?.enabled || !config.usePreferredSiteHost || config.activeIps.length === 0)
    return null;
  return config.siteHost || null;
}

/** 读一次（内存/CDN 缓存）即可判断该不该跳主站优选入口。 */
export async function resolvePreferredSiteHost(env: Env): Promise<string | null> {
  return preferredSiteHostForConfig(
    parsePreferredIpConfigPayload(await loadPreferredIpConfigBody(env)),
  );
}

export function resetPreferredIpConfigMemoryCacheForTest(): void {
  memoryCache = null;
}
