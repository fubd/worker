import type { Env } from '../types';

export type CollaborationMode = 'off' | 'allowlist' | 'beta' | 'all';

export function getCollaborationMode(env: Env): CollaborationMode {
  const mode = env.COLLABORATION_MODE?.trim().toLowerCase();
  if (mode === 'off' || mode === 'allowlist' || mode === 'beta' || mode === 'all') {
    return mode;
  }
  return 'all';
}

function collaborationAllowlist(env: Env): Set<number> {
  return new Set(
    (env.COLLABORATION_ALLOWLIST ?? '')
      .split(',')
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isSafeInteger(value) && value > 0),
  );
}

export function canUseCollaboration(env: Env, userId: number): boolean {
  const mode = getCollaborationMode(env);
  if (mode === 'off') return false;
  if (mode === 'allowlist') return collaborationAllowlist(env).has(userId);
  // beta 与 all 都允许已登录用户使用；保留两个值，便于后续独立控制入口文案和灰度策略。
  return mode === 'beta' || mode === 'all';
}
