import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';

import {
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from '../../src/worker/auth/password';
import {
  consumeRecoveryCode,
  countUnusedRecoveryCodes,
  replaceRecoveryCodes,
  resetPasswordWithRecoveryCode,
} from '../../src/worker/db/recovery-codes';
import type { D1Queryable } from '../../src/worker/types';

type SqliteStatement = {
  bind: (...params: unknown[]) => SqliteStatement;
  first: <T>() => Promise<T | null>;
  run: () => Promise<{ meta: { changes: number } }>;
  execute: () => { meta: { changes: number } };
};

function sqliteD1(database: Database): D1Queryable {
  const statement = (sql: string, params: unknown[] = []): SqliteStatement => ({
    bind: (...nextParams) => statement(sql, nextParams),
    first: async <T>() => database.query(sql).get(...params) as T | null,
    run: async () => ({
      meta: { changes: database.query(sql).run(...params).changes },
    }),
    execute: () => ({
      meta: { changes: database.query(sql).run(...params).changes },
    }),
  });
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: SqliteStatement[]) => {
      const transaction = database.transaction(() => statements.map((item) => item.execute()));
      return transaction();
    },
  } as unknown as D1Queryable;
}

describe('recovery codes', () => {
  test('生成格式正确且互不重复的恢复码', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  });

  test('规范化与哈希忽略大小写和分隔符', async () => {
    expect(normalizeRecoveryCode('abcde-fghij')).toBe('ABCDEFGHIJ');
    const first = await hashRecoveryCode('ABCDE-FGHIJ');
    expect(first).toHaveLength(64);
    expect(await hashRecoveryCode('abcde fghij')).toBe(first);
    expect(await hashRecoveryCode('ABCDE-FGHIK')).not.toBe(first);
  });

  test('恢复码只能消费一次并支持整组替换', async () => {
    const database = new Database(':memory:');
    database.exec(`
      CREATE TABLE recovery_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        code_hash TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (user_id, code_hash)
      );
    `);
    const db = sqliteD1(database);
    const hashes = await Promise.all(['ABCDE-FGHIJ', 'KLMNP-QRSTU'].map(hashRecoveryCode));

    await replaceRecoveryCodes(db, 7, hashes);
    expect(await countUnusedRecoveryCodes(db, 7)).toBe(2);
    expect(await consumeRecoveryCode(db, 7, hashes[0]!)).toBe(true);
    expect(await consumeRecoveryCode(db, 7, hashes[0]!)).toBe(false);
    expect(await countUnusedRecoveryCodes(db, 7)).toBe(1);

    const replacement = await Promise.all(['VWXYZ-23456'].map(hashRecoveryCode));
    await replaceRecoveryCodes(db, 7, replacement);
    expect(await countUnusedRecoveryCodes(db, 7)).toBe(1);
    expect(await consumeRecoveryCode(db, 7, hashes[1]!)).toBe(false);
    expect(await consumeRecoveryCode(db, 7, replacement[0]!)).toBe(true);
  });

  test('恢复码消费、改密和会话失效在同一事务内完成', async () => {
    const database = new Database(':memory:');
    database.exec(`
      CREATE TABLE recovery_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        code_hash TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (user_id, code_hash)
      );
      CREATE TABLE password_credentials (
        user_id INTEGER PRIMARY KEY,
        algorithm TEXT NOT NULL,
        iterations INTEGER NOT NULL,
        salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL
      );
    `);
    const db = sqliteD1(database);
    const codeHash = await hashRecoveryCode('ABCDE-FGHIJ');
    await replaceRecoveryCodes(db, 7, [codeHash]);
    database.query('INSERT INTO sessions (user_id) VALUES (7)').run();
    const credential = {
      algorithm: 'PBKDF2-HMAC-SHA256',
      iterations: 100_000,
      salt: 'salt',
      passwordHash: 'hash',
    };

    database.exec(`
      CREATE TRIGGER reject_password_credential
      BEFORE INSERT ON password_credentials
      BEGIN
        SELECT RAISE(ABORT, 'reject password credential');
      END;
    `);
    await expect(resetPasswordWithRecoveryCode(db, 7, codeHash, credential)).rejects.toThrow(
      'reject password credential',
    );
    expect(await countUnusedRecoveryCodes(db, 7)).toBe(1);
    expect(database.query('SELECT COUNT(*) AS count FROM sessions').get()).toEqual({ count: 1 });

    database.exec('DROP TRIGGER reject_password_credential;');
    expect(await resetPasswordWithRecoveryCode(db, 7, codeHash, credential)).toBe(true);
    expect(await countUnusedRecoveryCodes(db, 7)).toBe(0);
    expect(database.query('SELECT password_hash FROM password_credentials').get()).toEqual({
      password_hash: 'hash',
    });
    expect(database.query('SELECT COUNT(*) AS count FROM sessions').get()).toEqual({ count: 0 });
    expect(await resetPasswordWithRecoveryCode(db, 7, codeHash, credential)).toBe(false);
  });
});
