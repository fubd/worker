import { GovernanceError } from './errors';
import { governance } from './governor';
import type { GovernanceOperation } from './policy';

const R2_OPERATION_BY_METHOD: Partial<Record<string, GovernanceOperation>> = {
  get: 'r2.download',
  head: 'r2.download',
  list: 'r2.download',
  put: 'r2.upload',
  delete: 'r2.delete',
};

/**
 * R2Bucket 代理适配器：在真正执行 R2 操作前消费统一预算。
 * 超限抛 GovernanceError（429 + Retry-After），业务路由不需要自己维护计数器。
 */
export function governR2(bucket: R2Bucket, subject: string): R2Bucket {
  return new Proxy(bucket, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      const operation = typeof property === 'string' ? R2_OPERATION_BY_METHOD[property] : undefined;
      return (...args: unknown[]) => {
        if (operation) {
          const decision = governance.consume(operation, subject);
          if (!decision.allowed) {
            throw new GovernanceError(
              'GOVERNANCE_RATE_LIMIT',
              '资源操作过于频繁，请稍后再试',
              429,
              decision.retryAfterSeconds,
            );
          }
        }
        return Reflect.apply(value, target, args);
      };
    },
  });
}
