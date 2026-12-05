import type { PublicUserProfile } from '../../shared/types';
import type { D1Queryable } from '../types';

interface PublicUserRow {
  username: string | null;
  display_name: string;
  avatar_url: string;
}

export async function lookupPublicUserByUsername(
  db: D1Queryable,
  username: string,
): Promise<PublicUserProfile | null> {
  const row = await db
    .prepare(
      `SELECT username, display_name, avatar_url
       FROM users
       WHERE username = ? COLLATE NOCASE`,
    )
    .bind(username)
    .first<PublicUserRow>();
  if (!row?.username) return null;
  return {
    username: row.username,
    name: row.display_name,
    avatarUrl: row.avatar_url,
  };
}
