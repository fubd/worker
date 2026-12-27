import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';

import { recordPasswordFailure } from '../../src/worker/db/auth';
import type { D1Queryable } from '../../src/worker/types';

type SqliteStatement = {
  bind: (...params: unknown[]) => SqliteStatement;
  first: <T>() => Promise<T | null>;
};

function sqliteD1(database: Database): D1Queryable {
  const statement = (sql: string, params: unknown[] = []): SqliteStatement => ({
    bind: (...nextParams) => statement(sql, nextParams),
    first: async <T>() => database.query(sql).get(...params) as T | null,
  });
  return {
    prepare: (sql: string) => statement(sql),
  } as unknown as D1Queryable;
}

describe('密码失败计数', () => {
  test('并发失败请求不会互相覆盖计数', async () => {
    const database = new Database(':memory:');
    database.exec(`
      CREATE TABLE auth_rate_limits (
        key TEXT PRIMARY KEY,
        attempts INTEGER NOT NULL DEFAULT 0,
        window_started_at INTEGER NOT NULL,
        blocked_until INTEGER NOT NULL DEFAULT 0
      );
    `);
    const db = sqliteD1(database);
    const now = 1_000_000;
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        recordPasswordFailure(db, 'account:test', now, {
          maxAttempts: 5,
          windowMs: 60_000,
          blockMs: 60_000,
        }),
      ),
    );

    expect(results.map((result) => result.attempts)).toEqual([1, 2, 3, 4, 5]);
    expect(results.at(-1)?.blockedUntil).toBe(now + 60_000);
    expect(
      database
        .query('SELECT attempts, blocked_until FROM auth_rate_limits WHERE key = ?')
        .get('account:test'),
    ).toEqual({ attempts: 5, blocked_until: now + 60_000 });
  });
});
