import type { D1Queryable } from '../types';

export async function countUnusedRecoveryCodes(db: D1Queryable, userId: number): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM recovery_codes
       WHERE user_id = ? AND used_at IS NULL`,
    )
    .bind(userId)
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

export async function replaceRecoveryCodes(
  db: D1Queryable,
  userId: number,
  codeHashes: string[],
): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(userId),
    ...codeHashes.map((codeHash) =>
      db
        .prepare('INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)')
        .bind(userId, codeHash),
    ),
  ]);
}

export async function consumeRecoveryCode(
  db: D1Queryable,
  userId: number,
  codeHash: string,
): Promise<boolean> {
  const updated = await db
    .prepare(
      `UPDATE recovery_codes
       SET used_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE user_id = ? AND code_hash = ? AND used_at IS NULL
       RETURNING id`,
    )
    .bind(userId, codeHash)
    .first<{ id: number }>();
  return Boolean(updated);
}
