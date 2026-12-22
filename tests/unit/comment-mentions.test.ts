import { describe, expect, test } from 'bun:test';

import type { PublicUserProfile } from '../../src/shared/types';
import { resolveMentionUsernames } from '../../src/client/comments/mentions';

const candidates: PublicUserProfile[] = [
  { username: 'alice', name: 'Alice', avatarUrl: '' },
  { username: 'bob_editor', name: 'Bob', avatarUrl: '' },
  { username: 'carol', name: 'Carol', avatarUrl: '' },
];

describe('评论 @ 提及解析', () => {
  test('只提取正文中仍然存在的候选账号，并忽略大小写', () => {
    expect(resolveMentionUsernames('请 @Alice 看一下，再同步 @bob_editor', candidates)).toEqual([
      'alice',
      'bob_editor',
    ]);
    expect(resolveMentionUsernames('请 Alice 看一下', candidates)).toEqual([]);
  });

  test('不把普通邮箱或不在候选列表里的账号当成提及', () => {
    expect(resolveMentionUsernames('联系 someone@alice.com 或 @nobody', candidates)).toEqual([]);
  });
});
