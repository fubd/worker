import type { PublicId } from '../../shared/ids';
import { enqueueOrRun } from '../queues/dispatch';
import type { Env } from '../types';
import { governance } from './governor';

/**
 * 最近浏览属于低价值后台写入：由治理器按 recentView.write 策略决定是否排入。
 * 超限时静默丢弃，不阻塞读取，也不在路由/SQL 里重复写时间窗口条件。
 */
export function enqueueRecentView(
  env: Env,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  target: { ownerId: number; documentId: PublicId; viewedAt: string },
): boolean {
  const decision = governance.consume('recentView.write', `${target.ownerId}:${target.documentId}`);
  if (!decision.allowed) return false;
  ctx.waitUntil(
    enqueueOrRun(env, {
      kind: 'index.recent',
      ownerId: target.ownerId,
      documentId: target.documentId,
      viewedAt: target.viewedAt,
    }),
  );
  return true;
}
