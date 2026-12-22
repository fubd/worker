import type { PublicUserProfile } from '@/shared/types';

/** 从正文中的 @username 与当前可提及成员中解析最终通知对象，删除的 @ 不再通知。 */
export function resolveMentionUsernames(
  bodyText: string,
  candidates: PublicUserProfile[],
): string[] {
  const tokens = new Set<string>();
  for (const match of bodyText.matchAll(/(?:^|\s)@([^\s@]+)/g)) {
    tokens.add(match[1].toLowerCase());
  }
  return candidates
    .filter((user) => Boolean(user.username) && tokens.has(user.username!.toLowerCase()))
    .map((user) => user.username!);
}
