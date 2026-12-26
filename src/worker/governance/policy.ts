/** 统一资源治理策略表：新增资源/操作只在这里登记，不在业务代码里散落额度判断。 */
export type GovernanceResource = 'd1.write' | 'r2.read' | 'r2.write' | 'workspace.read';
export type GovernancePriority = 'critical' | 'normal' | 'background';

export interface GovernancePolicy {
  resource: GovernanceResource;
  priority: GovernancePriority;
  /** 滑动窗口长度（毫秒）。 */
  windowMs: number;
  /** 窗口内允许的消费次数。 */
  limit: number;
  /** 超限后的冷却时间；0 表示仅窗口计数不额外冷却。 */
  cooldownMs: number;
  /** 超限行为：reject 返回 429；drop 静默丢弃后台任务。 */
  failureMode: 'reject' | 'drop';
}

export const GOVERNANCE_POLICIES = {
  'workspace.read': {
    resource: 'workspace.read',
    priority: 'normal',
    windowMs: 10_000,
    limit: 30,
    cooldownMs: 30_000,
    failureMode: 'reject',
  },
  'recentView.write': {
    resource: 'd1.write',
    priority: 'background',
    windowMs: 60_000,
    limit: 1,
    cooldownMs: 60_000,
    failureMode: 'drop',
  },
  'r2.download': {
    resource: 'r2.read',
    priority: 'normal',
    windowMs: 60_000,
    limit: 600,
    cooldownMs: 0,
    failureMode: 'reject',
  },
  'r2.upload': {
    resource: 'r2.write',
    priority: 'normal',
    windowMs: 60_000,
    limit: 120,
    cooldownMs: 0,
    failureMode: 'reject',
  },
  'r2.delete': {
    resource: 'r2.write',
    priority: 'normal',
    windowMs: 60_000,
    limit: 240,
    cooldownMs: 0,
    failureMode: 'reject',
  },
} as const satisfies Record<string, GovernancePolicy>;

export type GovernanceOperation = keyof typeof GOVERNANCE_POLICIES;
