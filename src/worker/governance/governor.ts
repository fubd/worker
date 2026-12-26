import { GOVERNANCE_POLICIES, type GovernanceOperation, type GovernanceResource } from './policy';

export type GovernanceDecision =
  | { allowed: true; operation: GovernanceOperation; resource: GovernanceResource }
  | {
      allowed: false;
      operation: GovernanceOperation;
      resource: GovernanceResource;
      reason: 'rate_limited' | 'cooldown';
      retryAfterSeconds: number;
    };

interface BucketState {
  hits: number[];
  cooldownUntil: number;
}

export interface GovernanceSnapshotEntry {
  operation: GovernanceOperation;
  resource: GovernanceResource;
  priority: string;
  activeSubjects: number;
  blockedSubjects: number;
}

/**
 * 隔离级治理器：统一的滑动窗口 + 冷却状态机。
 * 内存态在单个 Worker isolate 生效，用于保护 D1/R2 等共享资源不被单个用户/标签页打爆；
 * 它不替代 Cloudflare 账户级硬额度，后者由平台告警/套餐和错误映射兜底。
 */
export class Governor {
  private readonly buckets = new Map<string, BucketState>();

  consume(
    operation: GovernanceOperation,
    subject: string,
    cost = 1,
    now = Date.now(),
  ): GovernanceDecision {
    const policy = GOVERNANCE_POLICIES[operation];
    const key = `${operation}:${subject}`;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { hits: [], cooldownUntil: 0 };
      this.buckets.set(key, bucket);
      if (this.buckets.size > 4_000) this.prune(now);
    }
    if (bucket.cooldownUntil > now) {
      return {
        allowed: false,
        operation,
        resource: policy.resource,
        reason: 'cooldown',
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.cooldownUntil - now) / 1_000)),
      };
    }
    if (bucket.cooldownUntil > 0) {
      bucket.cooldownUntil = 0;
      bucket.hits = [];
    }
    bucket.hits = bucket.hits.filter((timestamp) => now - timestamp < policy.windowMs);
    if (bucket.hits.length + cost > policy.limit) {
      if (policy.cooldownMs > 0) bucket.cooldownUntil = now + policy.cooldownMs;
      return {
        allowed: false,
        operation,
        resource: policy.resource,
        reason: 'rate_limited',
        retryAfterSeconds: Math.max(1, Math.ceil((policy.cooldownMs || policy.windowMs) / 1_000)),
      };
    }
    for (let index = 0; index < cost; index += 1) bucket.hits.push(now);
    return { allowed: true, operation, resource: policy.resource };
  }

  snapshot(): GovernanceSnapshotEntry[] {
    const counts = new Map<GovernanceOperation, { active: number; blocked: number }>();
    for (const [key, bucket] of this.buckets) {
      const operation = key.split(':')[0] as GovernanceOperation;
      if (!(operation in GOVERNANCE_POLICIES)) continue;
      const entry = counts.get(operation) ?? { active: 0, blocked: 0 };
      if (bucket.cooldownUntil > 0 || bucket.hits.length > 0) entry.active += 1;
      if (bucket.cooldownUntil > 0) entry.blocked += 1;
      counts.set(operation, entry);
    }
    return (Object.keys(GOVERNANCE_POLICIES) as GovernanceOperation[]).map((operation) => ({
      operation,
      resource: GOVERNANCE_POLICIES[operation].resource,
      priority: GOVERNANCE_POLICIES[operation].priority,
      activeSubjects: counts.get(operation)?.active ?? 0,
      blockedSubjects: counts.get(operation)?.blocked ?? 0,
    }));
  }

  reset(): void {
    this.buckets.clear();
  }

  private prune(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.cooldownUntil <= now && bucket.hits.every((hit) => now - hit >= 60_000)) {
        this.buckets.delete(key);
      }
    }
  }
}

export const governance = new Governor();
