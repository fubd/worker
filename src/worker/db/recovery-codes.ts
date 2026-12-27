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

export async function resetPasswordWithRecoveryCode(
  db: D1Queryable,
  userId: number,
  codeHash: string,
  credential: {
    algorithm: string;
    iterations: number;
    salt: string;
    passwordHash: string;
  },
): Promise<boolean> {
  const claim = crypto.randomUUID();
  const usedAt = new Date().toISOString();
  const results = await db.batch([
    db
      .prepare(
        `UPDATE recovery_codes
         SET used_at = ?
         WHERE user_id = ? AND code_hash = ? AND used_at IS NULL`,
      )
      .bind(claim, userId, codeHash),
    db
      .prepare(
        `INSERT INTO password_credentials (
           user_id, algorithm, iterations, salt, password_hash, updated_at
         )
         SELECT ?, ?, ?, ?, ?, ?
         WHERE EXISTS (
           SELECT 1
           FROM recovery_codes
           WHERE user_id = ? AND code_hash = ? AND used_at = ?
         )
         ON CONFLICT(user_id) DO UPDATE SET
           algorithm = excluded.algorithm,
           iterations = excluded.iterations,
           salt = excluded.salt,
           password_hash = excluded.password_hash,
           updated_at = excluded.updated_at`,
      )
      .bind(
        userId,
        credential.algorithm,
        credential.iterations,
        credential.salt,
        credential.passwordHash,
        usedAt,
        userId,
        codeHash,
        claim,
      ),
    db
      .prepare(
        `DELETE FROM sessions
         WHERE user_id = ?
           AND EXISTS (
             SELECT 1
             FROM recovery_codes
             WHERE user_id = ? AND code_hash = ? AND used_at = ?
           )`,
      )
      .bind(userId, userId, codeHash, claim),
    db
      .prepare(
        `UPDATE recovery_codes
         SET used_at = ?
         WHERE user_id = ? AND code_hash = ? AND used_at = ?`,
      )
      .bind(usedAt, userId, codeHash, claim),
  ]);
  return (results[0]?.meta.changes ?? 0) > 0;
}
