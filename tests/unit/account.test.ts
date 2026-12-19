import { describe, expect, test } from 'bun:test';

import { USER_ATTACHMENT_BYTES_LIMIT, USER_DOCUMENT_LIMIT } from '../../src/shared/limits';
import { getAccountUsage } from '../../src/worker/db/account';
import { accountProfileBody, updateDocumentBody } from '../../src/worker/validation';

function fakeUsageDatabase(): D1Database {
  return {
    prepare: (sql: string) => ({
      bind: () => ({
        first: async () =>
          sql.includes('FROM document_attachments')
            ? { count: 7, bytes: 12_345 }
            : { active: 11, trash: 3 },
      }),
    }),
  } as unknown as D1Database;
}

describe('account usage', () => {
  test('returns document and attachment usage with current limits', async () => {
    const usage = await getAccountUsage(fakeUsageDatabase(), 1);

    expect(usage.documents).toEqual({
      active: 11,
      trash: 3,
      limit: USER_DOCUMENT_LIMIT,
    });
    expect(usage.attachments).toEqual({
      count: 7,
      bytes: 12_345,
      limitBytes: USER_ATTACHMENT_BYTES_LIMIT,
    });
  });
});

describe('account profile validation', () => {
  test('trims a valid display name', () => {
    const result = accountProfileBody.safeParse({ displayName: '  雨燕作者  ' });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.displayName).toBe('雨燕作者');
  });

  test('rejects blank and control-character display names', () => {
    expect(accountProfileBody.safeParse({ displayName: '   ' }).success).toBe(false);
    expect(accountProfileBody.safeParse({ displayName: '雨燕\n作者' }).success).toBe(false);
    expect(
      accountProfileBody.safeParse({ displayName: `雨燕${String.fromCodePoint(127)}作者` }).success,
    ).toBe(false);
    expect(accountProfileBody.safeParse({ displayName: '雨燕✨作者' }).success).toBe(true);
  });
});

describe('document content validation', () => {
  test('accepts optional text and retains length and type checks', () => {
    expect(updateDocumentBody.safeParse({ version: 1, contentHtml: '<p>正文</p>' }).success).toBe(
      true,
    );
    expect(updateDocumentBody.safeParse({ version: 1 }).success).toBe(true);
    expect(
      updateDocumentBody.safeParse({ version: 1, contentHtml: 'a'.repeat(1_000_001) }).success,
    ).toBe(false);
    expect(updateDocumentBody.safeParse({ version: 1, contentText: 42 }).success).toBe(false);
  });
});
