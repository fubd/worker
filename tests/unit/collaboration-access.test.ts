import { describe, expect, test } from 'bun:test';

import { canUseCollaboration, getCollaborationMode } from '../../src/worker/collaboration/access';
import type { Env } from '../../src/worker/types';

function env(overrides: Partial<Env> = {}): Env {
  return {
    COLLABORATION_MODE: 'all',
    COLLABORATION_ALLOWLIST: '',
    ...overrides,
  } as Env;
}

describe('collaboration access', () => {
  test('缺省值保持协作开启', () => {
    expect(getCollaborationMode(env({ COLLABORATION_MODE: undefined }))).toBe('all');
    expect(canUseCollaboration(env({ COLLABORATION_MODE: undefined }), 1)).toBe(true);
  });

  test('off 会拒绝所有用户', () => {
    expect(canUseCollaboration(env({ COLLABORATION_MODE: 'off' }), 1)).toBe(false);
  });

  test('allowlist 只允许配置的数字账号 ID', () => {
    const value = env({
      COLLABORATION_MODE: 'allowlist',
      COLLABORATION_ALLOWLIST: '12, 34,invalid',
    });
    expect(canUseCollaboration(value, 12)).toBe(true);
    expect(canUseCollaboration(value, 34)).toBe(true);
    expect(canUseCollaboration(value, 56)).toBe(false);
  });

  test('beta 和 all 对已登录用户开放', () => {
    expect(canUseCollaboration(env({ COLLABORATION_MODE: 'beta' }), 1)).toBe(true);
    expect(canUseCollaboration(env({ COLLABORATION_MODE: 'all' }), 1)).toBe(true);
  });
});
